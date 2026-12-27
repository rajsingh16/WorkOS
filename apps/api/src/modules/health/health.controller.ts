import type { Request, Response, NextFunction } from "express";

import { db } from "../../prisma/db.js";

export function livenessCheck(_req: Request, res: Response) {
  return res.status(200).json({
    success: true,
    data: {
      status: "alive",
    },
  });
}

export async function readinessCheck(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const healthQuery = db.raw
      .sql`SELECT 1 AS "ok"`
      .returnsRow({
        ok: "pg/int4@1",
      })
      .build();

    const result = await db.query(healthQuery);

    if (result[0]?.ok !== 1) {
      throw new Error("Database health check failed");
    }

    return res.status(200).json({
      success: true,
      data: {
        status: "ready",
        database: "connected",
      },
    });
  } catch (error) {
    next(error);
  }
}