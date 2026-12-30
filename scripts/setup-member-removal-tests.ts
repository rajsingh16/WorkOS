import argon2 from "argon2";
import { db } from "../apps/api/src/prisma/db.js";

const organizationId = "59e39e5c-08ef-4470-8896-c433219a3acc";
const suffix = Date.now();

const testUsers = [
  { name: "Removal Test Member", role: "member" },
  { name: "Removal Test Manager", role: "manager" },
  { name: "Removal Test Admin", role: "admin" },
] as const;

try {
  const passwordHash = await argon2.hash(
    `Temporary-Test-Password-${suffix}!`,
    { type: argon2.argon2id },
  );

  const createdUsers = [];

  for (const testUser of testUsers) {
    const user = await db.orm.public.User.create({
      name: testUser.name,
      email: `removal-test-${testUser.role}-${suffix}@example.com`,
      passwordHash,
    });

    await db.orm.public.Membership.create({
      organizationId,
      userId: user.id,
      role: testUser.role,
    });

    createdUsers.push({
      name: user.name,
      userId: user.id,
      role: testUser.role,
    });
  }

  console.log("Temporary test members created:");
  console.log(JSON.stringify(createdUsers, null, 2));
} catch (error) {
  console.error("Test member setup failed:", error);
  process.exitCode = 1;
} finally {
  await db.close();
}