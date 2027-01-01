import { Router } from "express";
import { db } from "../../prisma/db.js";
import { requireOrganizationMembership } from "../../middleware/organization.middleware.js";
import { hasWorkspaceMember } from "../workspaces/workspace.service.js";
import { archiveProject, changeProjectOwner, changeProjectStatus, createProject, getProject, listProjects, restoreProject, updateProject } from "./project.service.js";
import { createProjectSchema, projectIdParamsSchema, projectListSchema, projectOwnerSchema, projectParamsSchema, projectStatusSchema, updateProjectSchema } from "./project.schemas.js";
import taskRoutes from "../tasks/task.routes.js";
import boardRoutes from "../boards/board.routes.js";
import productivityRoutes from "../productivity/productivity.routes.js";
import { WorkflowError } from "../boards/ordering.js";
import type { ErrorRequestHandler } from "express";

const router = Router({ mergeParams: true });
router.use(requireOrganizationMembership);
const elevated = (role: string) => role === "owner" || role === "admin";
const params = (req: Parameters<Parameters<typeof router.get>[1]>[0]) => projectParamsSchema.safeParse(req.params);

router.use(async (req, res, next) => {
  const parsed = params(req);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid organization or workspace ID." });
  try {
    const { organizationId, workspaceId } = parsed.data;
    const workspace = await db.orm.public.Workspace.where({ organizationId, id: workspaceId }).first();
    if (!workspace) return res.status(404).json({ success: false, message: "Workspace not found." });
    if (!elevated(req.organization!.role) && (workspace.status !== "active" || !(await hasWorkspaceMember(organizationId, workspaceId, req.auth!.userId)))) return res.status(404).json({ success: false, message: "Workspace not found." });
    req.workspace = { id: workspaceId, status: workspace.status };
    next();
  } catch (error) { next(error); }
});

router.use("/:projectId", boardRoutes);
router.use("/:projectId", productivityRoutes);
router.use("/:projectId/tasks", taskRoutes);
const workflowErrors: ErrorRequestHandler = (error, _req, res, next) => {
  if (error instanceof WorkflowError) {
    res.status(error.code).json({ success: false, message: error.message });
  } else next(error);
};
router.use(workflowErrors);

const canManage = async (req: Parameters<Parameters<typeof router.get>[1]>[0]) => elevated(req.organization!.role) || (req.organization!.role === "manager" && await hasWorkspaceMember(req.organization!.organizationId, req.workspace!.id, req.auth!.userId));
const projectParams = (req: Parameters<Parameters<typeof router.get>[1]>[0]) => projectIdParamsSchema.safeParse(req.params);
const unavailable = (res: Parameters<Parameters<typeof router.get>[1]>[1]) => res.status(409).json({ success: false, message: "Project or workspace lifecycle state prevents this operation." });

router.post("/", async (req, res, next) => {
  try {
    if (req.workspace!.status !== "active") return unavailable(res);
    if (!(await canManage(req))) return res.status(403).json({ success: false, message: "Insufficient permissions." });
    const body = createProjectSchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ success: false, errors: body.error.issues });
    const project = await createProject(req.organization!.organizationId, req.workspace!.id, req.auth!.userId, body.data);
    return res.status(201).json({ success: true, data: project });
  } catch (error) { if (error instanceof Error && error.message === "PROJECT_SLUG_CONFLICT") return res.status(409).json({ success: false, message: "A project with a conflicting slug already exists." }); next(error); }
});

router.get("/", async (req, res, next) => {
  try {
    const query = projectListSchema.safeParse(req.query);
    if (!query.success) return res.status(400).json({ success: false, errors: query.error.issues });
    return res.json({ success: true, data: await listProjects(req.organization!.organizationId, req.workspace!.id, query.data, elevated(req.organization!.role)) });
  } catch (error) { next(error); }
});

router.get("/:projectId", async (req, res, next) => {
  try {
    const p = projectParams(req);
    if (!p.success) return res.status(400).json({ success: false, message: "Invalid project ID." });
    const project = await getProject(req.organization!.organizationId, req.workspace!.id, p.data.projectId);
    if (!project || (project.status === "archived" && !elevated(req.organization!.role))) return res.status(404).json({ success: false, message: "Project not found." });
    return res.json({ success: true, data: project });
  } catch (error) { next(error); }
});

