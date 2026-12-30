import { z } from "zod";

export const memberRoleSchema = z
  .object({
    role: z.enum(["admin", "manager", "member"]),
  })
  .strict();

export const memberUserIdParamsSchema = z.object({
  userId: z.uuid(),
});