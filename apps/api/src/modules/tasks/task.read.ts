import type { z } from "zod";
import { workflow, type Models, type Scope, type Task } from "../boards/workflow.js";
import type { taskListSchema } from "./task.schemas.js";

type Summary = { total: number; completed: number; percentage: number };
function empty(): Summary {
  return { total: 0, completed: 0, percentage: 0 };
}
function record(summary: Summary, done: boolean) {
  summary.total++;
  if (done) summary.completed++;
  summary.percentage = Math.round((100 * summary.completed) / summary.total);
}

// Bound IN predicates even for unpaginated board views.
export async function enrich(m: Models, scope: Scope, rows: Task[]) {
  const result = rows.map((task) => ({
    ...task,
    labels: [] as { id: string; name: string; color: string }[],
    subtaskSummary: empty(),
    checklistSummary: empty(),
  }));
  const byId = new Map(result.map((t) => [t.id, t]));
  const ids = [...byId.keys()];
  for (let start = 0; start < ids.length; start += 500) {
    const batch = ids.slice(start, start + 500);
    const children = await m.Task.where({ ...scope, archivedAt: null })
      .where((t) => t.parentTaskId.in(batch))
      .select("parentTaskId", "status")
      .all();
    const checks = await m.ChecklistItem.where({ ...scope, archivedAt: null })
      .where((i) => i.taskId.in(batch))
      .select("taskId", "completed")
      .all();
    const links = await m.TaskLabel.where(scope)
      .where((l) => l.taskId.in(batch))
      .include("label")
      .all();
    for (const child of children)
      record(byId.get(child.parentTaskId!)!.subtaskSummary, child.status === "done");
    for (const item of checks) record(byId.get(item.taskId)!.checklistSummary, item.completed);
    for (const { taskId, label } of links) {
      if (!label.archivedAt)
        byId.get(taskId)!.labels.push({ id: label.id, name: label.name, color: label.color });
    }
  }
  for (const t of result) t.labels.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return result;
}

export function readTask(
  scope: Scope,
  id: string,
  showArchived: boolean,
  workspaceId: string,
  elevated: boolean,
) {
  return workflow(
    scope,
    async (m) => {
      const rows = await m.Task.where({ ...scope, id, ...(showArchived ? {} : { archivedAt: null }) }).all();
      return (await enrich(m, scope, rows))[0];
    },
    { read: true, workspaceId, elevated },
  );
}

type Filters = z.infer<typeof taskListSchema>;
export async function queryTasks(
  m: Models,
  scope: Scope,
  input: Filters,
  canViewArchived: boolean,
  now = new Date(),
) {
  const {
    page,
    limit,
    search,
    status,
    priority,
    assigneeId,
    parentTaskId,
    hasSubtasks,
    deadline,
    dueFrom,
    dueTo,
    labelIds,
  } = input;
  const archived = canViewArchived && input.includeArchived === "true" && !deadline && !dueFrom && !dueTo;
  let q = m.Task.where({
    ...scope,
    ...(archived ? {} : { archivedAt: null }),
    ...(status && { status }),
    ...(priority && { priority }),
    ...(parentTaskId && { parentTaskId }),
    ...(assigneeId && { assigneeId: assigneeId === "unassigned" ? null : assigneeId }),
    ...(deadline === "none" && { dueAt: null }),
  });
  if (search) q = q.where((t) => t.title.ilike("%" + search.replace(/[\\%_]/g, "\\$&") + "%"));
  if (dueFrom) q = q.where((t) => t.dueAt.gte(dueFrom));
  if (dueTo) q = q.where((t) => t.dueAt.lte(dueTo));
  if (deadline === "overdue") q = q.where((t) => t.status.neq("done")).where((t) => t.dueAt.lt(now));
  if (deadline === "upcoming") {
    const end = new Date(now.getTime() + 7 * 86400000);
    q = q
      .where((t) => t.status.neq("done"))
      .where((t) => t.dueAt.gte(now))
      .where((t) => t.dueAt.lt(end));
  }
  if (hasSubtasks === "true") q = q.where((t) => t.subtasks.some({ archivedAt: null }));
  if (hasSubtasks === "false") q = q.where((t) => t.subtasks.none({ archivedAt: null }));
  if (labelIds) {
    const active = await m.Label.where({ ...scope, archivedAt: null })
      .where((l) => l.id.in(labelIds))
      .select("id")
      .all();
    if (!active.length) return { items: [], total: 0, page, limit };
    q = q.where((t) => t.taskLabels.some((l) => l.labelId.in(active.map((a) => a.id))));
  }
  const count = await q.aggregate((a) => ({ total: a.count() }));
  const total = Number(count.total);
  const offset = (page - 1) * limit;
  const rows =
    offset >= total
      ? []
      : await q
          .orderBy([(t) => t.createdAt.desc(), (t) => t.id.asc()])
          .offset(offset)
          .limit(limit)
          .all();
  return { items: await enrich(m, scope, rows), total, page, limit };
}

export function listTasks(
  scope: Scope,
  input: Filters,
  showArchived: boolean,
  workspaceId: string,
  elevated: boolean,
) {
  return workflow(scope, (m) => queryTasks(m, scope, input, showArchived), {
    read: true,
    workspaceId,
    elevated,
  });
}
