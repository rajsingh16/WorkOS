import { z } from "zod";

export const organizationIdParamsSchema = z.object({
  organizationId: z.uuid(),
});

export const updateOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
  })
  .strict();

export const createOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
  })
  .strict();

export type UpdateOrganizationInput = z.infer<
  typeof updateOrganizationSchema
>;
