import { z } from "zod";

const uuid = z.uuid().toLowerCase();
const name = z.string().trim().min(1).max(100).regex(/^[^\x00-\x1f]+$/);
const properties = {
  name,
  color: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional(),
  wipLimit: z.number().int().min(1).max(10000).nullable().optional(),
};
const position = z.union([
  z.enum(["start", "end"]),
  z.strictObject({ previousId: uuid, nextId: uuid }).refine(p => p.previousId !== p.nextId),
]);

export const empty = z.strictObject({}).default({});
export const rename = z.strictObject({ name });
export const createColumn = z.strictObject({
  ...properties, status: z.enum(["todo", "in_progress", "in_review", "done"]),
});
export const editColumn = z.strictObject(properties).partial().refine(v => Object.keys(v).length > 0);
export const moveColumn = z.strictObject({ position });
export const moveTask = z.strictObject({
  columnId: uuid, position,
  expectedColumnId: uuid.optional(),
  expectedUpdatedAt: z.iso.datetime({ offset: true }).optional(),
});
