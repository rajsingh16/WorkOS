import express from "express";
import helmet from "helmet";
import cors from "cors";
import { pinoHttp } from "pino-http";
import authRoutes from "./modules/auth/auth.routes.js";

import { env } from "./config/env.js";
import healthRoutes from "./modules/health/health.routes.js";
import cookieParser from "cookie-parser";
import organizationRoutes from "./modules/organizations/organization.routes.js";
import { publicInvitationRouter } from "./modules/invitations/invitation.routes.js";

const app = express();

// Security headers
app.use(helmet());

// Restrict browser access to the configured frontend
app.use(
  cors({
    origin: env.CORS_ORIGIN,
    credentials: true,
  }),
);

// Request body parsing
app.use(
  express.json({
    limit: "1mb",
  }),
);

// Request logging
app.use(
  pinoHttp({
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "res.headers['set-cookie']",
      ],
      censor: "[REDACTED]",
    },
  }),
);

// Cookie parsing
app.use(cookieParser());

// API routes
app.use("/api/v1/health", healthRoutes);
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/organizations", organizationRoutes);
app.use("/api/v1/invitations", publicInvitationRouter);

// Unknown route handling
app.use((_req, res) => {
  res.status(404).json({
    success: false,
    error: {
      code: "ROUTE_NOT_FOUND",
      message: "The requested endpoint does not exist",
    },
  });
});

// Central error handler
app.use(
  (
    error: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    console.error("API error:", error);

    res.status(500).json({
      success: false,
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred",
      },
    });
  },
);

export default app;
