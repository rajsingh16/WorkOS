import { db } from "../apps/api/src/prisma/db.js";

const organizationId = "59e39e5c-08ef-4470-8896-c433219a3acc";
const userId = process.env.WORKOS_THIRD_USER_ID;

try {
  if (!userId) {
    throw new Error("WORKOS_THIRD_USER_ID is required.");
  }

  const existing = await db.orm.public.Membership
    .where({ organizationId, userId })
    .first();

  if (existing) {
    console.log("Membership already exists:", existing);
  } else {
    const membership = await db.orm.public.Membership.create({
      organizationId,
      userId,
      role: "member",
    });

    console.log("Third member added:", membership);
  }
} catch (error) {
  console.error("Failed:", error);
  process.exitCode = 1;
} finally {
  await db.close();
}
