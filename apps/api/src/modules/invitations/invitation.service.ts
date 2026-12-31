import { createHash, randomBytes, randomUUID } from "node:crypto";
import { db } from "../../prisma/db.js";
import { env } from "../../config/env.js";

const expiryDays = 7;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const publicInvitation = (i: any) => ({ id: i.id, organizationId: i.organizationId, email: i.email, role: i.role, status: i.status === "pending" && i.expiresAt <= new Date() ? "expired" : i.status, expiresAt: i.expiresAt, acceptedAt: i.acceptedAt, revokedAt: i.revokedAt, createdAt: i.createdAt, updatedAt: i.updatedAt });

export async function createInvitation(
  organizationId: string,
  inviterId: string,
  email: string,
  role: "admin" | "manager" | "member"
) {
  // Normalize the invited email.
  const normalizedEmail = email.trim().toLowerCase();

  // Verify the inviter's organization membership.
  const inviterMembership = await db.orm.public.Membership
    .where({
      organizationId,
      userId: inviterId,
    })
    .first();

  if (
    !inviterMembership ||
    (
      inviterMembership.role !== "owner" &&
      (
        inviterMembership.role !== "admin" ||
        role === "admin"
      )
    )
  ) {
    throw new Error("FORBIDDEN");
  }

  // Find the invited user using supported scalar fields.
  const existingUser = await db.orm.public.User
    .where({ email: normalizedEmail })
    .first();

  // Check whether the user is already a member.
  if (existingUser) {
    const existingMembership = await db.orm.public.Membership
      .where({
        organizationId,
        userId: existingUser.id,
      })
      .first();

    if (existingMembership) {
      throw new Error("MEMBER_EXISTS");
    }
  }

  // Check for an existing pending invitation.
  const existing = await db.orm.public.Invitation
    .where({
      organizationId,
      email: normalizedEmail,
      status: "pending",
    })
    .first();

  if (existing && existing.expiresAt > new Date()) {
    throw new Error("DUPLICATE_INVITATION");
  }

  // Mark an expired pending invitation as expired.
  if (existing) {
    await db.orm.public.Invitation
      .where({ id: existing.id })
      .updateFirst({
        status: "expired",
      });
  }

  // Generate a secure invitation token.
  const token = randomBytes(32).toString("base64url");

  const invitation = await db.orm.public.Invitation.create({
    id: randomUUID(),
    organizationId,
    email: normalizedEmail,
    role,
    tokenHash: hash(token),
    inviterId,
    status: "pending",
    expiresAt: new Date(
      Date.now() + expiryDays * 86400000
    ),
  });

  return {
    invitation: publicInvitation(invitation),
    acceptanceUrl:
      env.NODE_ENV === "development"
        ? `${env.CORS_ORIGIN}/accept-invitation?token=${token}`
        : undefined,
  };
}

export async function listInvitations(organizationId: string, status?: string, page = 1, limit = 25) {
  const rows = await db.orm.public.Invitation.where({ organizationId, ...(status ? { status } : {}) } as any).all();
  const start = (page - 1) * limit;
  return { items: rows.slice(start, start + limit).map(publicInvitation), page, limit, total: rows.length };
}
export async function getInvitation(organizationId: string, id: string) { const i = await db.orm.public.Invitation.where({ organizationId, id }).first(); return i ? publicInvitation(i) : null; }
export async function changeInvitation(organizationId: string, id: string, action: "revoke" | "resend", actorRole: "owner" | "admin") {
  const i = await db.orm.public.Invitation.where({ organizationId, id }).first();

  if (
    !i ||
    i.status === "accepted" ||
    i.status === "revoked" ||
    (action === "revoke" && i.status !== "pending")
  ) {
    return null;
  }

  if (actorRole === "admin" && i.role === "admin") throw new Error("FORBIDDEN");

  if (action === "revoke") {
    const revoked = await db.orm.public.Invitation
      .where({
        id,
        organizationId,
        status: "pending",
      })
      .updateFirst({
        status: "revoked",
        revokedAt: new Date(),
      });
  
    return revoked ? publicInvitation(revoked) : null;
  }

  const token = randomBytes(32).toString("base64url");
  const updated = await db.orm.public.Invitation.where({ id }).updateFirst({ tokenHash: hash(token), status: "pending", expiresAt: new Date(Date.now() + expiryDays * 86400000), revokedAt: null });
  return { invitation: publicInvitation(updated), acceptanceUrl: env.NODE_ENV === "development" ? `${env.CORS_ORIGIN}/accept-invitation?token=${token}` : undefined };
}
export async function previewInvitation(token: string) { const i = await db.orm.public.Invitation.where({ tokenHash: hash(token) }).include("organization").first(); if (!i || i.status !== "pending" || i.expiresAt <= new Date()) return null; return { organizationName: i.organization.name, role: i.role, expiresAt: i.expiresAt }; }
export async function acceptInvitation(token: string, userId: string, email: string) {
  const i = await db.orm.public.Invitation.where({ tokenHash: hash(token) }).first();
  if (!i || i.status !== "pending" || i.expiresAt <= new Date() || i.email !== email.toLowerCase()) throw new Error("INVALID_INVITATION");
  if (await db.orm.public.Membership.where({ organizationId: i.organizationId, userId }).first()) throw new Error("ALREADY_MEMBER");
  const result = await db.transaction(async (tx) => { await tx.orm.public.Membership.create({ organizationId: i.organizationId, userId, role: i.role }); return tx.orm.public.Invitation.where({ id: i.id, status: "pending" }).updateFirst({ status: "accepted", acceptedAt: new Date(), acceptedById: userId }); });
  return result;
}
