import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { projectIdParamsSchema } from "../projects/project.schemas.js";
import * as schema from "./board.schemas.js";
import * as service from "./board.service.js";
import { workflow, type Models, type Scope } from "./workflow.js";
import { WorkflowError } from "./ordering.js";

const router = Router({ mergeParams: true });
const params = projectIdParamsSchema.extend({ id: z.uuid().toLowerCase().optional() });
type Context = { m: Models; scope: Scope; id: string; userId: string; manage: boolean };

function mutation<T>(body: z.ZodType<T>, action: (ctx: Context, input: T) => Promise<unknown>,
  mode: "manage" | "move" | "create" = "manage"): RequestHandler {
  return async (req, res) => {
    const path = params.safeParse(req.params);
    if (!path.success) throw new WorkflowError(400, "Invalid resource ID.");
    const { organizationId, projectId, workspaceId, id = "" } = path.data;
    const scope = { organizationId, projectId };
    const { role } = req.organization!;
    const manage = role !== "member";
    const elevated = role === "owner" || role === "admin";
    const input = body.safeParse(req.body);
    if (!input.success) return res.status(400).json({ success: false, errors: input.error.issues });
    const data = await workflow(scope, async m => {
      if (!manage && mode !== "move") throw new WorkflowError(403, "Insufficient permissions.");
      return action({ m, scope, id, userId: req.auth!.userId, manage }, input.data);
    }, { workspaceId, elevated });
    res.status(mode === "create" ? 201 : 200).json({ success: true, data });
  };
}

router.get("/board", async (req, res) => {
  const path = params.safeParse(req.params);
  if (!path.success) throw new WorkflowError(400, "Invalid resource ID.");
  const { organizationId, projectId, workspaceId } = path.data;
  const scope = { organizationId, projectId };
  const { role } = req.organization!;
  const manage = role !== "member";
  const data = await workflow(scope, async (m, project, mutable) => ({
    project, canManage: manage && mutable, mutable, ...(await service.boardView(m, scope, manage)),
  }), { read: true, workspaceId, elevated: role === "owner" || role === "admin" });
  res.json({ success: true, data });
});

router.post("/board/initialize", mutation(schema.empty, ({ m, scope }) => service.initialize(m, scope)));
router.patch("/board", mutation(schema.rename, async ({ m, scope }, input) => {
  const board = await m.Board.where(scope).updateFirst({ ...input, updatedAt: new Date() });
  if (!board) throw new WorkflowError(404, "Board not found.");
  return board;
}));
router.post("/board/columns", mutation(schema.createColumn,
  ({ m, scope }, input) => service.addColumn(m, scope, input), "create"));
router.patch("/board/columns/:id", mutation(schema.editColumn,
  ({ m, scope, id }, edit) => service.changeColumn(m, scope, id, { edit })));
router.patch("/board/columns/:id/move", mutation(schema.moveColumn,
  ({ m, scope, id }, input) => service.changeColumn(m, scope, id, input)));
for (const operation of ["archive", "restore"] as const) {
  router.post("/board/columns/:id/" + operation, mutation(schema.empty,
    ({ m, scope, id }) => service.changeColumn(m, scope, id, operation)));
}
router.patch("/tasks/:id/move", mutation(schema.moveTask,
  ({ m, scope, id, userId, manage }, input) => service.moveCard(m, scope, id, userId, manage, input), "move"));

export default router;
