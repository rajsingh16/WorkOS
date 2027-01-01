import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";

// Explicit opt-in only after checking the Day 7C.1 contract on workos_test.
// This suite never executes migrations.
test(
  "PostgreSQL: productivity joins, FK enforcement and concurrent hierarchy writes",
  {
    skip: process.env.WORKOS_PRODUCTIVITY_TEST !== "1" ? "Pending manual test migration" : false,
  },
  async (t) => {
    process.env.NODE_ENV = "test";
    const { env } = await import("../apps/api/src/config/env.js");
    assert.equal(env.NODE_ENV, "test");
    assert.equal(new URL(env.DATABASE_URL).pathname, "/workos_test");
    const { db } = await import("../apps/api/src/prisma/db.js");
    const { default: app } = await import("../apps/api/src/app.js");
    const email = "productivity-" + randomUUID() + "@example.test";
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(async () => {
      server.close();
      try {
        const user = await db.orm.public.User.where({ email }).first();
        if (user) {
          const org = await db.orm.public.Organization.where({
            ownerId: user.id,
            name: "Productivity test fixture",
          }).first();
          if (org) await db.orm.public.Organization.where({ id: org.id, ownerId: user.id }).deleteFirst();
          await db.orm.public.User.where({ email, id: user.id }).deleteFirst();
        }
      } finally {
        await db.close();
      }
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = "http://127.0.0.1:" + address.port + "/api/v1";
    let token = "";
    async function request(path: string, method = "GET", body?: unknown) {
      return fetch(base + path, {
        method,
        body: JSON.stringify(body),
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: "Bearer " + token } : {}),
        },
      });
    }
    async function data(path: string, method = "GET", body?: unknown) {
      const response = await request(path, method, body);
      assert.ok(response.ok, method + " " + path + " returned " + response.status);
      return (await response.json()).data;
    }
    const post = (path: string, body: unknown = {}) => data(path, "POST", body);
    const session = await post("/auth/register", {
      name: "Productivity Fixture",
      email,
      password: randomUUID(),
      organizationName: "Productivity test fixture",
    });
    token = session.accessToken;
    const organizationId = session.organization.id;
    const spaces = "/organizations/" + organizationId + "/workspaces";
    const workspace = await post(spaces, { name: "Isolated workspace" });
    const projects = spaces + "/" + workspace.id + "/projects";
    const first = await post(projects, { name: "First project" });
    const other = await post(projects, { name: "Second project" });
    const root = projects + "/" + first.id;
    await post(root + "/board/initialize");
    const parent = await post(root + "/tasks", { title: "Root" });
    const path = root + "/tasks/" + parent.id;
    const label = await post(root + "/labels", { name: "QA", color: "#0055aa" });
    await post(path + "/labels", { labelId: label.id });
    await data(root + "/labels/" + label.id, "PATCH", { name: "Review" });
    const item = await post(path + "/checklist-items", { title: "Proofread" });
    await data(path + "/checklist-items/" + item.id + "/completion", "PATCH", { completed: true });
    await post(path + "/subtasks", { title: "Child", status: "done" });
    const list = await data(root + "/tasks?labelIds=" + label.id + "&hasSubtasks=true&search=Root");
    assert.equal(list.total, 1);
    assert.equal(list.items[0].labels[0].name, "Review");
    assert.equal(list.items[0].checklistSummary.percentage, 100);
    assert.equal(list.items[0].subtaskSummary.completed, 1);
    assert.equal(
      (await data(root + "/board")).columns.flatMap((c: { tasks: unknown[] }) => c.tasks).length,
      2,
    );
    const foreign = await post(projects + "/" + other.id + "/labels", { name: "Foreign", color: "#ffffff" });
    const key = { organizationId, projectId: first.id, taskId: parent.id, labelId: foreign.id };
    await assert.rejects(
      async () => await db.orm.public.TaskLabel.create(key),
      (err: unknown) => {
        let cause = err;
        while (cause && typeof cause === "object") {
          if ("code" in cause && cause.code === "23503") return true;
          if (cause instanceof Error && /foreign key|23503/i.test(cause.message)) return true;
          cause = "cause" in cause ? cause.cause : null;
        }
        return false;
      },
    );
    assert.ok(!(await db.orm.public.TaskLabel.where(key).first()));
    const contested = root + "/tasks/" + (await post(root + "/tasks", { title: "Race" })).id;
    const results = await Promise.all([
      request(contested + "/archive", "POST", {}),
      request(contested + "/subtasks", "POST", { title: "Racing child" }),
    ]);
    const codes = results.map((r) => r.status);
    assert.ok(
      (codes[0] === 200 && codes[1] === 409) || (codes[0] === 409 && codes[1] === 201),
      JSON.stringify(codes),
    );
    const final = await data(contested);
    assert.equal(final.subtaskSummary.total, final.archivedAt ? 0 : 1);
  },
);
