import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import express from "express";
import { db } from "../apps/api/src/prisma/db.js";
import routes from "../apps/api/src/modules/projects/project.routes.js";
import { queryTasks } from "../apps/api/src/modules/tasks/task.read.js";
import { taskListSchema } from "../apps/api/src/modules/tasks/task.schemas.js";
import { table, type Row } from "./support/table.js";
import type { Models } from "../apps/api/src/modules/boards/workflow.js";

async function fixture(t: TestContext) {
  const userId = randomUUID(),
    workspaceId = randomUUID(),
    organizationId = randomUUID(),
    projectId = randomUUID();
  const scope = { organizationId, projectId };
  const actor = { organizationId, userId, role: "owner" };
  const project = { organizationId, workspaceId, id: projectId, status: "completed" };
  const workspace = { organizationId, id: workspaceId, status: "active" };
  const access = [{ organizationId, userId, workspaceId }];
  const rows: Record<string, Row[]> = {
    Membership: [actor],
    WorkspaceMembership: access,
    Workspace: [workspace],
    Project: [project],
    Task: [],
    Board: [],
    BoardColumn: [],
    ChecklistItem: [],
    Label: [],
    TaskLabel: [],
  };
  const m = Object.fromEntries(
    Object.entries(rows).map(([name, data]) => [name, table(data, rows)]),
  ) as unknown as Models;
  const original = Object.getOwnPropertyDescriptor(db, "orm")!;
  Object.defineProperty(db, "orm", { value: { public: m } });
  t.after(() => {
    Object.defineProperty(db, "orm", original);
  });
  let beforeLock: (() => void) | undefined;
  t.mock.method(db, "transaction", async (run: Function) => {
    beforeLock?.();
    beforeLock = undefined;
    return run({ orm: { public: m } });
  });
  const app = express();
  app.use(express.json());
  app.use(
    "/:organizationId/:workspaceId/projects",
    (req, _res, next) => {
      req.auth = { userId };
      next();
    },
    routes,
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const base = `http://127.0.0.1:${addr.port}/${organizationId}/${workspaceId}/projects/${projectId}`;
  async function call(method: string, path: string, body?: unknown, status = 200) {
    const response = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, status, method + " " + path + " " + JSON.stringify(result));
    assert.equal(result.success, status < 300);
    return result.data;
  }
  const get = (path: string, status = 200) => call("GET", path, undefined, status);
  const post = (path: string, body: unknown = {}, status = 200) => call("POST", path, body, status);
  const patch = (path: string, body: unknown, status = 200) => call("PATCH", path, body, status);
  const create = (title: string, other: Row = {}) => post("/tasks", { title, ...other }, 201);
  return {
    call,
    get,
    post,
    patch,
    create,
    m,
    scope,
    actor,
    userId,
    workspace,
    project,
    rows,
    access,
    queue: (f: () => void) => {
      beforeLock = f;
    },
  };
}

test("labels retain project identity, reserve names and preserve archived links", async (t) => {
  const { get, post, patch, call, create, actor } = await fixture(t);
  const task = await create("Card"),
    url = "/tasks/" + task.id;
  const input = { name: "  Launch  ", color: "#123ABC" };
  const label = await post("/labels", input, 201),
    path = "/labels/" + label.id;
  assert.equal((await get(path)).name, "Launch");
  await post("/labels", { ...input, name: "LAUNCH" }, 409);
  await post("/labels", { ...input, color: "red" }, 400);
  await post("/labels", { ...input, createdById: actor.userId }, 400);
  const attach = { labelId: label.id };
  await post(url + "/labels", attach);
  const version = (await get(url)).updatedAt;
  assert.ok(version > task.updatedAt);
  await post(url + "/labels", attach);
  assert.equal((await get(url)).updatedAt, version);
  assert.equal((await get(url + "/labels")).length, 1);
  assert.equal((await patch(path, { name: "Launch day" })).id, label.id);
  const renamed = await get(url);
  assert.ok(renamed.updatedAt > version);
  assert.equal(renamed.labels[0].name, "Launch day");
  await post(path + "/archive");
  assert.deepEqual(await get("/labels"), []);
  assert.deepEqual((await get(url)).labels, []);
  assert.equal((await get(url + "/labels?includeArchived=true")).length, 1);
  await post(url + "/labels", attach, 409);
  await post("/labels", { ...input, name: "launch DAY" }, 409);
  actor.role = "member";
  await get(path, 404);
  await post(url + "/labels", attach, 403);
  await call("DELETE", url + "/labels/" + label.id, undefined, 403);
  actor.role = "manager";
  await post(path + "/restore");
  assert.equal((await get(url)).labels.length, 1);
  await call("DELETE", url + "/labels/" + label.id);
  assert.equal((await get(url)).labels.length, 0);
  assert.equal((await get(path)).name, "Launch day");
  await post(url + "/archive");
  await post(url + "/labels", attach, 409);
});

