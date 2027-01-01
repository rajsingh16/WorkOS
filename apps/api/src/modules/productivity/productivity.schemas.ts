import { z } from "zod";
import { taskParamsSchema } from "../tasks/task.schemas.js";

const id = z.uuid().toLowerCase();
export const params = taskParamsSchema.extend({
  taskId: id.optional(),
  labelId: id.optional(),
  itemId: id.optional(),
});
export const list = z.strictObject({ includeArchived: z.enum(["true", "false"]).default("false") });
const text = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .regex(/^[^\x00-\x1f]+$/);
export const label = z.strictObject({
  name: text(100),
  color: z.string().regex(/^#[a-fA-F0-9]{6}$/),
  description: z
    .string()
    .trim()
    .max(1000)
    .regex(/^[^\x00]*$/)
    .nullable()
    .optional(),
});
export const editLabel = label
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Supply at least one field.");
export const attach = z.strictObject({ labelId: id });
export const parent = z.strictObject({ parentTaskId: id.nullable() });
export const item = z.strictObject({ title: text(200) });
export const completion = z.strictObject({ completed: z.boolean() });
