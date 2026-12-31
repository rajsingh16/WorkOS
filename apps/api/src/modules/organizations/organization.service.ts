import { db } from "../../prisma/db.js";
import { randomUUID } from "node:crypto";
import { createOrganizationSlug } from "../auth/auth.service.js";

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

export async function createOrganization(userId: string, name: string) {
  // The random suffix makes collisions exceptionally unlikely; retries also
  // preserve correctness if a collision does occur.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const organizationId = randomUUID();
    const slug = createOrganizationSlug(name);

    try {
      return await db.transaction(async (tx) => {
        const organization = await tx.orm.public.Organization.create({
          id: organizationId,
          name,
          slug,
          ownerId: userId,
        });

        await tx.orm.public.Membership.create({
          organizationId,
          userId,
          role: "owner",
        });

        return {
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          ownerId: organization.ownerId,
          role: "owner" as const,
          createdAt: organization.createdAt,
        };
      });
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }

  throw new Error("Unable to create organization.");
}