test("root-only hierarchy, independent lifecycle, reparent and board progress versions", async (t) => {
  const { get, post, patch, create, actor, userId } = await fixture(t);
  await post("/board/initialize");
  const root = await create("Root"),
    other = await create("Other");
  const parent = "/tasks/" + root.id;
  const sub = await post(
    parent + "/subtasks",
    { title: "Child", assigneeId: userId, priority: "urgent" },
    201,
  );
  const child = "/tasks/" + sub.id;
  assert.equal(sub.parentTaskId, root.id);
  assert.ok(sub.columnId && sub.rank);
  assert.equal((await get(parent + "/subtasks"))[0].id, sub.id);
  await patch(parent + "/parent", { parentTaskId: root.id }, 409);
  await patch(parent + "/parent", { parentTaskId: sub.id }, 409);
  await patch(parent + "/parent", { parentTaskId: other.id }, 409);
  await post(child + "/subtasks", { title: "Nested" }, 409);
  await post(parent + "/archive", {}, 409);
  await patch(parent + "/status", { status: "done" });
  assert.equal((await get(child)).status, "todo");
  await patch(parent + "/status", { status: "todo" });
  actor.role = "member";
  await patch(child + "/parent", { parentTaskId: null }, 403);
  await post(parent + "/subtasks", { title: "Blocked" }, 403);
  const before = await get(parent);
  await patch(child + "/status", { status: "done" });
  const after = await get(parent);
  assert.ok(after.updatedAt > before.updatedAt);
  assert.equal(after.status, "todo");
  assert.deepEqual(after.subtaskSummary, { total: 1, completed: 1, percentage: 100 });
  const board = await get("/board");
  const cards = board.columns.flatMap((c: { tasks: Row[] }) => c.tasks);
  assert.equal(cards.length, 3);
  assert.equal(cards.find((card: Row) => card.id === root.id).subtaskSummary.completed, 1);
  const moved = await patch(child + "/move", { columnId: root.columnId, position: "end" });
  assert.equal(moved.completedAt, null);
  assert.equal((await get(parent)).subtaskSummary.completed, 0);
  actor.role = "admin";
  await patch(
    parent + "/move",
    { columnId: root.columnId, position: "end", expectedUpdatedAt: before.updatedAt },
    409,
  );
  await patch(child + "/parent", { parentTaskId: other.id });
  assert.equal((await get(parent)).subtaskSummary.total, 0);
  await patch(child + "/parent", { parentTaskId: null });
  const attached = await patch(child + "/parent", { parentTaskId: root.id });
  assert.equal(attached.rank, moved.rank);
  await post(child + "/archive");
  assert.equal((await get(parent)).subtaskSummary.total, 0);
  await post(parent + "/archive");
  await post(parent + "/subtasks", { title: "Blocked" }, 409);
  await post(child + "/restore", {}, 409);
  await post(parent + "/restore");
  await post(child + "/restore");
  assert.equal((await get(parent)).subtaskSummary.total, 1);
});

test("foreign organization, project and task IDs never grant access", async (t) => {
  const { post, get, patch, create, rows, scope } = await fixture(t);
  const card = await create("Card"),
    path = "/tasks/" + card.id;
  for (const foreign of [
    { ...scope, projectId: randomUUID() },
    { ...scope, organizationId: randomUUID() },
  ]) {
    const id = randomUUID();
    rows.Task.push({ ...foreign, id, archivedAt: null });
    rows.Label.push({ ...foreign, id, archivedAt: null });
    rows.ChecklistItem.push({ ...foreign, id, taskId: card.id, archivedAt: null });
    await get("/labels/" + id, 404);
    await post(path + "/labels", { labelId: id }, 404);
    await patch(path + "/parent", { parentTaskId: id }, 404);
    await post("/tasks/" + id + "/subtasks", { title: "Wrong scope" }, 404);
    await patch(path + "/checklist-items/" + id + "/completion", { completed: true }, 404);
  }
  const item = await post(path + "/checklist-items", { title: "Check" }, 201);
  const second = await create("Other");
  await patch("/tasks/" + second.id + "/checklist-items/" + item.id, { title: "Wrong task" }, 404);
  assert.equal((await get(path + "/checklist-items"))[0].title, "Check");
});

