import { db } from "../../prisma/db.js";
import { compareRank, insertRank, isCanonicalRank, legacyRank, WorkflowError } from "./ordering.js";

export type Scope = { organizationId: string; projectId: string };
export type Models = typeof db.orm.public;
export type Task = NonNullable<Awaited<ReturnType<Models["Task"]["first"]>>>;
export type Status = Task["status"];
export type Column = NonNullable<Awaited<ReturnType<Models["BoardColumn"]["first"]>>>;

export function required<T>(row: T | null | undefined): T {
  if (!row) throw new WorkflowError(409, "Workflow changed. Reload and retry.");
  return row;
}

// Serialize placement, provisioning and column lifecycle on the same project row.
type Parent = { id: string; name: string; slug: string; status: string; workspaceId: string };
type Options = { workspaceId?: string; read?: boolean; elevated?: boolean };
export async function workflow<T>(scope: Scope, run: (models: Models, project: Parent, mutable: boolean) => Promise<T>,
  { workspaceId, read = false, elevated = true }: Options = {}) {
  return db.transaction(async tx => {
    const m = tx.orm.public;
    const { projectId: id, organizationId } = scope;
    const query = m.Project.where({ id, organizationId, ...(workspaceId ? { workspaceId } : {}) });
    const project = await (read ? query.forShare() : query.forNoKeyUpdate()).first();
    if (!project) throw new WorkflowError(404, "Project not found.");
    const workspace = await m.Workspace.where({ organizationId, id: project.workspaceId }).forShare().first();
    if (!workspace) throw new WorkflowError(404, "Workspace not found.");
    const mutable = project.status !== "archived" && workspace.status === "active";
    if (!mutable && !elevated) throw new WorkflowError(404, "Project not found.");
    if (!read && !mutable)
      throw new WorkflowError(409, "Project or workspace lifecycle state prevents this operation.");
    const { name, slug, status } = project;
    return run(m, { id, name, slug, status, workspaceId: project.workspaceId }, mutable);
  });
}

export function placed<T extends Task>(task: T, columns: Column[]) {
  const column = columns.find(c => c.id === task.columnId && c.status === task.status)
    ?? columns.find(c => c.defaultFor === task.status);
  return { ...task, columnId: required(column).id, rank: task.rank ?? legacyRank(task) };
}

export async function destination(m: Models, scope: Scope, status: Status, previous?: Task) {
  const columns = await m.BoardColumn.where({ ...scope, status, archivedAt: null }).all();
  if (!columns.length) return { columnId: null, rank: null };
  const original = columns.find(c => c.id === previous?.columnId);
  const columnId = required(original ?? columns.find(c => c.defaultFor === status)).id;
  const tasks = await m.Task.where({ ...scope, status, archivedAt: null }).all();
  const cards = tasks.filter(t => t.id !== previous?.id)
    .map(t => placed(t, columns)).filter(t => t.columnId === columnId);
  if (previous && (original || !previous.columnId) && isCanonicalRank(previous.rank)
    && !cards.some(card => card.rank === previous.rank)) {
    return { columnId, rank: previous.rank };
  }
  return { columnId, rank: insertRank(cards.sort(compareRank), "end") };
}

export function nextTaskTimestamp(task: Pick<Task, "updatedAt">) {
  return new Date(Math.max(Date.now(), task.updatedAt.getTime() + 1));
}

export function transition(task: Pick<Task, "status" | "completedAt">, status: Status, now: Date) {
  const completedAt = status === task.status ? task.completedAt
    : status === "done" ? task.completedAt ?? now : null;
  return { status, completedAt, updatedAt: now };
}

export async function touchTask(m: Models, scope: Scope, id: string) {
  const row = required(await m.Task.where({...scope,id}).forNoKeyUpdate().first());
  return required(await m.Task.where({...scope,id,updatedAt:row.updatedAt})
    .updateFirst({updatedAt: nextTaskTimestamp(row)}));
}

export async function writePlacement(m: Models, task: Task, status: Status,
  placement: { columnId: string | null; rank: string | null }, expectedAssigneeId?: string) {
  const { organizationId, projectId, id, columnId, rank } = task;
  const now = nextTaskTimestamp(task);
  const progressChanged = (task.status === "done") !== (status === "done");
  const updated = await m.Task.where({
    organizationId, projectId, id, columnId, rank, status: task.status, archivedAt: null,
    ...(expectedAssigneeId === undefined ? {} : { assigneeId: expectedAssigneeId }),
  }).updateFirst({ ...placement, ...transition(task, status, now) });
  if (updated && progressChanged && task.parentTaskId)
    await touchTask(m, {organizationId,projectId}, task.parentTaskId);
  return updated;
}
