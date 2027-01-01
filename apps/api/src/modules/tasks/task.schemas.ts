import { z } from "zod";

const date = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
const statuses = ["todo", "in_progress", "in_review", "done"] as const;
const priorities = ["low", "medium", "high", "urgent"] as const;

export const taskParamsSchema = z.object({ organizationId: z.uuid(), workspaceId: z.uuid(), projectId: z.uuid() });
export const taskIdParamsSchema = taskParamsSchema.extend({ taskId: z.uuid() });
const datesValid = (v: { startAt?: Date | null; dueAt?: Date | null }) => !v.startAt || !v.dueAt || v.dueAt >= v.startAt;
export const createTaskSchema = z.object({ title: z.string().trim().min(1).max(200), description: z.string().trim().max(5000).nullable().optional(), status: z.enum(statuses).optional(), priority: z.enum(priorities).optional(), assigneeId: z.uuid().nullable().optional(), startAt: date.nullable().optional(), dueAt: date.nullable().optional() }).strict().refine(datesValid, { path: ["dueAt"], message: "Due date cannot be earlier than start date." });
export const updateTaskSchema = z.object({ title: z.string().trim().min(1).max(200).optional(), description: z.string().trim().max(5000).nullable().optional(), startAt: date.nullable().optional(), dueAt: date.nullable().optional() }).strict().refine((v) => Object.keys(v).length > 0, { message: "At least one field is required." }).refine(datesValid, { path: ["dueAt"], message: "Due date cannot be earlier than start date." });
export const taskStatusSchema = z.object({ status: z.enum(statuses) }).strict();
export const taskPrioritySchema = z.object({ priority: z.enum(priorities) }).strict();
export const taskAssigneeSchema = z.object({ assigneeId: z.uuid().nullable() }).strict();
const flag = z.enum(["true", "false"]);
const labelIds = z.union([z.string().max(2000).transform(s => s.split(",")), z.array(z.string())])
  .pipe(z.array(z.uuid().toLowerCase()).min(1).max(50));
export const taskListSchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(100).optional(),
  status: z.enum(statuses).optional(),
  priority: z.enum(priorities).optional(),
  assigneeId: z.union([z.uuid().toLowerCase(), z.literal("unassigned")]).optional(),
  includeArchived: flag.default("false"),
  parentTaskId: z.uuid().toLowerCase().optional(),
  hasSubtasks: flag.optional(),
  labelIds: labelIds.optional(),
  deadline: z.enum(["overdue", "upcoming", "none"]).optional(),
  dueFrom: date.optional(),
  dueTo: date.optional(),
}).refine(q => !q.dueFrom || !q.dueTo || q.dueFrom <= q.dueTo, "Invalid due date range.")
  .refine(q => q.deadline !== "none" || (!q.dueFrom && !q.dueTo), "A missing date cannot be in a range.");
