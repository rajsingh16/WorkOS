import { z } from "zod";

const date = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
export const projectParamsSchema = z.object({ organizationId: z.uuid(), workspaceId: z.uuid() });
export const projectIdParamsSchema = projectParamsSchema.extend({ projectId: z.uuid() });
export const createProjectSchema = z.object({ name: z.string().trim().min(2).max(100), description: z.string().trim().max(2000).optional(), startAt: date.optional(), dueAt: date.optional() }).strict().refine((v) => !v.startAt || !v.dueAt || v.dueAt >= v.startAt, { path: ["dueAt"], message: "Due date cannot be earlier than start date." });
export const updateProjectSchema = z.object({ name: z.string().trim().min(2).max(100).optional(), description: z.string().trim().max(2000).nullable().optional(), startAt: date.nullable().optional(), dueAt: date.nullable().optional() }).strict().refine((v) => Object.keys(v).length > 0, { message: "At least one field is required." });
export const projectListSchema = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(25), search: z.string().trim().max(100).optional(), status: z.enum(["active", "completed", "archived"]).optional(), includeArchived: z.enum(["true", "false"]).default("false") });
export const projectOwnerSchema = z.object({ ownerId: z.uuid() }).strict();
export const projectStatusSchema = z.object({ status: z.enum(["active", "completed"]) }).strict();
