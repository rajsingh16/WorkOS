import { Router } from "express";
import { db } from "../../prisma/db.js";
import { hasWorkspaceMember } from "../workspaces/workspace.service.js";
import { taskParamsSchema, taskIdParamsSchema, taskListSchema, createTaskSchema, updateTaskSchema, taskStatusSchema, taskPrioritySchema, taskAssigneeSchema } from "./task.schemas.js";
import { archiveTask, changeTaskAssignee, changeTaskPriority, changeTaskStatus, createTask, getTask, restoreTask, updateTask } from "./task.service.js";
import { listTasks, readTask } from "./task.read.js";

const router = Router({ mergeParams: true });
const elevated = (role: string) => role === "owner" || role === "admin";
const canManage = async (req: any) => elevated(req.organization.role) || (req.organization.role === "manager" && await hasWorkspaceMember(req.organization.organizationId, req.workspace.id, req.auth.userId));
const canViewArchivedTasks = canManage;
const idParams = (req: any) => taskIdParamsSchema.safeParse(req.params);
const invalid = (res: any, message: string) => res.status(400).json({ success: false, message });
const lifecycle = (res: any) => res.status(409).json({ success: false, message: "Project or workspace lifecycle state prevents this operation." });

router.use(async (req, res, next) => {
  const parsed = taskParamsSchema.safeParse(req.params);
  if (!parsed.success) return invalid(res, "Invalid organization, workspace, or project ID.");
  try {
    const p = parsed.data;
    const project = await db.orm.public.Project.where({ id: p.projectId, organizationId: p.organizationId, workspaceId: p.workspaceId }).first();
    if (!project || (project.status === "archived" && !elevated(req.organization!.role))) return res.status(404).json({ success: false, message: "Project not found." });
    req.projectStatus = project.status;
    req.projectId = p.projectId;
    next();
  } catch (e) { next(e); }
});

async function validateAssignee(req: any, assigneeId: string | null) {
  if (!assigneeId) return true;
  const orgId = req.organization.organizationId; const wsId = req.workspace.id;
  const member = await db.orm.public.Membership.where({ organizationId: orgId, userId: assigneeId }).first();
  return !!member && (member.role === "owner" || member.role === "admin" || await hasWorkspaceMember(orgId, wsId, assigneeId));
}

router.get("/", async (req, res, next) => {
  try {
    const q = taskListSchema.safeParse(req.query); if (!q.success) return res.status(400).json({ success: false, errors: q.error.issues });
    if (!elevated(req.organization!.role) && req.organization!.role !== "manager" && !(await hasWorkspaceMember(req.organization!.organizationId, req.workspace!.id, req.auth!.userId))) return res.status(404).json({ success: false, message: "Workspace not found." });
    const scope = { organizationId:req.organization!.organizationId, projectId:req.projectId! };
    res.json({ success: true, data: await listTasks(scope, q.data, await canViewArchivedTasks(req), req.workspace!.id, elevated(req.organization!.role)) });
  } catch (e) { next(e); }
});

router.post("/", async (req, res, next) => {
  try {
    const b = createTaskSchema.safeParse(req.body); if (!b.success) return res.status(400).json({ success: false, errors: b.error.issues });
    if (!(await canManage(req))) return res.status(403).json({ success: false, message: "Insufficient permissions." });
    if (req.workspace!.status !== "active" || req.projectStatus === "archived") return lifecycle(res);
    if (b.data.assigneeId && !(await validateAssignee(req, b.data.assigneeId))) return res.status(400).json({ success: false, message: "Assignee must be an organization member with workspace access." });
    const task = await createTask(req.organization!.organizationId, req.projectId!, req.auth!.userId, b.data);
    res.status(201).json({ success: true, data: task });
  } catch (e) { next(e); }
});

router.get("/:taskId", async (req, res, next) => {
  try {
    const p = idParams(req); if (!p.success) return invalid(res, "Invalid task ID.");
    const {organizationId,projectId,taskId,workspaceId} = p.data;
    const task = await readTask({organizationId,projectId},taskId,await canViewArchivedTasks(req),workspaceId,elevated(req.organization!.role));
    if (!task) return res.status(404).json({ success: false, message: "Task not found." });
    if (!elevated(req.organization!.role) && !(await hasWorkspaceMember(p.data.organizationId, p.data.workspaceId, req.auth!.userId))) return res.status(404).json({ success: false, message: "Task not found." });
    res.json({ success: true, data: task });
  } catch (e) { next(e); }
});

router.patch("/:taskId", async (req, res, next) => {
  try {
    const p = idParams(req); if (!p.success) return invalid(res, "Invalid task ID.");
    const b = updateTaskSchema.safeParse(req.body); if (!b.success) return res.status(400).json({ success: false, errors: b.error.issues });
    if (!(await canManage(req))) return res.status(403).json({ success: false, message: "Insufficient permissions." });
    const current = await getTask(p.data.organizationId, p.data.projectId, p.data.taskId);
    if (!current) return res.status(404).json({ success: false, message: "Task not found." });
    if (req.workspace!.status !== "active" || req.projectStatus === "archived" || current.archivedAt) return lifecycle(res);
    const startAt = b.data.startAt === undefined ? current.startAt : b.data.startAt; const dueAt = b.data.dueAt === undefined ? current.dueAt : b.data.dueAt;
    if (startAt && dueAt && dueAt < startAt) return res.status(400).json({ success: false, message: "Due date cannot be earlier than start date." });
    const result = await updateTask(p.data.organizationId, p.data.projectId, p.data.taskId, b.data);
    return result ? res.json({ success: true, data: result }) : lifecycle(res);
  } catch (e) { next(e); }
});

