import { db } from "../../prisma/db.js";

export async function listUserOrganizations(userId: string) {
  const memberships = await db.orm.public.Membership
    .where({ userId })
    .include("organization")
    .all();

  return memberships.map((membership) => ({
    id: membership.organization.id,
    name: membership.organization.name,
    slug: membership.organization.slug,
    role: membership.role,
    createdAt: membership.organization.createdAt,
  }));
}

export async function getOrganizationById(organizationId: string) {
  return db.orm.public.Organization
    .where({ id: organizationId })
    .first();
}

export async function updateOrganizationName(
  organizationId: string,
  name: string,
) {
  await db.orm.public.Organization
    .where({ id: organizationId })
    .updateAll({ name });

  return getOrganizationById(organizationId);
}