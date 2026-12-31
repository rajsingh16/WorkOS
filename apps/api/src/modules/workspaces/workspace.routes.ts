import { Router } from "express";
import { requireOrganizationMembership, requireOrganizationRole } from "../../middleware/organization.middleware.js";
import { createWorkspace, getWorkspace, listWorkspaces, updateWorkspace, setWorkspaceStatus, listWorkspaceMembers, addWorkspaceMember, removeWorkspaceMember, hasWorkspaceMember } from "./workspace.service.js";
import { createWorkspaceSchema, updateWorkspaceSchema, workspaceListSchema, workspaceMemberSchema, workspaceParamsSchema,workspaceMemberParamsSchema, } from "./workspace.schemas.js";
const router = Router({ mergeParams: true });
router.use(requireOrganizationMembership);
const elevated = (r: string) => r === "owner" || r === "admin";
const id = (v: string | string[] | undefined) => Array.isArray(v) ? v[0]! : v!;
router.post("/", requireOrganizationRole("owner", "admin"), async (q,res,next)=>{try{const b=createWorkspaceSchema.safeParse(q.body);if(!b.success)return res.status(400).json({success:false,errors:b.error.issues});res.status(201).json({success:true,data:await createWorkspace(q.organization!.organizationId,q.auth!.userId,b.data.name,b.data.description)});}catch(e){next(e);}});

router.get("/", async(q,res,next)=>{try{const b=workspaceListSchema.safeParse(q.query);if(!b.success)return res.status(400).json({success:false,errors:b.error.issues});res.json({success:true,data:await listWorkspaces(q.organization!.organizationId,b.data.status,q.auth!.userId,elevated(q.organization!.role),b.data.page,b.data.limit)});}catch(e){next(e);}});

router.get("/:workspaceId", async(q,res,next)=>{try{const w=await getWorkspace(q.organization!.organizationId,id(q.params.workspaceId));if(!w||(w.status!=="active"&&!elevated(q.organization!.role))||(!elevated(q.organization!.role)&&!(await dbMember(q.organization!.organizationId,w.id,q.auth!.userId))))return res.status(404).json({success:false,message:"Workspace not found."});res.json({success:true,data:w});}catch(e){next(e);}});

router.patch("/:workspaceId", async (q, res, next) => {
    try {
      const params = workspaceParamsSchema.safeParse(q.params);
  
      if (!params.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid workspace ID.",
        });
      }
  
      const organizationId = q.organization!.organizationId;
      const workspaceId = params.data.workspaceId;
      const userId = q.auth!.userId;
      const role = q.organization!.role;
  
      const workspace = await getWorkspace(
        organizationId,
        workspaceId
      );
  
      if (!workspace) {
        return res.status(404).json({
          success: false,
          message: "Workspace not found.",
        });
      }
  
      const canUpdate =
        elevated(role) ||
        (
          role === "manager" &&
          await hasWorkspaceMember(
            organizationId,
            workspaceId,
            userId
          )
        );
  
      if (!canUpdate) {
        return res.status(403).json({
          success: false,
          message: "Insufficient permissions.",
        });
      }
  
      if (workspace.status === "archived") {
        return res.status(409).json({
          success: false,
          message: "Archived workspaces cannot be updated.",
        });
      }
  
      const body = updateWorkspaceSchema.safeParse(q.body);
  
      if (!body.success) {
        return res.status(400).json({
          success: false,
          errors: body.error.issues,
        });
      }
  
      const updated = await updateWorkspace(
        organizationId,
        workspaceId,
        body.data
      );
  
      if (!updated) {
        return res.status(409).json({
          success: false,
          message: "Workspace could not be updated.",
        });
      }
  
      return res.json({
        success: true,
        data: updated,
      });
  
    } catch (error) {
      next(error);
    }
  });

router.post("/:workspaceId/archive", requireOrganizationRole("owner","admin"), async(q,res,next)=>{try{res.json({success:true,data:await setWorkspaceStatus(q.organization!.organizationId,id(q.params.workspaceId),"archived")});}catch(e){next(e);}});

router.post("/:workspaceId/restore", requireOrganizationRole("owner","admin"), async(q,res,next)=>{try{res.json({success:true,data:await setWorkspaceStatus(q.organization!.organizationId,id(q.params.workspaceId),"active")});}catch(e){next(e);}});

router.get("/:workspaceId/members", async (q, res, next) => {
    try {
      const params = workspaceParamsSchema.safeParse(q.params);
  
      if (!params.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid workspace ID.",
        });
      }
  
      const organizationId = q.organization!.organizationId;
      const userId = q.auth!.userId;
      const role = q.organization!.role;
      const workspaceId = params.data.workspaceId;
  
      const workspace = await getWorkspace(
        organizationId,
        workspaceId
      );
  
      if (!workspace) {
        return res.status(404).json({
          success: false,
          message: "Workspace not found.",
        });
      }
  
      if (!elevated(role)) {
        const isMember = await hasWorkspaceMember(
          organizationId,
          workspaceId,
          userId
        );
  
        if (workspace.status !== "active" || !isMember) {
          return res.status(404).json({
            success: false,
            message: "Workspace not found.",
          });
        }
      }
  
      const members = await listWorkspaceMembers(
        organizationId,
        workspaceId
      );
  
      return res.status(200).json({
        success: true,
        data: members,
      });
    } catch (error) {
      next(error);
    }
  });

router.post("/:workspaceId/members", requireOrganizationRole("owner","admin"), async(q,res,next)=>{try{const b=workspaceMemberSchema.safeParse(q.body);if(!b.success)return res.status(400).json({success:false,errors:b.error.issues});res.status(201).json({success:true,data:await addWorkspaceMember(q.organization!.organizationId,id(q.params.workspaceId),b.data.userId,q.auth!.userId)});}catch(e){next(e);}});

router.delete(
    "/:workspaceId/members/:userId",
    requireOrganizationRole("owner", "admin"),
    async (q, res, next) => {
      try {
        const params = workspaceMemberParamsSchema.safeParse(
          q.params
        );
  
        if (!params.success) {
          return res.status(400).json({
            success: false,
            message: "Invalid workspace or member ID.",
          });
        }
  
        const organizationId = q.organization!.organizationId;
        const { workspaceId, userId } = params.data;
  
        const workspace = await getWorkspace(
          organizationId,
          workspaceId
        );
  
        if (!workspace) {
          return res.status(404).json({
            success: false,
            message: "Workspace not found.",
          });
        }
  
        if (workspace.status === "archived") {
          return res.status(409).json({
            success: false,
            message:
              "Members cannot be removed from an archived workspace.",
          });
        }
  
        const removed = await removeWorkspaceMember(
          organizationId,
          workspaceId,
          userId
        );
  
        if (!removed) {
          return res.status(404).json({
            success: false,
            message: "Workspace member not found.",
          });
        }
  
        return res.json({
          success: true,
          message: "Workspace member removed.",
        });
  
      } catch (error) {
        next(error);
      }
    }
  );

const dbMember = hasWorkspaceMember;
export default router;

