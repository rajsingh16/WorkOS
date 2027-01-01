import {
  WorkflowError,
  compareRank,
  insertRank,
  isCanonicalRank,
  type Position,
} from "../boards/ordering.js";
import { nextTaskTimestamp, required, touchTask, type Models, type Scope } from "../boards/workflow.js";

type Key = Scope & { taskId: string };
export async function listItems(m: Models, key: Key, includeArchived = false) {
  const items = await m.ChecklistItem.where({
    ...key,
    ...(includeArchived ? {} : { archivedAt: null }),
  }).all();
  return items.sort(compareRank);
}

export async function addItem(m: Models, scope: Scope, taskId: string, createdById: string, title: string) {
  const key = { ...scope, taskId };
  const rank = insertRank(await listItems(m, key), "end");
  const created = required(
    await m.ChecklistItem.create({ ...key, title, rank, createdById, completed: false }),
  );
  await touchTask(m, scope, taskId);
  return created;
}

type Change = "archive" | "restore" | { position: Position } | { title: string } | { completed: boolean };
type Item = NonNullable<Awaited<ReturnType<Models["ChecklistItem"]["first"]>>>;

export async function changeItem(
  m: Models,
  scope: Scope,
  taskId: string,
  id: string,
  actor: string,
  change: Change,
  manage: boolean,
) {
  const key = { ...scope, taskId, id };
  const row = await m.ChecklistItem.where(key).forNoKeyUpdate().first();
  if (!row || (!manage && row.archivedAt)) throw new WorkflowError(404, "Checklist item not found.");
  if (!!row.archivedAt !== (change === "restore"))
    throw new WorkflowError(409, "Invalid checklist item lifecycle state.");
  const updatedAt = nextTaskTimestamp(row);
  let patch: Partial<
    Pick<Item, "title" | "completed" | "completedById" | "completedAt" | "rank" | "archivedAt">
  >;
  if (change === "archive") patch = { archivedAt: new Date() };
  else if (change === "restore" || "position" in change) {
    const others = (await listItems(m, { ...scope, taskId })).filter((i) => i.id !== id);
    if (change === "restore") {
      const reusable = isCanonicalRank(row.rank) && !others.some((i) => i.rank === row.rank);
      patch = { archivedAt: null, rank: reusable ? row.rank : insertRank(others, "end") };
    } else patch = { rank: insertRank(others, change.position) };
  } else if ("completed" in change) {
    if (row.completed === change.completed) return row;
    patch = {
      completed: change.completed,
      completedById: change.completed ? actor : null,
      completedAt: change.completed ? new Date() : null,
    };
  } else patch = { title: change.title };
  const updated = required(
    await m.ChecklistItem.where({ ...key, updatedAt: row.updatedAt, archivedAt: row.archivedAt }).updateFirst(
      { ...patch, updatedAt },
    ),
  );
  await touchTask(m, scope, taskId);
  return updated;
}
