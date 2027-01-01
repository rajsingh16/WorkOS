import type { z } from "zod";
import { enrich } from "../tasks/task.read.js";
import type * as schemas from "./board.schemas.js";
import { checkMoveAccess, compareRank, insertRank, WorkflowError, type Position } from "./ordering.js";
import { placed, required, writePlacement, type Models, type Scope, type Column } from "./workflow.js";

const defaults = [
  ["todo", "To Do"], ["in_progress", "In Progress"], ["in_review", "In Review"], ["done", "Done"],
] as const;

export async function initialize(m: Models, scope: Scope) {
  const existing = await m.Board.where(scope).first();
  if (existing) return existing;
  const board = required(await m.Board.create({ ...scope, name: "Project Board" }));
  for (const [index, [status, name]] of defaults.entries()) {
    required(await m.BoardColumn.create({
      ...scope, boardId: board.id, name, status, defaultFor: status, rank: String((index + 1) * 2),
    }));
  }
  return board;
}

export async function boardView(m: Models, scope: Scope, manage: boolean) {
  const board = await m.Board.where(scope).first();
  const tasks = await enrich(m,scope,await m.Task.where({ ...scope, archivedAt: null }).all());
  if (!board) return { board: null, columns: [], tasks: tasks.sort((a,b) => a.id.localeCompare(b.id)) };
  const all = await m.BoardColumn.where({ ...scope, boardId: board.id }).all();
  const columns = all.filter(c => !c.archivedAt).sort(compareRank);
  type Card = ReturnType<typeof placed<(typeof tasks)[number]>>;
  const groups = new Map(columns.map(c => [c.id, [] as Card[]]));
  for (const task of tasks) {
    const card = placed(task, columns);
    required(groups.get(card.columnId)).push(card);
  }
  return {
    board,
    ...(manage ? { archivedColumns: all.filter(c => c.archivedAt).sort(compareRank) } : {}),
    columns: columns.map(column => {
      const cards = required(groups.get(column.id)).sort(compareRank);
      return { ...column, tasks: cards, taskCount: cards.length,
        wipExceeded: column.wipLimit !== null && cards.length > column.wipLimit };
    }),
  };
}

async function activeBoard(m: Models, scope: Scope) {
  const board = await m.Board.where(scope).first();
  if (!board) throw new WorkflowError(404, "Board not found.");
  const key = { ...scope, boardId: board.id };
  const columns = await m.BoardColumn.where({ ...key, archivedAt: null }).all();
  return { key, columns: columns.sort(compareRank) };
}

export async function addColumn(m: Models, scope: Scope, input: z.infer<typeof schemas.createColumn>) {
  const { key, columns } = await activeBoard(m, scope);
  return required(await m.BoardColumn.create({ ...key, ...input, rank: insertRank(columns, "end") }));
}

type Change = { edit: z.infer<typeof schemas.editColumn> } | { position: Position } | "archive" | "restore";

export async function changeColumn(m: Models, scope: Scope, id: string, change: Change) {
  const { key, columns } = await activeBoard(m, scope);
  const column = await m.BoardColumn.where({ ...key, id }).first();
  if (!column) throw new WorkflowError(404, "Column not found.");
  if (!!column.archivedAt !== (change === "restore"))
    throw new WorkflowError(409, "Invalid column lifecycle state.");

  let patch: Partial<Pick<Column, "name" | "rank" | "archivedAt" | "color" | "wipLimit">>;
  if (change === "archive") {
    if (column.defaultFor) throw new WorkflowError(409, "Default columns must remain active.");
    if (await m.Task.where({ ...scope, columnId: id, archivedAt: null }).first())
      throw new WorkflowError(409, "Move active tasks before archiving.");
    patch = { archivedAt: new Date() };
  } else if (change === "restore") {
    patch = { archivedAt: null, rank: insertRank(columns, "end") };
  } else if ("position" in change) {
    patch = { rank: insertRank(columns.filter(c => c.id !== id), change.position) };
  } else patch = change.edit;
  return required(await m.BoardColumn.where({ ...key, id, archivedAt: column.archivedAt })
    .updateFirst({ ...patch, updatedAt: new Date() }));
}

export async function moveCard(m: Models, scope: Scope, id: string, userId: string, manage: boolean,
  input: z.infer<typeof schemas.moveTask>) {
  const task = await m.Task.where({ ...scope, id }).forNoKeyUpdate().first();
  if (!task || (task.archivedAt && !manage)) throw new WorkflowError(404, "Task not found.");
  if (task.archivedAt) throw new WorkflowError(409, "Task is archived.");
  const { columns } = await activeBoard(m, scope);
  const source = placed(task, columns);
  // A concurrent move may already have put the member's card in the requested column.
  // Check ownership before exposing stale state, and stale state before treating it as a reorder.
  const stale = (input.expectedColumnId !== undefined && input.expectedColumnId !== source.columnId) ||
    (input.expectedUpdatedAt !== undefined && Date.parse(input.expectedUpdatedAt) !== task.updatedAt.getTime());
  checkMoveAccess(manage, userId, task.assigneeId, source.columnId === input.columnId, stale);
  const target = columns.find(c => c.id === input.columnId);
  if (!target) throw new WorkflowError(404, "Active column not found.");

  const rows = await m.Task.where({ ...scope, status: target.status, archivedAt: null }).all();
  const neighbors = rows.filter(t => t.id !== id).map(t => placed(t, columns))
    .filter(t => t.columnId === target.id).sort(compareRank);
  const rank = insertRank(neighbors, input.position);
  return required(await writePlacement(m, task, target.status, { columnId: target.id, rank },
    manage ? undefined : userId));
}