router.patch("/:projectId", async (req, res, next) => {
  try {
    const p = projectParams(req); if (!p.success) return res.status(400).json({ success: false, message: "Invalid project ID." });
    const body = updateProjectSchema.safeParse(req.body); if (!body.success) return res.status(400).json({ success: false, errors: body.error.issues });
    if (!(await canManage(req))) return res.status(403).json({ success: false, message: "Insufficient permissions." });
    if (req.workspace!.status !== "active") return unavailable(res);
    const current = await getProject(p.data.organizationId, p.data.workspaceId, p.data.projectId);
    if (!current) return res.status(404).json({ success: false, message: "Project not found." });
    if (current.status === "archived") {
      if (req.organization!.role === "manager") return res.status(404).json({ success: false, message: "Project not found." });
      return unavailable(res);
    }
    const startAt = body.data.startAt === undefined ? current.startAt : body.data.startAt;
    const dueAt = body.data.dueAt === undefined ? current.dueAt : body.data.dueAt;
    if (startAt && dueAt && dueAt < startAt) return res.status(400).json({ success: false, message: "Due date cannot be earlier than start date." });
    const updated = await updateProject(p.data.organizationId, p.data.workspaceId, p.data.projectId, body.data);
    if (!updated) return unavailable(res);
    return res.json({ success: true, data: updated });
  } catch (error) { if (error instanceof Error && error.message === "PROJECT_SLUG_CONFLICT") return res.status(409).json({ success: false, message: "A project with a conflicting slug already exists." }); next(error); }
});

router.patch("/:projectId/owner", async (req, res, next) => {
  try {
    const p = projectParams(req); if (!p.success) return res.status(400).json({ success: false, message: "Invalid project ID." });
    if (!elevated(req.organization!.role)) return res.status(403).json({ success: false, message: "Only owners and admins can change project ownership." });
    const body = projectOwnerSchema.safeParse(req.body); if (!body.success) return res.status(400).json({ success: false, errors: body.error.issues });
    if (req.workspace!.status !== "active") return unavailable(res);
    const project = await getProject(p.data.organizationId, p.data.workspaceId, p.data.projectId);
    if (!project) return res.status(404).json({ success: false, message: "Project not found." });
    if (project.status === "archived") return unavailable(res);
    const member = await db.orm.public.Membership.where({ organizationId: p.data.organizationId, userId: body.data.ownerId }).first();
    const workspaceAccess = member?.role === "owner" || member?.role === "admin" || await hasWorkspaceMember(p.data.organizationId, p.data.workspaceId, body.data.ownerId);
    if (!member || !workspaceAccess) return res.status(400).json({ success: false, message: "Owner must be an organization member with workspace access." });
    const updated = await changeProjectOwner(p.data.organizationId, p.data.workspaceId, p.data.projectId, body.data.ownerId);
    if (!updated) return unavailable(res);
    return res.json({ success: true, data: updated });
  } catch (error) { next(error); }
});

router.patch("/:projectId/status", async (req, res, next) => {
  try {
    const p = projectParams(req); if (!p.success) return res.status(400).json({ success: false, message: "Invalid project ID." });
    const body = projectStatusSchema.safeParse(req.body); if (!body.success) return res.status(400).json({ success: false, errors: body.error.issues });
    if (!(await canManage(req))) return res.status(403).json({ success: false, message: "Insufficient permissions." });
    if (req.workspace!.status !== "active") return unavailable(res);
    const project = await getProject(p.data.organizationId, p.data.workspaceId, p.data.projectId);
    if (!project) return res.status(404).json({ success: false, message: "Project not found." });
    if (project.status === "archived") {
      if (req.organization!.role === "manager") return res.status(404).json({ success: false, message: "Project not found." });
      return unavailable(res);
    }
    const updated = await changeProjectStatus(p.data.organizationId, p.data.workspaceId, p.data.projectId, body.data.status);
    if (!updated) return unavailable(res);
    return res.json({ success: true, data: updated });
  } catch (error) { next(error); }
});

router.post("/:projectId/archive", async (req, res, next) => {
  try {
    const p = projectParams(req); if (!p.success) return res.status(400).json({ success: false, message: "Invalid project ID." });
    if (!elevated(req.organization!.role)) return res.status(403).json({ success: false, message: "Only owners and admins can archive projects." });
    if (req.workspace!.status !== "active") return unavailable(res);
    const project = await getProject(p.data.organizationId, p.data.workspaceId, p.data.projectId);
    if (!project) return res.status(404).json({ success: false, message: "Project not found." });
    if (project.status === "archived") return unavailable(res);
    const updated = await archiveProject(p.data.organizationId, p.data.workspaceId, p.data.projectId);
    if (!updated) return unavailable(res);
    return res.json({ success: true, data: updated });
  } catch (error) { next(error); }
});

router.post("/:projectId/restore", async (req, res, next) => {
  try {
    const p = projectParams(req); if (!p.success) return res.status(400).json({ success: false, message: "Invalid project ID." });
    if (!elevated(req.organization!.role)) return res.status(403).json({ success: false, message: "Only owners and admins can restore projects." });
    if (req.workspace!.status !== "active") return unavailable(res);
    const project = await getProject(p.data.organizationId, p.data.workspaceId, p.data.projectId);
    if (!project) return res.status(404).json({ success: false, message: "Project not found." });
    if (project.status !== "archived") return unavailable(res);
    const updated = await restoreProject(p.data.organizationId, p.data.workspaceId, p.data.projectId);
    if (!updated) return unavailable(res);
    return res.json({ success: true, data: updated });
  } catch (error) { next(error); }
});

export default router;
