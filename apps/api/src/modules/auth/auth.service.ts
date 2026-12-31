
import argon2 from "argon2";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { SignJWT } from "jose";

import { db } from "../../prisma/db.js";
import { env } from "../../config/env.js";
import type { RegisterInput } from "./auth.schemas.js";
import type { LoginInput } from "./login.schemas.js";

const jwtSecret = new TextEncoder().encode(env.JWT_ACCESS_SECRET);

export class EmailAlreadyRegisteredError extends Error {
  constructor() {
    super("An account with this email already exists.");
    this.name = "EmailAlreadyRegisteredError";
  }
}

export function createOrganizationSlug(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 45);

  const suffix = randomBytes(4).toString("hex");

  return `${base || "workspace"}-${suffix}`;
}

function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function createAccessToken(userId: string): Promise<string> {
  const expiresAt =
    Math.floor(Date.now() / 1000) + env.ACCESS_TOKEN_TTL_SECONDS;

  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer("workos-api")
    .setAudience("workos-web")
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(jwtSecret);
}

export async function registerUser(input: RegisterInput) {
  // Check for an existing account before performing expensive hashing.
  const existingUser = await db.orm.public.User
    .where({ email: input.email })
    .first();

  if (existingUser) {
    throw new EmailAlreadyRegisteredError();
  }

  const userId = randomUUID();
  const organizationId = randomUUID();

  const passwordHash = await argon2.hash(input.password, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  // Generate the refresh token only on the server.
  const refreshToken = randomBytes(48).toString("base64url");
  const refreshTokenFamilyId = randomUUID();
  const refreshTokenHash = hashRefreshToken(refreshToken);

  const refreshExpiresAt = new Date(
    Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  );

  const accessToken = await createAccessToken(userId);

  const organizationSlug = createOrganizationSlug(
    input.organizationName,
  );

  // All four database writes succeed or fail together.
  const result = await db.transaction(async (tx) => {
    const user = await tx.orm.public.User.create({
      id: userId,
      name: input.name,
      email: input.email,
      passwordHash,
    });

    const organization = await tx.orm.public.Organization.create({
      id: organizationId,
      name: input.organizationName,
      slug: organizationSlug,
      ownerId: userId,
    });

    await tx.orm.public.Membership.create({
      organizationId,
      userId,
      role: "owner",
    });

    await tx.orm.public.RefreshToken.create({
      id: randomUUID(),
      userId,
      familyId: refreshTokenFamilyId,
      tokenHash: refreshTokenHash,
      expiresAt: refreshExpiresAt,
    });

    return {
      user,
      organization,
    };
  });

  return {
    user: {
      id: result.user.id,
      name: result.user.name,
      email: result.user.email,
    },
    organization: {
      id: result.organization.id,
      name: result.organization.name,
      slug: result.organization.slug,
      role: "owner",
    },
    accessToken,
    refreshToken,
  };
}
export class InvalidCredentialsError extends Error {
  constructor() {
    super("Invalid email or password.");
    this.name = "InvalidCredentialsError";
  }
}

export async function loginUser(input: LoginInput) {
  const user = await db.orm.public.User
    .where({ email: input.email })
    .first();

  // Use the same public error for an unknown email and wrong password.
  if (!user) {
    throw new InvalidCredentialsError();
  }

  const passwordIsValid = await argon2.verify(
    user.passwordHash,
    input.password,
  );

  if (!passwordIsValid) {
    throw new InvalidCredentialsError();
  }

  const refreshToken = randomBytes(48).toString("base64url");
  const refreshTokenHash = hashRefreshToken(refreshToken);

  const refreshExpiresAt = new Date(
    Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  );

  const accessToken = await createAccessToken(user.id);

  await db.transaction(async (tx) => {
    await tx.orm.public.RefreshToken.create({
      id: randomUUID(),
      userId: user.id,
      familyId: randomUUID(),
      tokenHash: refreshTokenHash,
      expiresAt: refreshExpiresAt,
    });
  });

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
    },
    accessToken,
    refreshToken,
  };
}

export class InvalidRefreshTokenError extends Error {
  constructor() {
    super("Invalid or expired refresh token.");
    this.name = "InvalidRefreshTokenError";
  }
}

export async function refreshUserSession(rawToken: string) {
  const tokenHash = hashRefreshToken(rawToken);
  const now = new Date();

  const nextRefreshToken = randomBytes(48).toString("base64url");
  const nextRefreshTokenHash = hashRefreshToken(nextRefreshToken);

  const nextRefreshExpiresAt = new Date(
    Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  );

  const outcome = await db.transaction(async (tx) => {
    const storedToken = await tx.orm.public.RefreshToken
      .where({ tokenHash })
      .first();

    if (!storedToken) {
      return { status: "invalid" as const };
    }

    // A previously rotated token was presented again.
    // Revoke every remaining token in this session family.
    if (storedToken.revokedAt !== null) {
      if (storedToken.familyId !== null) {
        await tx.orm.public.RefreshToken
          .where({ familyId: storedToken.familyId })
          .where({ revokedAt: null })
          .updateAll({ revokedAt: now });
      }

      return { status: "reused" as const };
    }

    // Expired tokens cannot be refreshed.
    if (storedToken.expiresAt.getTime() <= now.getTime()) {
      await tx.orm.public.RefreshToken
        .where({ id: storedToken.id, revokedAt: null })
        .updateFirst({ revokedAt: now });

      return { status: "expired" as const };
    }

    // Older sessions may not have a family ID.
    // Assign one during their first successful rotation.
    const familyId = storedToken.familyId ?? randomUUID();

    // Conditional update: only one request can rotate this token.
    const revokedToken = await tx.orm.public.RefreshToken
      .where({ id: storedToken.id, revokedAt: null })
      .updateFirst({
        revokedAt: now,
        familyId,
      });

    // Another request may have rotated this token while we waited.
    if (!revokedToken) {
      await tx.orm.public.RefreshToken
        .where({ familyId })
        .where({ revokedAt: null })
        .updateAll({ revokedAt: now });

      return { status: "reused" as const };
    }

    await tx.orm.public.RefreshToken.create({
      id: randomUUID(),
      userId: storedToken.userId,
      familyId,
      tokenHash: nextRefreshTokenHash,
      expiresAt: nextRefreshExpiresAt,
    });

    const accessToken = await createAccessToken(storedToken.userId);

    return {
      status: "success" as const,
      userId: storedToken.userId,
      accessToken,
    };
  });

  if (outcome.status !== "success") {
    throw new InvalidRefreshTokenError();
  }

  return {
    accessToken: outcome.accessToken,
    refreshToken: nextRefreshToken,
  };
}

export async function logoutUserSession(rawToken?: string) {
  if (!rawToken) {
    return;
  }

  const tokenHash = hashRefreshToken(rawToken);
  const now = new Date();

  await db.transaction(async (tx) => {
    const storedToken = await tx.orm.public.RefreshToken
      .where({ tokenHash })
      .first();

    if (!storedToken || storedToken.revokedAt !== null) {
      return;
    }

    if (storedToken.familyId !== null) {
      // Revoke every active refresh token in this session family.
      await tx.orm.public.RefreshToken
        .where({ familyId: storedToken.familyId })
        .where({ revokedAt: null })
        .updateAll({ revokedAt: now });
    } else {
      // Handle legacy sessions that do not have a family ID.
      await tx.orm.public.RefreshToken
        .where({ id: storedToken.id, revokedAt: null })
        .updateFirst({ revokedAt: now });
    }
  });
}
