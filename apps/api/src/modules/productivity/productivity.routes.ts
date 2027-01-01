import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { WorkflowError } from "../boards/ordering.js";
import { required, workflow, type Models, type Task, type Scope } from "../boards/workflow.js";
import { empty, moveColumn as moveItem } from "../boards/board.schemas.js";
import { createTaskSchema } from "../tasks/task.schemas.js";
import { createInWorkflow, reparent } from "../tasks/task.service.js";
import { enrich } from "../tasks/task.read.js";
import { addLabel, associate, changeLabel, getLabel, listLabels } from "./labels.js";
import { addItem, changeItem, listItems } from "./checklist.js";
import * as schema from "./productivity.schemas.js";

const router = Router({ mergeParams: true });
type Context = {
  m: Models;
  scope: Scope;
  workspaceId: string;
  userId: string;
  manage: boolean;
  task?: Task;
  labelId?: string;
  itemId?: string;
  includeArchived: boolean;
};
type Mode = "read" | "list" | "manage" | "create" | "complete";

function handle<T>(
  mode: Mode,
  body: z.ZodType<T>,
  run: (ctx: Context, input: T) => Promise<unknown>,
): RequestHandler {
  return async (req, res) => {
    const path = schema.params.safeParse(req.params);
    const input = body.safeParse(req.body);
    const query = (mode === "list" ? schema.list : z.strictObject({})).safeParse(req.query);
    if (!path.success || !input.success || !query.success)
      return res
        .status(400)
        .json({ success: false, errors: path.error?.issues ?? input.error?.issues ?? query.error?.issues });
    const { organizationId, projectId, workspaceId, taskId, labelId, itemId } = path.data;
    const scope = { organizationId, projectId };
    const userId = req.auth!.userId;
    const role = req.organization!.role;
    const elevated = role === "owner" || role === "admin";
    const manage = elevated || role === "manager";
    const read = mode === "read" || mode === "list";
    const data = await workflow(
      scope,
      async (m) => {
        // Project middleware already authorized this route. Prevent a queued write
        // from outliving those grants while waiting for the workflow lock.
        if (!read) {
          if (!manage && mode !== "complete") throw new WorkflowError(403, "Insufficient permissions.");
          const membership = await m.Membership.where({ organizationId, userId }).forShare().first();
          if (!membership || membership.role !== role)
            throw new WorkflowError(404, "Organization access changed.");
          if (
            !elevated &&
            !(await m.WorkspaceMembership.where({ organizationId, workspaceId, userId }).forShare().first())
          )
            throw new WorkflowError(404, "Workspace not found.");
        }
        let task: Task | undefined;
        if (taskId) {
          const scoped = m.Task.where({ ...scope, id: taskId });
          const row = await (read ? scoped : scoped.forNoKeyUpdate()).first();
          if (!row || (!manage && row.archivedAt)) throw new WorkflowError(404, "Task not found.");
          if (!read && row.archivedAt) throw new WorkflowError(409, "Restore the task before modifying it.");
          if (mode === "complete" && !manage && row.assigneeId !== userId)
            throw new WorkflowError(403, "Only the current assignee can change completion.");
          task = row;
        }
        const includeArchived =
          manage && "includeArchived" in query.data && query.data.includeArchived === "true";
        return required(
          await run(
            { m, scope, task, manage, userId, workspaceId, labelId, itemId, includeArchived },
            input.data,
          ),
        );
      },
      { workspaceId, elevated, read },
    );
    res.status(mode === "create" ? 201 : 200).json({ success: true, data });
  };
}

router.get(
  "/labels",
  handle("list", empty, (c) => listLabels(c.m, c.scope, c.includeArchived)),
);
router.post(
  "/labels",
  handle("create", schema.label, (c, b) => addLabel(c.m, c.scope, c.userId, b)),
);
router.get(
  "/labels/:labelId",
  handle("read", empty, (c) => getLabel(c.m, c.scope, c.labelId!, c.manage)),
);
router.patch(
  "/labels/:labelId",
  handle("manage", schema.editLabel, (c, b) => changeLabel(c.m, c.scope, c.labelId!, b)),
);

const task = "/tasks/:taskId";
router.get(
  task + "/labels",
  handle("list", empty, (c) => listLabels(c.m, c.scope, c.includeArchived, c.task!.id)),
);
router.post(
  task + "/labels",
  handle("manage", schema.attach, (c, b) => associate(c.m, c.scope, c.task!.id, b.labelId)),
);
router.delete(
  task + "/labels/:labelId",
  handle("manage", empty, (c) => associate(c.m, c.scope, c.task!.id, c.labelId!, true)),
);

router.get(
  task + "/subtasks",
  handle("list", empty, async (c) => {
    const children = await c.m.Task.where({
      ...c.scope,
      parentTaskId: c.task!.id,
      ...(c.includeArchived ? {} : { archivedAt: null }),
    }).all();
    return enrich(
      c.m,
      c.scope,
      children.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id)),
    );
  }),
);
router.post(
  task + "/subtasks",
  handle("create", createTaskSchema, (c, b) =>
    createInWorkflow(c.m, c.scope, c.workspaceId, c.userId, b, c.task!.id),
  ),
);
router.patch(
  task + "/parent",
  handle("manage", schema.parent, (c, b) => reparent(c.m, c.scope, c.task!, b.parentTaskId)),
);

const items = task + "/checklist-items",
  item = items + "/:itemId";
router.get(
  items,
  handle("list", empty, (c) => listItems(c.m, { ...c.scope, taskId: c.task!.id }, c.includeArchived)),
);
router.post(
  items,
  handle("create", schema.item, (c, b) => addItem(c.m, c.scope, c.task!.id, c.userId, b.title)),
);
router.patch(
  item,
  handle("manage", schema.item, (c, b) =>
    changeItem(c.m, c.scope, c.task!.id, c.itemId!, c.userId, b, c.manage),
  ),
);
router.patch(
  item + "/completion",
  handle("complete", schema.completion, (c, b) =>
    changeItem(c.m, c.scope, c.task!.id, c.itemId!, c.userId, b, c.manage),
  ),
);
router.patch(
  item + "/move",
  handle("manage", moveItem, (c, b) =>
    changeItem(c.m, c.scope, c.task!.id, c.itemId!, c.userId, b, c.manage),
  ),
);

for (const op of ["archive", "restore"] as const) {
  router.post(
    "/labels/:labelId/" + op,
    handle("manage", empty, (c) => changeLabel(c.m, c.scope, c.labelId!, op)),
  );
  router.post(
    item + "/" + op,
    handle("manage", empty, (c) => changeItem(c.m, c.scope, c.task!.id, c.itemId!, c.userId, op, c.manage)),
  );
}
export default router;
