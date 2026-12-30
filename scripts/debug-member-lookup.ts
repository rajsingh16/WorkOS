import "dotenv/config";
import { db } from "../apps/api/src/prisma/db.js";

const organizationId = "59e39e5c-08ef-4470-8896-c433219a3acc";
const userId = "4977852a-b58d-4958-9a41-37faa79d45dd";

async function main() {
  try {
    console.log("\nTEST 1: Filter by organizationId");
    console.dir(
      await db.orm.public.Membership
        .where({ organizationId })
        .all(),
      { depth: 5 },
    );

    console.log("\nTEST 2: Filter by userId");
    console.dir(
      await db.orm.public.Membership
        .where({ userId })
        .all(),
      { depth: 5 },
    );

    console.log("\nTEST 3: Filter by both IDs");
    console.dir(
      await db.orm.public.Membership
        .where({ organizationId, userId })
        .all(),
      { depth: 5 },
    );

    console.log("\nTEST 4: Filter by both IDs in reverse order");
    console.dir(
      await db.orm.public.Membership
        .where({ userId, organizationId })
        .all(),
      { depth: 5 },
    );
  } catch (error) {
    console.error("Diagnostic failed:", error);
  } finally {
    await db.close();
  }
}

await main();