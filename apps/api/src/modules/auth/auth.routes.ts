
import { Router } from "express";

import { env } from "../../config/env.js";
import { registerSchema } from "./auth.schemas.js";
import { loginSchema } from "./login.schemas.js";

import {
    EmailAlreadyRegisteredError,
    InvalidCredentialsError,
    registerUser,
    loginUser,
    InvalidRefreshTokenError,
    refreshUserSession,
    logoutUserSession,
} from "./auth.service.js";
import { authenticate } from "../../middleware/auth.middleware.js";
import { db } from "../../prisma/db.js";

const router = Router();

router.post("/register", async (req, res, next) => {
  try {
    const validation = registerSchema.safeParse(req.body);

    if (!validation.success) {
      res.status(400).json({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Please check the submitted information.",
          details: validation.error.flatten().fieldErrors,
        },
      });
      return;
    }

    const result = await registerUser(validation.data);

    const cookieMaxAge =
      env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

    res.cookie("workos_refresh", result.refreshToken, {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/v1/auth",
      maxAge: cookieMaxAge,
    });

    res.status(201).json({
      success: true,
      data: {
        user: result.user,
        organization: result.organization,
        accessToken: result.accessToken,
        tokenType: "Bearer",
        expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      },
    });
  } catch (error) {
    if (error instanceof EmailAlreadyRegisteredError) {
      res.status(409).json({
        success: false,
        error: {
          code: "EMAIL_ALREADY_REGISTERED",
          message: error.message,
        },
      });
      return;
    }

    next(error);
  }
});
router.post("/login", async (req, res, next) => {
  try {
    const validation = loginSchema.safeParse(req.body);

    if (!validation.success) {
      res.status(400).json({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Please check the submitted information.",
          details: validation.error.flatten().fieldErrors,
        },
      });
      return;
    }

    const result = await loginUser(validation.data);

    const cookieMaxAge =
      env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

    res.cookie("workos_refresh", result.refreshToken, {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/v1/auth",
      maxAge: cookieMaxAge,
    });

    res.status(200).json({
      success: true,
      data: {
        user: result.user,
        accessToken: result.accessToken,
        tokenType: "Bearer",
        expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      },
    });
  } catch (error) {
    if (error instanceof InvalidCredentialsError) {
      res.status(401).json({
        success: false,
        error: {
          code: "INVALID_CREDENTIALS",
          message: error.message,
        },
      });
      return;
    }

    next(error);
  }
});

router.post("/logout", async (req, res, next) => {
  try {
    const rawToken = req.cookies?.workos_refresh;

    await logoutUserSession(
      typeof rawToken === "string" ? rawToken : undefined,
    );

    res.clearCookie("workos_refresh", {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/v1/auth",
    });

    res.status(200).json({
      success: true,
      message: "Logged out successfully.",
    });
  } catch (error) {
    next(error);
  }
});

router.get("/me", authenticate, async (req, res, next) => {
    try {
      const userId = req.auth!.userId;
  
      const user = await db.orm.public.User
        .where({ id: userId })
        .first();
  
      if (!user) {
        res.status(401).json({
          success: false,
          error: {
            code: "USER_NOT_FOUND",
            message: "The authenticated user no longer exists.",
          },
        });
        return;
      }
  
      res.status(200).json({
        success: true,
        data: {
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
          },
        },
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/refresh", async (req, res, next) => {
    try {
      const rawToken = req.cookies?.workos_refresh;
  
      if (typeof rawToken !== "string" || !rawToken) {
        res.status(401).json({
          success: false,
          error: {
            code: "INVALID_REFRESH_TOKEN",
            message: "Invalid or expired refresh token.",
          },
        });
        return;
      }
  
      const result = await refreshUserSession(rawToken);
  
      const cookieMaxAge =
        env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;
  
      res.cookie("workos_refresh", result.refreshToken, {
        httpOnly: true,
        secure: env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/api/v1/auth",
        maxAge: cookieMaxAge,
      });
  
      res.status(200).json({
        success: true,
        data: {
          accessToken: result.accessToken,
          tokenType: "Bearer",
          expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
        },
      });
    } catch (error) {
      if (error instanceof InvalidRefreshTokenError) {
        res.clearCookie("workos_refresh", {
          httpOnly: true,
          secure: env.NODE_ENV === "production",
          sameSite: "lax",
          path: "/api/v1/auth",
        });
  
        res.status(401).json({
          success: false,
          error: {
            code: "INVALID_REFRESH_TOKEN",
            message: "Invalid or expired refresh token.",
          },
        });
        return;
      }
  
      next(error);
    }
  });

export default router;
