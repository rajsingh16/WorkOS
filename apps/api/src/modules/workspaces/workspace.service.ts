import { db } from "../../prisma/db.js";

const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workspace";
async function uniqueSlug(organizationId: string, name: string) {
  const base = slugify(name); let slug = base; let n = 2;
  while (await db.orm.public.Workspace.where({ organizationId, slug }).first()) slug = `${base}-${n++}`;
  return slug;
}
export async function createWorkspace(organizationId: string, userId: string, name: string, description?: string) {
  return db.transaction(async tx => { const workspace = await tx.orm.public.Workspace.create({ organizationId, name, slug: await uniqueSlug(organizationId, name), description: description ?? null, createdById: userId }); await tx.orm.public.WorkspaceMembership.create({ workspaceId: workspace.id, organizationId, userId, addedById: userId }); return workspace; });
}
export const getWorkspace = (organizationId: string, id: string) => db.orm.public.Workspace.where({ organizationId, id }).first();

export async function listWorkspaces(organizationId: string, status: "active" | "archived", userId: string, elevated: boolean, page: number, limit: number) {
  if (!elevated && status === "archived") {
    return {
      items: [],
      total: 0,
      page,
      limit,
    };
  }
  const rows = await db.orm.public.Workspace.where({ organizationId, status }).all();
  const visible = elevated ? rows : (await db.orm.public.WorkspaceMembership.where({ organizationId, userId }).all()).map(m => rows.find(w => w.id === m.workspaceId)).filter(Boolean);
  return { items: visible.slice((page - 1) * limit, page * limit), total: visible.length, page, limit };
}
export async function updateWorkspace(
  organizationId: string,
  id: string,
  data: {
    name?: string;
    description?: string;
  }
) {
  const current = await db.orm.public.Workspace
    .where({
      organizationId,
      id,
      status: "active",
    })
    .first();

  if (!current) return null;

  const shouldUpdateSlug =
    data.name !== undefined &&
    slugify(data.name) !== slugify(current.name);

  return db.orm.public.Workspace
    .where({
      organizationId,
      id,
      status: "active",
    })
    .updateFirst({
      ...data,
      ...(shouldUpdateSlug && data.name
        ? {
            slug: await uniqueSlug(
              organizationId,
              data.name
            ),
          }
        : {}),
      updatedAt: new Date(),
    });
}

export const setWorkspaceStatus = (
  organizationId: string,
  id: string,
  status: "active" | "archived"
) => {
  const now = new Date();

  return db.orm.public.Workspace
    .where({ organizationId, id })
    .updateFirst({
      status,
      archivedAt: status === "archived" ? now : null,
      updatedAt: now,
    });
};

export const listWorkspaceMembers = (
  organizationId: string, 
  workspaceId: string
) => 
  db.orm.public.WorkspaceMembership.where
  (
    { 
      organizationId, 
      workspaceId 
    }
  ).all();

export async function addWorkspaceMember(organizationId: string, workspaceId: string, userId: string, addedById: string) { const workspace = await db.orm.public.Workspace.where({ organizationId, id: workspaceId, status: "active" }).first(); if (!workspace) return null; if (!(await db.orm.public.Membership.where({ organizationId, userId }).first())) return null; if (await db.orm.public.WorkspaceMembership.where({ organizationId, workspaceId, userId }).first()) throw new Error("DUPLICATE"); return db.orm.public.WorkspaceMembership.create({ organizationId, workspaceId, userId, addedById }); }

export async function removeWorkspaceMember(
  organizationId: string,
  workspaceId: string,
  userId: string
) {
  const workspace = await db.orm.public.Workspace
    .where({
      organizationId,
      id: workspaceId,
      status: "active",
    })
    .first();

  if (!workspace) return null;

  return db.orm.public.WorkspaceMembership
    .where({
      organizationId,
      workspaceId,
      userId,
    })
    .deleteFirst();
}
export const hasWorkspaceMember = async (organizationId: string, workspaceId: string, userId: string) => !!(await db.orm.public.WorkspaceMembership.where({ organizationId, workspaceId, userId }).first());