router.patch("/:taskId/assignee", async (req, res, next) => {
  try { const p=idParams(req); if(!p.success)return invalid(res,"Invalid task ID."); const b=taskAssigneeSchema.safeParse(req.body); if(!b.success)return res.status(400).json({success:false,errors:b.error.issues}); if(!(await canManage(req)))return res.status(403).json({success:false,message:"Insufficient permissions."}); if(req.workspace!.status!=="active"||req.projectStatus==="archived")return lifecycle(res); const t=await getTask(p.data.organizationId,p.data.projectId,p.data.taskId); if(!t)return res.status(404).json({success:false,message:"Task not found."}); if(t.archivedAt)return lifecycle(res); if(!(await validateAssignee(req,b.data.assigneeId)))return res.status(400).json({success:false,message:"Assignee must be an organization member with workspace access."}); const result=await changeTaskAssignee(p.data.organizationId,p.data.projectId,p.data.taskId,b.data.assigneeId); return result?res.json({success:true,data:result}):lifecycle(res); } catch(e){next(e);} });

router.patch("/:taskId/status", async (req, res, next) => {
  try { const p=idParams(req); if(!p.success)return invalid(res,"Invalid task ID."); const b=taskStatusSchema.safeParse(req.body); if(!b.success)return res.status(400).json({success:false,errors:b.error.issues}); const t=await getTask(p.data.organizationId,p.data.projectId,p.data.taskId); if(!t || (t.archivedAt&&!(await canViewArchivedTasks(req))))return res.status(404).json({success:false,message:"Task not found."}); if(req.workspace!.status!=="active"||req.projectStatus==="archived"||t.archivedAt)return lifecycle(res); const manager=await canManage(req); if(!manager && !(req.organization!.role==="member" && t.assigneeId===req.auth!.userId))return res.status(403).json({success:false,message:"Insufficient permissions."}); const expectedAssigneeId=manager?undefined:req.auth!.userId; const result=await changeTaskStatus(p.data.organizationId,p.data.projectId,p.data.taskId,b.data.status,expectedAssigneeId); return result?res.json({success:true,data:result}):res.status(409).json({success:false,message:"Task assignment or status changed before the update could be applied."}); } catch(e){next(e);} });

router.patch("/:taskId/priority", async (req, res, next) => {
  try { const p=idParams(req); if(!p.success)return invalid(res,"Invalid task ID."); const b=taskPrioritySchema.safeParse(req.body); if(!b.success)return res.status(400).json({success:false,errors:b.error.issues}); if(!(await canManage(req)))return res.status(403).json({success:false,message:"Insufficient permissions."}); if(req.workspace!.status!=="active"||req.projectStatus==="archived")return lifecycle(res); const t=await getTask(p.data.organizationId,p.data.projectId,p.data.taskId); if(!t)return res.status(404).json({success:false,message:"Task not found."}); if(t.archivedAt)return lifecycle(res); const result=await changeTaskPriority(p.data.organizationId,p.data.projectId,p.data.taskId,b.data.priority); return result?res.json({success:true,data:result}):lifecycle(res); } catch(e){next(e);} });

router.post("/:taskId/archive", async (req, res, next) => {
  try { const p=idParams(req); if(!p.success)return invalid(res,"Invalid task ID."); if(!(await canManage(req)))return res.status(403).json({success:false,message:"Insufficient permissions."}); if(req.workspace!.status!=="active"||req.projectStatus==="archived")return lifecycle(res); const t=await getTask(p.data.organizationId,p.data.projectId,p.data.taskId); if(!t)return res.status(404).json({success:false,message:"Task not found."}); if(t.archivedAt)return lifecycle(res); const result=await archiveTask(p.data.organizationId,p.data.projectId,p.data.taskId); return result?res.json({success:true,data:result}):lifecycle(res); } catch(e){next(e);} });

router.post("/:taskId/restore", async (req, res, next) => {
  try { const p=idParams(req); if(!p.success)return invalid(res,"Invalid task ID."); if(!(await canManage(req)))return res.status(403).json({success:false,message:"Insufficient permissions."}); if(req.workspace!.status!=="active"||req.projectStatus==="archived")return lifecycle(res); const t=await getTask(p.data.organizationId,p.data.projectId,p.data.taskId); if(!t)return res.status(404).json({success:false,message:"Task not found."}); if(!t.archivedAt)return lifecycle(res); const result=await restoreTask(p.data.organizationId,p.data.projectId,p.data.taskId); return result?res.json({success:true,data:result}):lifecycle(res); } catch(e){next(e);} });

export default router;


