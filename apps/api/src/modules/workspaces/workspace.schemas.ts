import { z } from "zod";

export const workspaceParamsSchema = z.object({ organizationId: z.uuid(), workspaceId: z.uuid() });
export const createWorkspaceSchema = z.object({ name: z.string().trim().min(2).max(100), description: z.string().trim().max(1000).optional() }).strict();
export const updateWorkspaceSchema = createWorkspaceSchema.partial().refine(v => Object.keys(v).length > 0).strict();
export const workspaceListSchema = z.object({ status: z.enum(["active", "archived"]).default("active"), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(25) });
export const workspaceMemberParamsSchema = z.object({ organizationId: z.uuid(), workspaceId: z.uuid(), userId: z.uuid() });
export const workspaceMemberSchema = z.object({ userId: z.uuid() }).strict();
