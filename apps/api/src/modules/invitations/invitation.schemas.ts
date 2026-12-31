import { z } from "zod";

export const invitationParamsSchema = z.object({ organizationId: z.uuid(), invitationId: z.uuid() });
export const createInvitationSchema = z.object({ email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()), role: z.enum(["admin", "manager", "member"]) }).strict();
export const invitationListSchema = z.object({ status: z.enum(["pending", "accepted", "expired", "revoked"]).optional(), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(25) });
export const tokenSchema = z.object({ token: z.string().min(32).max(256) }).strict();
