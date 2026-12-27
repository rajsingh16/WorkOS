
import { z } from "zod";

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),

  email: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),

  password: z.string().min(12).max(128),

  organizationName: z.string().trim().min(2).max(80),
}).strict();

export type RegisterInput = z.infer<typeof registerSchema>;
