import type { z } from "zod";
import { WorkflowError } from "../boards/ordering.js";
import { nextTaskTimestamp, required, touchTask, type Models, type Scope } from "../boards/workflow.js";
import type { label, editLabel } from "./productivity.schemas.js";

async function checkName(m: Models, scope: Scope, name: string, id?: string) {
  const normalizedName = name.normalize("NFKC").toLowerCase();
  const match = await m.Label.where({ ...scope, normalizedName }).first();
  if (match && match.id !== id) throw new WorkflowError(409, "Label name already reserved in this project.");
  return normalizedName;
}

export async function getLabel(m: Models, scope: Scope, id: string, manage: boolean) {
  const row = await m.Label.where({ ...scope, id }).first();
  if (!row || (!manage && row.archivedAt)) throw new WorkflowError(404, "Label not found.");
  return row;
}

export async function addLabel(m: Models, scope: Scope, createdById: string, input: z.infer<typeof label>) {
  const normalizedName = await checkName(m, scope, input.name);
  return required(await m.Label.create({ ...scope, ...input, normalizedName, createdById }));
}

export async function changeLabel(
  m: Models,
  scope: Scope,
  id: string,
  change: z.infer<typeof editLabel> | "archive" | "restore",
) {
  const current = await getLabel(m, scope, id, true);
  if (!!current.archivedAt !== (change === "restore"))
    throw new WorkflowError(409, "Invalid label lifecycle state.");
  const patch =
    typeof change === "string"
      ? { archivedAt: change === "archive" ? new Date() : null }
      : { ...change, ...(change.name && { normalizedName: await checkName(m, scope, change.name, id) }) };
  const updated = required(
    await m.Label.where({ ...scope, id, updatedAt: current.updatedAt }).updateFirst({
      ...patch,
      updatedAt: nextTaskTimestamp(current),
    }),
  );
  // A shared version per locked batch advances every affected card, including
  // cards that already have a logical timestamp ahead of wall-clock time.
  const links = await m.TaskLabel.where({ ...scope, labelId: id })
    .select("taskId")
    .all();
  const ids = links.map((link) => link.taskId).sort();
  for (let i = 0; i < ids.length; i += 500) {
    const batch = ids.slice(i, i + 500);
    const tasks = m.Task.where(scope).where((t) => t.id.in(batch));
    const locked = await tasks.forNoKeyUpdate().all();
    const updatedAt = new Date(locked.reduce((ms, t) => Math.max(ms, t.updatedAt.getTime() + 1), Date.now()));
    if (locked.length !== batch.length || (await tasks.updateAndCount({ updatedAt })) !== batch.length)
      throw new WorkflowError(409, "Label assignments changed. Reload and retry.");
  }
  return updated;
}

export async function listLabels(m: Models, scope: Scope, includeArchived: boolean, taskId?: string) {
  const labels = await m.Label.where({ ...scope, ...(includeArchived ? {} : { archivedAt: null }) }).all();
  const ids = taskId
    ? new Set((await m.TaskLabel.where({ ...scope, taskId }).all()).map((r) => r.labelId))
    : null;
  return labels
    .filter((l) => !ids || ids.has(l.id))
    .sort((a, b) => a.normalizedName.localeCompare(b.normalizedName));
}

export async function associate(m: Models, scope: Scope, taskId: string, labelId: string, remove = false) {
  const row = await getLabel(m, scope, labelId, true);
  if (row.archivedAt && !remove) throw new WorkflowError(409, "Restore this label before assigning it.");
  const key = { ...scope, taskId, labelId };
  const link = await m.TaskLabel.where(key).first();
  if (remove) {
    if (!link) throw new WorkflowError(404, "Assignment not found.");
    required(await m.TaskLabel.where(key).deleteFirst());
  } else {
    if (link) return link;
    const created = required(await m.TaskLabel.create(key));
    await touchTask(m, scope, taskId);
    return created;
  }
  await touchTask(m, scope, taskId);
  return { taskId, labelId, removed: true };
}