test("checklist order, completion history, archive recovery and progress rounding", async (t) => {
  const { create, post, patch, get, userId } = await fixture(t);
  const task = await create("Checklist");
  const card = "/tasks/" + task.id,
    base = card + "/checklist-items";
  const a = await post(base, { title: "A" }, 201),
    b = await post(base, { title: "B" }, 201),
    c = await post(base, { title: "C" }, 201);
  const path = base + "/" + a.id;
  await patch(path, { title: "Reviewed" });
  await patch(path, { rank: "8" }, 400);
  await patch(path + "/move", { position: { previousId: b.id, nextId: c.id } });
  assert.deepEqual(
    (await get(base)).map((i: Row) => i.title),
    ["B", "Reviewed", "C"],
  );
  await patch(path + "/move", { position: { previousId: c.id, nextId: b.id } }, 409);
  const done = await patch(path + "/completion", { completed: true });
  assert.equal(done.completedById, userId);
  assert.ok(done.completedAt);
  const version = (await get(card)).updatedAt;
  assert.deepEqual(await patch(path + "/completion", { completed: true }), done);
  assert.equal((await get(card)).updatedAt, version);
  await patch(base + "/" + b.id + "/completion", { completed: true });
  assert.deepEqual((await get(card)).checklistSummary, { total: 3, completed: 2, percentage: 67 });
  assert.equal((await get(card)).status, "todo");
  await post(path + "/archive");
  await patch(path, { title: "blocked" }, 409);
  assert.equal((await get(card)).checklistSummary.percentage, 50);
  const restored = await post(path + "/restore");
  assert.equal(restored.completedAt, done.completedAt);
  const reopened = await patch(path + "/completion", { completed: false });
  assert.equal(reopened.completedAt, null);
  assert.equal(reopened.completedById, null);
});

test("member writes require current assignment and workspace access under lock", async (t) => {
  const { post, patch, create, actor, userId, queue, rows, access, project, workspace } = await fixture(t);
  const card = await create("Assigned", { assigneeId: userId }),
    path = "/tasks/" + card.id;
  const base = path + "/checklist-items",
    item = await post(base, { title: "Complete" }, 201),
    url = base + "/" + item.id;
  actor.role = "member";
  await post(base, { title: "Other" }, 403);
  await patch(url, { title: "Changed" }, 403);
  await post(url + "/archive", {}, 403);
  await patch(url + "/completion", { completed: true, completedById: userId }, 400);
  await patch(url + "/completion", { completed: true });
  for (const assigneeId of [randomUUID(), null]) {
    queue(() => {
      rows.Task[0].assigneeId = assigneeId;
    });
    await patch(url + "/completion", { completed: false }, 403);
  }
  rows.Task[0].assigneeId = userId;
  queue(() => {
    access.pop();
  });
  await patch(url + "/completion", { completed: false }, 404);
  assert.equal(rows.ChecklistItem[0].completed, true);
  actor.role = "owner";
  for (const parent of [project, workspace]) {
    parent.status = "archived";
    await patch(url + "/completion", { completed: false }, 409);
    await post("/labels", { name: "Blocked", color: "#123456" }, 409);
    parent.status = "active";
  }
  await post(path + "/archive");
  await patch(url + "/completion", { completed: false }, 409);
});

test("UTC deadlines, combined filters, label ANY matching and pre-pagination totals", async (t) => {
  const { m, scope, post, create, get } = await fixture(t);
  const now = new Date("2027-01-01T00:00:00Z");
  const make = (title: string, days: number, status = "todo") =>
    create(title, { dueAt: new Date(+now + days * 86400000).toISOString(), status });
  const past = await make("Past", -1);
  await make("Done", -2, "done");
  const today = await make("Today", 0);
  await make("End boundary", 7);
  const archived = await make("Archived", -3);
  await post("/tasks/" + archived.id + "/archive");
  const query = (input: Row) => queryTasks(m, scope, taskListSchema.parse(input), true, now);
  assert.deepEqual(
    (await query({ deadline: "overdue", includeArchived: "true" })).items.map((r) => r.id),
    [past.id],
  );
  assert.deepEqual(
    (await query({ deadline: "upcoming" })).items.map((r) => r.id),
    [today.id],
  );
  assert.equal((await query({ dueFrom: now.toISOString(), dueTo: now.toISOString() })).total, 1);
  await get("/tasks?dueFrom=2027-02-01T00:00:00Z&dueTo=2027-01-01T00:00:00Z", 400);
  const sub = await post("/tasks/" + past.id + "/subtasks", { title: "Child" }, 201);
  assert.equal((await get("/tasks?deadline=none&parentTaskId=" + past.id)).items[0].id, sub.id);
  const ids = [];
  for (const task of [past, today]) {
    const label = await post("/labels", { name: task.title, color: "#123456" }, 201);
    ids.push(label.id);
    await post("/tasks/" + task.id + "/labels", { labelId: label.id });
  }
  const list =
    "/tasks?labelIds=" + ids.join(",") + "&limit=1&assigneeId=unassigned&priority=medium&status=todo";
  const first = await get(list);
  assert.equal(first.total, 2);
  assert.equal(first.items.length, 1);
  assert.notEqual(first.items[0].id, (await get(list + "&page=2")).items[0].id);
  assert.equal((await get(list + "&hasSubtasks=true&search=PAST")).items[0].id, past.id);
  assert.equal((await get(list + "&hasSubtasks=false")).items[0].id, today.id);
  await post("/labels/" + ids[0] + "/archive");
  assert.equal((await get(list)).total, 1);
});
