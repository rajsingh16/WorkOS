import type { z } from "zod";
import type { createTaskSchema } from "./task.schemas.js";
import {
  destination,
  touchTask,
  type Models,
  nextTaskTimestamp,
  required,
  workflow,
  writePlacement,
  type Task,
  type Scope,
} from "../boards/workflow.js";
import { WorkflowError } from "../boards/ordering.js";
import { db } from "../../prisma/db.js";

export const getTask = (organizationId: string, projectId: string, id: string) =>
  db.orm.public.Task.where({ organizationId, projectId, id }).first();

type Input = z.infer<typeof createTaskSchema>;

async function validateAssignee(m: Models, scope: Scope, workspaceId: string, userId: string) {
  const key = { organizationId: scope.organizationId, userId };
  const membership = await m.Membership.where(key).first();
  if (
    !membership ||
    (membership.role !== "owner" &&
      membership.role !== "admin" &&
      !(await m.WorkspaceMembership.where({ ...key, workspaceId }).first()))
  )
    throw new WorkflowError(400, "Assignee must be an organization member with workspace access.");
}

async function activeRoot(m: Models, scope: Scope, id: string) {
  const parent = await m.Task.where({ ...scope, id })
    .forNoKeyUpdate()
    .first();
  if (!parent) throw new WorkflowError(404, "Parent task not found.");
  if (parent.archivedAt) throw new WorkflowError(409, "Restore the parent task first.");
  if (parent.parentTaskId) throw new WorkflowError(409, "Subtasks cannot have children.");
}

export async function createInWorkflow(
  m: Models,
  scope: Scope,
  workspaceId: string,
  createdById: string,
  input: Input,
  parentTaskId: string | null = null,
) {
  if (parentTaskId) await activeRoot(m, scope, parentTaskId);
  if (input.assigneeId) await validateAssignee(m, scope, workspaceId, input.assigneeId);
  const status = input.status ?? "todo";
  const placement = await destination(m, scope, status);
  const created = required(
    await m.Task.create({
      ...scope,
      ...placement,
      createdById,
      parentTaskId,
      title: input.title,
      description: input.description ?? null,
      status,
      priority: input.priority ?? "medium",
      assigneeId: input.assigneeId ?? null,
      startAt: input.startAt ?? null,
      dueAt: input.dueAt ?? null,
      completedAt: status === "done" ? new Date() : null,
    }),
  );
  if (parentTaskId) await touchTask(m, scope, parentTaskId);
  return created;
}

export function createTask(organizationId: string, projectId: string, createdById: string, input: Input) {
  const scope = { organizationId, projectId };
  return workflow(scope, (m, project) => createInWorkflow(m, scope, project.workspaceId, createdById, input));
}

export async function reparent(m: Models, scope: Scope, task: Task, parentTaskId: string | null) {
  if (task.archivedAt) throw new WorkflowError(409, "Restore the task first.");
  if (task.id === parentTaskId) throw new WorkflowError(409, "A task cannot parent itself.");
  const previous = task.parentTaskId;
  if (previous === parentTaskId) return task;
  if (parentTaskId) {
    await activeRoot(m, scope, parentTaskId);
    // Archived children still retain their parent link.
    if (await m.Task.where({ ...scope, parentTaskId: task.id }).first())
      throw new WorkflowError(409, "A parent with children cannot become a subtask.");
  }
  const updated = required(
    await m.Task.where({ ...scope, id: task.id, archivedAt: null, parentTaskId: previous }).updateFirst({
      parentTaskId,
      updatedAt: nextTaskTimestamp(task),
    }),
  );
  if (previous) await touchTask(m, scope, previous);
  if (parentTaskId) await touchTask(m, scope, parentTaskId);
  return updated;
}

type Details = Partial<Pick<Task, "title" | "description" | "startAt" | "dueAt">>;
type TaskEdit = Details & Partial<Pick<Task, "priority" | "assigneeId">>;

