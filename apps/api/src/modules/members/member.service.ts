
import { db } from "../../prisma/db.js";

export async function listOrganizationMembers(
  organizationId: string,
) {
  const memberships = await db.orm.public.Membership
    .where({ organizationId })
    .include("user")
    .all();

  return memberships.map((membership) => ({
    userId: membership.userId,
    name: membership.user.name,
    email: membership.user.email,
    role: membership.role,
    joinedAt: membership.createdAt,
  }));
}

export async function getOrganizationMember(
  organizationId: string,
  userId: string,
) {
  return db.orm.public.Membership
    .where({
      organizationId,
      userId,
    })
    .first();
}

export async function updateOrganizationMemberRole(
  organizationId: string,
  userId: string,
  role: "admin" | "manager" | "member",
) {
  await db.orm.public.Membership
    .where({
      organizationId,
      userId,
    })
    .updateAll({ role });

  return getOrganizationMember(organizationId, userId);
}

export async function removeOrganizationMember(
  organizationId: string,
  userId: string,
) {
  return db.orm.public.Membership
    .where({
      organizationId,
      userId,
    })
    .deleteFirst();
}
