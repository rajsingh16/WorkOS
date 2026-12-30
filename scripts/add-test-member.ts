import { db } from "../apps/api/src/prisma/db.js";

const organizationId = "59e39e5c-08ef-4470-8896-c433219a3acc";
const userId = "cad4466e-938c-48da-a824-17faa79d45dd";

try {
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

    console.log("Membership created successfully:", membership);
  }
} catch (error) {
  console.error("Membership creation failed:", error);
  process.exitCode = 1;
} finally {
  await db.close();
}