function editActiveTask(scope: Scope, id: string, input: TaskEdit) {
  return workflow(scope, async (m, project) => {
    const key = { ...scope, id, archivedAt: null };
    const current = await m.Task.where(key).forNoKeyUpdate().first();
    if (!current) return null;
    if (input.startAt !== undefined || input.dueAt !== undefined) {
      const start = input.startAt === undefined ? current.startAt : input.startAt;
      const due = input.dueAt === undefined ? current.dueAt : input.dueAt;
      if (start && due && due < start)
        throw new WorkflowError(400, "Due date cannot be earlier than start date.");
    }
    if (input.assigneeId) await validateAssignee(m, scope, project.workspaceId, input.assigneeId);
    return m.Task.where({ ...key, updatedAt: current.updatedAt }).updateFirst({
      ...input,
      updatedAt: nextTaskTimestamp(current),
    });
  });
}

export async function updateTask(organizationId: string, projectId: string, id: string, input: Details) {
  return editActiveTask({ organizationId, projectId }, id, input);
}

export async function changeTaskStatus(
  organizationId: string,
  projectId: string,
  id: string,
  status: "todo" | "in_progress" | "in_review" | "done",
  expectedAssigneeId?: string,
) {
  const scope = { organizationId, projectId };
  return workflow(scope, async (m) => {
    const current = await m.Task.where({ ...scope, id, archivedAt: null })
      .forNoKeyUpdate()
      .first();
    if (!current || (expectedAssigneeId !== undefined && current.assigneeId !== expectedAssigneeId))
      return null;
    if (current.status === status) {
      if (expectedAssigneeId === undefined) return current;
      return m.Task.where({
        ...scope,
        id,
        status,
        archivedAt: null,
        assigneeId: expectedAssigneeId,
      }).updateFirst({ status });
    }
    return writePlacement(m, current, status, await destination(m, scope, status), expectedAssigneeId);
  });
}

export async function changeTaskPriority(
  organizationId: string,
  projectId: string,
  id: string,
  priority: "low" | "medium" | "high" | "urgent",
) {
  return editActiveTask({ organizationId, projectId }, id, { priority });
}

export async function changeTaskAssignee(
  organizationId: string,
  projectId: string,
  id: string,
  assigneeId: string | null,
) {
  return editActiveTask({ organizationId, projectId }, id, { assigneeId });
}

export async function archiveTask(organizationId: string, projectId: string, id: string) {
  const scope = { organizationId, projectId };
  return workflow(scope, async (m) => {
    const current = await m.Task.where({ ...scope, id, archivedAt: null })
      .forNoKeyUpdate()
      .first();
    if (!current) return null;
    if (await m.Task.where({ ...scope, parentTaskId: id, archivedAt: null }).first())
      throw new WorkflowError(409, "Archive or detach active subtasks first.");
    const updated = await m.Task.where({
      ...scope,
      id,
      status: current.status,
      archivedAt: null,
    }).updateFirst({
      statusBeforeArchive: current.status,
      archivedAt: new Date(),
      updatedAt: nextTaskTimestamp(current),
    });
    if (updated && current.parentTaskId) await touchTask(m, scope, current.parentTaskId);
    return updated;
  });
}

export async function restoreTask(organizationId: string, projectId: string, id: string) {
  const scope = { organizationId, projectId };
  return workflow(scope, async (m) => {
    const current = await m.Task.where({ ...scope, id })
      .forNoKeyUpdate()
      .first();
    if (!current?.archivedAt) return null;
    if (current.parentTaskId) await activeRoot(m, scope, current.parentTaskId);
    const status = current.statusBeforeArchive ?? current.status;
    const placement = await destination(m, scope, status, current);
    const updated = await m.Task.where({ ...scope, id, archivedAt: current.archivedAt }).updateFirst({
      ...placement,
      status,
      statusBeforeArchive: null,
      archivedAt: null,
      completedAt: status === "done" ? (current.completedAt ?? new Date()) : null,
      updatedAt: nextTaskTimestamp(current),
    });
    if (updated && current.parentTaskId) await touchTask(m, scope, current.parentTaskId);
    return updated;
  });
}
