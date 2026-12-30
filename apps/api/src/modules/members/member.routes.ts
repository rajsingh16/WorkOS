
import { Router } from "express";

import {
  requireOrganizationMembership,
  requireOrganizationRole,
} from "../../middleware/organization.middleware.js";

import {
  memberRoleSchema,
  memberUserIdParamsSchema,
} from "./member.schemas.js";

import {
  getOrganizationMember,
  listOrganizationMembers,
  removeOrganizationMember,
  updateOrganizationMemberRole,
} from "./member.service.js";

const router = Router({ mergeParams: true });

// GET organization members
router.get(
  "/",
  requireOrganizationMembership,
  async (req, res, next) => {
    try {
      const organizationId = req.organization!.organizationId;

      const members = await listOrganizationMembers(organizationId);

      res.status(200).json({
        success: true,
        data: members,
      });
    } catch (error) {
      next(error);
    }
  },
);

// PATCH member role
router.patch(
  "/:userId/role",
  requireOrganizationMembership,
  requireOrganizationRole("owner", "admin"),
  async (req, res, next) => {
    try {
      const params = memberUserIdParamsSchema.safeParse(req.params);

      if (!params.success) {
        res.status(400).json({
          success: false,
          message: "Invalid member ID.",
        });
        return;
      }

      const body = memberRoleSchema.safeParse(req.body);

      if (!body.success) {
        res.status(400).json({
          success: false,
          message: "Invalid member role.",
          errors: body.error.issues,
        });
        return;
      }

      const organizationId = req.organization!.organizationId;
      const actorUserId = req.auth!.userId;
      const actorRole = req.organization!.role;
      const targetUserId = params.data.userId;
      const newRole = body.data.role;

      if (actorUserId === targetUserId) {
        res.status(403).json({
          success: false,
          message: "You cannot change your own organization role.",
        });
        return;
      }

      const targetMembership = await getOrganizationMember(
        organizationId,
        targetUserId,
      );

      if (!targetMembership) {
        res.status(404).json({
          success: false,
          message: "Organization member not found.",
        });
        return;
      }

      if (targetMembership.role === "owner") {
        res.status(403).json({
          success: false,
          message: "Owner role cannot be changed through this endpoint.",
        });
        return;
      }

      if (
        actorRole === "admin" &&
        (targetMembership.role === "admin" || newRole === "admin")
      ) {
        res.status(403).json({
          success: false,
          message: "Admins cannot assign or modify the admin role.",
        });
        return;
      }

      const updatedMembership = await updateOrganizationMemberRole(
        organizationId,
        targetUserId,
        newRole,
      );

      if (!updatedMembership) {
        res.status(404).json({
          success: false,
          message: "Organization member not found.",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "Member role updated successfully.",
        data: {
          userId: targetUserId,
          role: updatedMembership.role,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

// DELETE organization member
router.delete(
  "/:userId",
  requireOrganizationMembership,
  requireOrganizationRole("owner", "admin"),
  async (req, res, next) => {
    try {
      const params = memberUserIdParamsSchema.safeParse(req.params);

      if (!params.success) {
        res.status(400).json({
          success: false,
          message: "Invalid member ID.",
        });
        return;
      }

      const organizationId = req.organization!.organizationId;
      const actorUserId = req.auth!.userId;
      const actorRole = req.organization!.role;
      const targetUserId = params.data.userId;

      if (actorUserId === targetUserId) {
        res.status(403).json({
          success: false,
          message: "You cannot remove yourself through this endpoint.",
        });
        return;
      }

      const targetMembership = await getOrganizationMember(
        organizationId,
        targetUserId,
      );

      if (!targetMembership) {
        res.status(404).json({
          success: false,
          message: "Organization member not found.",
        });
        return;
      }

      if (targetMembership.role === "owner") {
        res.status(403).json({
          success: false,
          message: "The organization owner cannot be removed.",
        });
        return;
      }

      if (actorRole === "admin" && targetMembership.role === "admin") {
        res.status(403).json({
          success: false,
          message: "Admins cannot remove another admin.",
        });
        return;
      }

      const removedMembership = await removeOrganizationMember(
        organizationId,
        targetUserId,
      );

      if (!removedMembership) {
        res.status(404).json({
          success: false,
          message: "Organization member not found.",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "Organization member removed successfully.",
        data: {
          userId: removedMembership.userId,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
