import { destination, nextTaskTimestamp, required, workflow, writePlacement, type Task, type Scope } from "../boards/workflow.js";
import { WorkflowError } from "../boards/ordering.js";
import { db } from "../../prisma/db.js";

export const getTask = (organizationId: string, projectId: string, id: string) => db.orm.public.Task.where({ organizationId, projectId, id }).first();

export async function createTask(organizationId: string, projectId: string, createdById: string, input: { title: string; description?: string | null; status?: "todo" | "in_progress" | "in_review" | "done"; priority?: "low" | "medium" | "high" | "urgent"; assigneeId?: string | null; startAt?: Date | null; dueAt?: Date | null }) {
  const scope = { organizationId, projectId };
  return workflow(scope, async m => {
    const status = input.status ?? "todo";
    const placement = await destination(m, scope, status);
    return required(await m.Task.create({
      ...scope, ...placement, createdById, title: input.title, description: input.description ?? null,
      status, priority: input.priority ?? "medium", assigneeId: input.assigneeId ?? null,
      startAt: input.startAt ?? null, dueAt: input.dueAt ?? null, completedAt: status === "done" ? new Date() : null,
    }));
  });
}

export async function listTasks(organizationId: string, projectId: string, input: { page: number; limit: number; search?: string; status?: "todo" | "in_progress" | "in_review" | "done"; priority?: "low" | "medium" | "high" | "urgent"; assigneeId?: string; includeArchived: "true" | "false" }, canViewArchived: boolean) {
  const rows = await db.orm.public.Task.where({ organizationId, projectId }).all();
  const search = input.search?.toLocaleLowerCase();
  const items = rows.filter(t => (canViewArchived && input.includeArchived === "true" || !t.archivedAt) && (!input.status || t.status === input.status) && (!input.priority || t.priority === input.priority) && (!input.assigneeId || (input.assigneeId === "unassigned" ? t.assigneeId === null : t.assigneeId === input.assigneeId)) && (!search || t.title.toLocaleLowerCase().includes(search))).sort((a,b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id));
  return { items: items.slice((input.page - 1) * input.limit, input.page * input.limit), total: items.length, page: input.page, limit: input.limit };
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
    if (input.assigneeId) {
      const member = { organizationId: scope.organizationId, userId: input.assigneeId };
      const membership = await m.Membership.where(member).first();
      if (!membership || (membership.role !== "owner" && membership.role !== "admin" &&
          !await m.WorkspaceMembership.where({ ...member, workspaceId: project.workspaceId }).first()))
        throw new WorkflowError(400, "Assignee must be an organization member with workspace access.");
    }
    return m.Task.where({ ...key, updatedAt: current.updatedAt })
      .updateFirst({ ...input, updatedAt: nextTaskTimestamp(current) });
  });
}

export async function updateTask(organizationId: string, projectId: string, id: string, input: Details) {
  return editActiveTask({ organizationId, projectId }, id, input);
}

export async function changeTaskStatus(organizationId: string, projectId: string, id: string, status: "todo" | "in_progress" | "in_review" | "done", expectedAssigneeId?: string) {
  const scope = { organizationId, projectId };
  return workflow(scope, async m => {
    const current = await m.Task.where({ ...scope, id, archivedAt: null }).forNoKeyUpdate().first();
    if (!current || (expectedAssigneeId !== undefined && current.assigneeId !== expectedAssigneeId)) return null;
    if (current.status === status) {
      if (expectedAssigneeId === undefined) return current;
      return m.Task.where({ ...scope, id, status, archivedAt: null, assigneeId: expectedAssigneeId })
        .updateFirst({ status });
    }
    return writePlacement(m, current, status, await destination(m, scope, status), expectedAssigneeId);
  });
}

export async function changeTaskPriority(organizationId: string, projectId: string, id: string, priority: "low" | "medium" | "high" | "urgent") {
  return editActiveTask({ organizationId, projectId }, id, { priority });
}

export async function changeTaskAssignee(organizationId: string, projectId: string, id: string, assigneeId: string | null) {
  return editActiveTask({ organizationId, projectId }, id, { assigneeId });
}

export async function archiveTask(organizationId: string, projectId: string, id: string) {
  const scope = { organizationId, projectId };
  return workflow(scope, async m => {
    const current = await m.Task.where({ ...scope, id, archivedAt: null }).forNoKeyUpdate().first();
    if (!current) return null;
    return m.Task.where({ ...scope, id, status: current.status, archivedAt: null })
      .updateFirst({ statusBeforeArchive: current.status, archivedAt: new Date(), updatedAt: nextTaskTimestamp(current) });
  });
}

export async function restoreTask(organizationId: string, projectId: string, id: string) {
  const scope = { organizationId, projectId };
  return workflow(scope, async m => {
    const current = await m.Task.where({ ...scope, id }).forNoKeyUpdate().first();
    if (!current?.archivedAt) return null;
    const status = current.statusBeforeArchive ?? current.status;
    const placement = await destination(m, scope, status, current);
    return m.Task.where({ ...scope, id, archivedAt: current.archivedAt }).updateFirst({
      ...placement, status, statusBeforeArchive: null, archivedAt: null,
      completedAt: status === "done" ? current.completedAt ?? new Date() : null, updatedAt: nextTaskTimestamp(current),
    });
  });
}
