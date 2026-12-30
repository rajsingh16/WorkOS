import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware.js";
import {
  requireOrganizationMembership,
  requireOrganizationRole,
} from "../../middleware/organization.middleware.js";
import {
  updateOrganizationSchema,
} from "./organization.schemas.js";
import {
  getOrganizationById,
  listUserOrganizations,
  updateOrganizationName,
} from "./organization.service.js";

import memberRoutes from "../members/member.routes.js";

const router = Router();

// All organization endpoints require authentication.
router.use(authenticate);
router.use(
    "/:organizationId/members",
    memberRoutes,
  );
  
// GET /api/v1/organizations
// List organizations belonging to the authenticated user.
router.get("/", async (req, res, next) => {
  try {
    const userId = req.auth!.userId;

    const organizations = await listUserOrganizations(userId);

    res.status(200).json({
      success: true,
      data: organizations,
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/v1/organizations/:organizationId
// Get organization details after verifying membership.
router.get(
  "/:organizationId",
  requireOrganizationMembership,
  async (req, res, next) => {
    try {
      const organizationId = req.organization!.organizationId;

      const organization = await getOrganizationById(organizationId);

      if (!organization) {
        res.status(404).json({
          success: false,
          message: "Organization not found.",
        });
        return;
      }

      res.status(200).json({
        success: true,
        data: {
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          ownerId: organization.ownerId,
          createdAt: organization.createdAt,
          role: req.organization!.role,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

// PATCH /api/v1/organizations/:organizationId
// Only OWNER and ADMIN can update the organization name.
router.patch(
  "/:organizationId",
  requireOrganizationMembership,
  requireOrganizationRole("owner", "admin"),
  async (req, res, next) => {
    try {
      const parsed = updateOrganizationSchema.safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({
          success: false,
          message: "Invalid organization data.",
          errors: parsed.error.issues,
        });
        return;
      }

      const organization = await updateOrganizationName(
        req.organization!.organizationId,
        parsed.data.name,
      );

      if (!organization) {
        res.status(404).json({
          success: false,
          message: "Organization not found.",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "Organization updated successfully.",
        data: organization,
      });
    } catch (error) {
      next(error);
    }
  },
);

export default router;