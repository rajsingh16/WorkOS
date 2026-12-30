import type { RequestHandler } from "express";
import { db } from "../prisma/db.js";
import { organizationIdParamsSchema } from "../modules/organizations/organization.schemas.js";

type OrganizationRole = "owner" | "admin" | "manager" | "member";

export const requireOrganizationMembership: RequestHandler = async (
  req,
  res,
  next,
) => {
  try {
    const params = organizationIdParamsSchema.safeParse(req.params);

    if (!params.success) {
      res.status(400).json({
        success: false,
        message: "Invalid organization ID.",
      });
      return;
    }

    if (!req.auth?.userId) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    const { organizationId } = params.data;

    const membership = await db.orm.public.Membership
      .where({
        organizationId,
        userId: req.auth.userId,
      })
      .first();

    if (!membership) {
      res.status(404).json({
        success: false,
        message: "Organization not found.",
      });
      return;
    }

    req.organization = {
      organizationId,
      role: membership.role as OrganizationRole,
    };

    next();
  } catch (error) {
    next(error);
  }
};

export function requireOrganizationRole(
  ...allowedRoles: OrganizationRole[]
): RequestHandler {
  return (req, res, next) => {
    if (!req.organization) {
      res.status(404).json({
        success: false,
        message: "Organization not found.",
      });
      return;
    }

    if (!allowedRoles.includes(req.organization.role)) {
      res.status(403).json({
        success: false,
        message: "You do not have permission to perform this action.",
      });
      return;
    }

    next();
  };
}