import argon2 from "argon2";
import { db } from "../apps/api/src/prisma/db.js";

const userId = "679c5a53-d8a9-451d-8c27-6b7a51565d12";
const expectedEmail = "workos-test-001@example.com";
const password = process.env.WORKOS_RESET_PASSWORD;

try {
  if (!password || password.length < 12) {
    throw new Error("Password must contain at least 12 characters.");
  }

  const user = await db.orm.public.User
    .where({ id: userId })
    .first();

  if (!user || user.email !== expectedEmail) {
    throw new Error("Account verification failed. No changes made.");
  }

  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
  });

  await db.orm.public.User
    .where({ id: userId })
    .updateAll({ passwordHash });

  console.log("Password reset successfully.");
  console.log("Verified account:", user.email);
} catch (error) {
  console.error("Password reset failed:", error);
  process.exitCode = 1;
} finally {
  await db.close();
}
