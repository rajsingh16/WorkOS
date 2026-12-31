import { db } from "../../prisma/db.js";

const slugify = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "project";
async function uniqueSlug(workspaceId: string, name: string, exceptId?: string) {
  const base = slugify(name);
  let slug = base;
  for (let suffix = 2; ; suffix += 1) {
    const found = await db.orm.public.Project.where({ workspaceId, slug }).first();
    if (!found || found.id === exceptId) return slug;
    slug = `${base}-${suffix}`;
  }
}

export async function createProject(organizationId: string, workspaceId: string, userId: string, input: { name: string; description?: string; startAt?: Date; dueAt?: Date }) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const slug = await uniqueSlug(workspaceId, input.name);
    try {
      return await db.orm.public.Project.create({
        organizationId, workspaceId, name: input.name, slug,
        createdById: userId, ownerId: userId, description: input.description ?? null,
        startAt: input.startAt ?? null, dueAt: input.dueAt ?? null, status: "active",
      });
    } catch (error) {
      if (!(await db.orm.public.Project.where({ workspaceId, slug }).first())) throw error;
    }
  }
  throw new Error("PROJECT_SLUG_CONFLICT");
}

export const getProject = (organizationId: string, workspaceId: string, projectId: string) => db.orm.public.Project.where({ organizationId, workspaceId, id: projectId }).first();

export async function listProjects(organizationId: string, workspaceId: string, input: { page: number; limit: number; search?: string; status?: "active" | "completed" | "archived"; includeArchived: "true" | "false" }, canViewArchived: boolean) {
  if (!canViewArchived && input.status === "archived") {
    return { items: [], total: 0, page: input.page, limit: input.limit };
  }
  const rows = await db.orm.public.Project.where({ organizationId, workspaceId }).all();
  const search = input.search?.toLocaleLowerCase();
  const visible = rows
    .filter((project) => canViewArchived && (input.includeArchived === "true" || input.status === "archived") || project.status !== "archived")
    .filter((project) => !input.status || project.status === input.status)
    .filter((project) => !search || project.name.toLocaleLowerCase().includes(search))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id));
  return { items: visible.slice((input.page - 1) * input.limit, input.page * input.limit), total: visible.length, page: input.page, limit: input.limit };
}

export async function updateProject(organizationId: string, workspaceId: string, projectId: string, input: { name?: string; description?: string | null; startAt?: Date | null; dueAt?: Date | null }) {
  const current = await getProject(organizationId, workspaceId, projectId);
  if (!current || current.status === "archived") return null;
  const nameChanged = input.name !== undefined && input.name !== current.name;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const slug = nameChanged ? await uniqueSlug(workspaceId, input.name!, projectId) : undefined;
    try {
      return await db.orm.public.Project.where({ organizationId, workspaceId, id: projectId, status: current.status }).updateFirst({
        ...input, ...(slug ? { slug } : {}), updatedAt: new Date(),
      });
    } catch (error) {
      if (!slug || !(await db.orm.public.Project.where({ workspaceId, slug }).first())) throw error;
    }
  }
  throw new Error("PROJECT_SLUG_CONFLICT");
}

export async function changeProjectOwner(organizationId: string, workspaceId: string, projectId: string, ownerId: string) {
  const current = await getProject(organizationId, workspaceId, projectId);
  if (!current || current.status === "archived") return null;
  return db.orm.public.Project.where({ organizationId, workspaceId, id: projectId, status: current.status }).updateFirst({ ownerId, updatedAt: new Date() });
}

export async function changeProjectStatus(organizationId: string, workspaceId: string, projectId: string, status: "active" | "completed") {
  const current = await getProject(organizationId, workspaceId, projectId);
  if (!current || current.status === "archived") return null;
  if (current.status === status) return current;
  const now = new Date();
  return db.orm.public.Project.where({ organizationId, workspaceId, id: projectId, status: current.status }).updateFirst({ status, completedAt: status === "completed" ? (current.completedAt ?? now) : null, updatedAt: now });
}

export async function archiveProject(organizationId: string, workspaceId: string, projectId: string) {
  const current = await getProject(organizationId, workspaceId, projectId);
  if (!current || current.status === "archived") return null;
  const now = new Date();
  return db.orm.public.Project.where({ organizationId, workspaceId, id: projectId, status: current.status }).updateFirst({ status: "archived", statusBeforeArchive: current.status, archivedAt: now, updatedAt: now });
}

export async function restoreProject(organizationId: string, workspaceId: string, projectId: string) {
  const current = await getProject(organizationId, workspaceId, projectId);
  if (!current || current.status !== "archived") return null;
  const status = current.statusBeforeArchive === "completed" ? "completed" : "active";
  return db.orm.public.Project.where({ organizationId, workspaceId, id: projectId, status: "archived" }).updateFirst({ status, statusBeforeArchive: null, archivedAt: null, completedAt: status === "completed" ? (current.completedAt ?? new Date()) : null, updatedAt: new Date() });
}
