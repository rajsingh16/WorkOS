import test, { type TestContext } from "node:test";
import express from "express";
import { once } from "node:events";
import { db } from "../apps/api/src/prisma/db.js";
import projectRoutes from "../apps/api/src/modules/projects/project.routes.js";
import * as tasks from "../apps/api/src/modules/tasks/task.service.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { compareRank, insertRank, legacyRank, checkMoveAccess } from "../apps/api/src/modules/boards/ordering.js";
import { moveTask, editColumn } from "../apps/api/src/modules/boards/board.schemas.js";
import { initialize, addColumn, boardView, changeColumn, moveCard } from "../apps/api/src/modules/boards/board.service.js";
import { destination, transition, type Models } from "../apps/api/src/modules/boards/workflow.js";

test("fractional keys extend precision without rewriting legacy or adjacent ranks", () => {
  const createdAt = new Date();
  const a = { id: "a", rank: legacyRank({ id: "a", createdAt }) };
  let b = { id: "b", rank: legacyRank({ id: "b", createdAt }) };
  for (let i = 0; i < 500; i++) {
    const rank = insertRank([a,b], { previousId: "a", nextId: "b" });
    assert.ok(a.rank < rank && rank < b.rank);
    b = { ...b, rank };
  }
  assert.ok(insertRank([a,b], "start") < a.rank);
  assert.ok(insertRank([a,b], "end") > b.rank);
  assert.ok(compareRank(a, { ...b, rank: a.rank }) < 0);
  assert.throws(() => insertRank([a,b], { previousId: "b", nextId: "a" }), { code: 409 });
});

test("move permissions and strict payloads", () => {
  for (const assignee of [null, "other"])
    assert.throws(() => checkMoveAccess(false, "me", assignee, false), { code: 403 });
  assert.throws(() => checkMoveAccess(false, "me", "me", true), { code: 403 });
  checkMoveAccess(true, "me", null, true);
  const move = { columnId: randomUUID(), position: "end" };
  assert.ok(moveTask.safeParse(move).success);
  for (const key of ["organizationId", "status", "priority", "assigneeId", "rank"])
    assert.equal(moveTask.safeParse({ ...move, [key]: "done" }).success, false);
  assert.equal(editColumn.safeParse({ status: "done" }).success, false);
  assert.equal(editColumn.safeParse({ wipLimit: 0 }).success, false);
});

test("completion time follows semantic transitions", () => {
  const now = new Date();
  const done = transition({ status: "in_review", completedAt: null }, "done", now);
  assert.equal(done.completedAt, now);
  assert.equal(transition(done, "done", new Date()).completedAt, now);
  assert.equal(transition(done, "todo", new Date()).completedAt, null);
});

// Minimal equality-filter double for service checks. No database connection or migration.
type Row = Record<string, unknown>;
function table(rows: Row[] = []) {
  return {
    create(data: Row) {
      const row = { id: randomUUID(), archivedAt: null, wipLimit: null, createdAt: new Date(), updatedAt: new Date(), ...data };
      rows.push(row);
      return row;
    },
    where(filter: Row) {
      const matches = rows.filter(r => Object.entries(filter).every(([key, value]) => r[key] === value));
      return {
        all: () => matches, first: () => matches[0], forNoKeyUpdate() { return this; }, forShare() { return this; },
        updateFirst: (patch: Row) => matches[0] && Object.assign(matches[0], patch),
      };
    },
  };
}

test("initialize twice, map all legacy cards, move, warn, archive and fall back on restore", async () => {
  const scope = { organizationId: randomUUID(), projectId: randomUUID() };
  const rows = Array.from({ length: 30 }, () => ({
    ...scope, id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), assigneeId: "me",
    archivedAt: null, completedAt: null, status: "todo", columnId: null, rank: null,
  }));
  const m = { Board: table(), BoardColumn: table(), Task: table(rows) } as unknown as Models;
  assert.equal((await boardView(m, scope, false)).tasks?.length, 30);
  const board = await initialize(m, scope);
  assert.equal((await initialize(m, scope)).id, board.id);
  const view = await boardView(m, scope, true);
  assert.equal(view.columns.length, 4);
  const todo = view.columns[0]!;
  assert.equal(todo.taskCount, 30);
  const custom = await addColumn(m, scope, { name: "Ready", status: "todo", wipLimit: 1 });
  const move = { columnId: custom.id, position: "end" as const, expectedColumnId: todo.id };
  await assert.rejects(moveCard(m, scope, rows[0]!.id, "me", false, { ...move, columnId: todo.id }), { code: 403 });
  for (const row of rows.slice(0, 2)) await moveCard(m, scope, row.id, "me", false, move);
  await assert.rejects(moveCard(m, scope, rows[0]!.id, "me", true, move), { code: 409 });
  const ready = (await boardView(m, scope, true)).columns.at(-1)!;
  assert.equal(ready.wipExceeded, true);
  assert.deepEqual(ready.tasks.map(t => t.id), rows.slice(0, 2).map(t => t.id));
  await assert.rejects(changeColumn(m, scope, custom.id, "archive"), { code: 409 });
  await assert.rejects(changeColumn(m, scope, todo.id, "archive"), { code: 409 });
  for (const row of rows.slice(0, 2)) Object.assign(row, { archivedAt: new Date() });
  await changeColumn(m, scope, custom.id, "archive");
  assert.equal((await destination(m, scope, "todo", ready.tasks[0])).columnId, todo.id);
  await changeColumn(m, scope, custom.id, "restore");
  assert.equal((await boardView(m, scope, true)).columns.at(-1)?.taskCount, 0);
});

async function fixture(t: TestContext, provision = true) {
  const organizationId = randomUUID(), projectId = randomUUID(), workspaceId = randomUUID();
  const creator = randomUUID(), userId = randomUUID();
  const scope = { organizationId, projectId };
  const project = { organizationId, workspaceId, id: projectId, status: "active" };
  const workspace = { organizationId, id: workspaceId, status: "active" };
  const memberships = [{ organizationId, userId, role: "member" }];
  const access = [{ organizationId, workspaceId, userId }];
  const m = {
    Project: table([project]), Workspace: table([workspace]), Membership: table(memberships),
    WorkspaceMembership: table(access), Task: table(), Board: table(), BoardColumn: table(),
  } as unknown as Models;
  const original = Object.getOwnPropertyDescriptor(db, "orm")!;
  Object.defineProperty(db, "orm", { value: { public: m } });
  t.after(() => { Object.defineProperty(db, "orm", original); });
  t.mock.method(db, "transaction", async (run: Function) => run({ orm: { public: m } }));
  if (provision) await initialize(m, scope);
  const create = (status: "todo" | "done" = "todo") =>
    tasks.createTask(organizationId, projectId, creator, { title: "Card", assigneeId: userId, status });
  const key = (id: string) => [organizationId, projectId, id] as const;
  return { m, scope, project, workspace, memberships, access, userId, creator, create, key };
}

test("rank reuse on archive and creation allows restoration and a midpoint insertion", async t => {
  const { m, scope, create, key, creator, userId } = await fixture(t);
  const original = await create("done");
  const { id, rank, completedAt, columnId } = original;
  await tasks.archiveTask(...key(id));
  const replacement = await create("done");
  assert.equal(replacement.rank, rank);
  const restored = (await tasks.restoreTask(...key(id)))!;
  assert.equal(restored.columnId, columnId);
  assert.equal(restored.id, id);
  assert.equal(restored.createdById, creator);
  assert.equal(restored.assigneeId, userId);
  assert.deepEqual(restored.completedAt, completedAt);
  assert.equal(replacement.rank, rank);
  assert.ok(restored.rank! > rank!);
  const third = await create();
  const moved = await moveCard(m, scope, third.id, creator, true, {
    columnId: columnId!, position: { previousId: replacement.id, nextId: id },
  });
  assert.ok(rank! < moved.rank! && moved.rank! < restored.rank!);
});

test("custom column keeps a free rank, replaces an unusable rank and falls back after column archive", async t => {
  const { m, scope, create, key, creator } = await fixture(t);
  const task = await create();
  const defaultId = task.columnId;
  const custom = await addColumn(m, scope, { name: "Ready", status: "todo" });
  const { rank } = await moveCard(m, scope, task.id, creator, true, { columnId: custom.id, position: "start" });
  await tasks.archiveTask(...key(task.id));
  await create(); // Same rank in a different column must not displace this card.
  const restored = (await tasks.restoreTask(...key(task.id)))!;
  assert.equal(restored.columnId, custom.id);
  assert.equal(restored.rank, rank);
  for (const invalid of [null, "80", "invalid"]) {
    await tasks.archiveTask(...key(task.id));
    Object.assign(task, { rank: invalid });
    assert.equal((await tasks.restoreTask(...key(task.id)))!.rank, rank);
  }
  await tasks.archiveTask(...key(task.id));
  await changeColumn(m, scope, custom.id, "archive");
  const fallback = (await tasks.restoreTask(...key(task.id)))!;
  assert.equal(fallback.columnId, defaultId);
  assert.ok(fallback.rank! > rank!);
});

test("legacy nullable placements and collisions with effective legacy ranks", async t => {
  const { m, scope, create, key } = await fixture(t, false);
  const first = await create();
  await tasks.archiveTask(...key(first.id));
  const before = (await tasks.restoreTask(...key(first.id)))!;
  assert.equal(before.rank, null);
  assert.equal(before.columnId, null);
  const second = await create();
  await initialize(m, scope);
  await tasks.archiveTask(...key(second.id));
  const column = (await boardView(m, scope, true)).columns[0]!;
  Object.assign(second, { columnId: column.id, rank: legacyRank(first) });
  const restored = (await tasks.restoreTask(...key(second.id)))!;
  assert.ok(restored.rank! > legacyRank(first));
  assert.equal(first.rank, null);
  await tasks.archiveTask(...key(first.id));
  assert.equal((await tasks.restoreTask(...key(first.id)))!.columnId, column.id);
});

test("monotonic timestamps across edits, status, archive, restoration and movement", async t => {
  const { m, scope, create, key, creator, userId } = await fixture(t);
  const task = await create();
  const ids = key(task.id);
  let last = new Date(Date.now() + 60000);
  Object.assign(task, { updatedAt: last });
  for (const edit of [
    () => tasks.updateTask(...ids, { title: "Edited" }),
    () => tasks.changeTaskPriority(...ids, "urgent"),
    () => tasks.changeTaskAssignee(...ids, null),
    () => tasks.changeTaskAssignee(...ids, userId),
    () => tasks.changeTaskStatus(...ids, "done", userId),
    () => tasks.archiveTask(...ids),
    () => tasks.restoreTask(...ids),
    () => moveCard(m, scope, task.id, creator, true, { columnId: task.columnId!, position: "end" }),
  ]) {
    const result = (await edit())!;
    assert.ok(result.updatedAt > last);
    last = result.updatedAt;
  }
});

test("merged date checks, tenant isolation and lifecycle gates for all three edits", async t => {
  const { create, key, project, workspace, userId } = await fixture(t);
  const task = await create();
  const ids = key(task.id);
  const early = new Date(1000), late = new Date(2000);
  project.status = "completed";
  await tasks.updateTask(...ids, { startAt: early, dueAt: late });
  await assert.rejects(tasks.updateTask(...ids, { dueAt: new Date(0) }), { code: 400 });
  await assert.rejects(tasks.updateTask(...ids, { startAt: new Date(3000) }), { code: 400 });
  assert.equal(task.dueAt, late);
  await tasks.updateTask(...ids, { startAt: null, dueAt: early });
  await assert.rejects(tasks.changeTaskPriority(randomUUID(), ids[1], ids[2], "low"), { code: 404 });
  const edits = [
    () => tasks.updateTask(...ids, { title: "blocked" }),
    () => tasks.changeTaskPriority(...ids, "low"),
    () => tasks.changeTaskAssignee(...ids, userId),
  ];
  for (const parent of [project, workspace]) {
    parent.status = "archived";
    for (const edit of edits) await assert.rejects(edit(), { code: 409 });
    parent.status = "active";
  }
  await tasks.archiveTask(...ids);
  for (const edit of edits) assert.equal(await edit(), null);
});

test("assignee eligibility and conditional member status guard", async t => {
  const { create, key, userId, access, memberships } = await fixture(t);
  const task = await create();
  const ids = key(task.id);
  await tasks.changeTaskAssignee(...ids, null);
  assert.equal(await tasks.changeTaskStatus(...ids, "done", userId), null);
  assert.equal(task.status, "todo");
  access.pop();
  await assert.rejects(tasks.changeTaskAssignee(...ids, userId), { code: 400 });
  memberships[0]!.role = "admin";
  assert.equal((await tasks.changeTaskAssignee(...ids, userId))!.assigneeId, userId);
  memberships.pop();
  await assert.rejects(tasks.changeTaskAssignee(...ids, userId), { code: 400 });
});

test("Express with in-memory ORM: Day 6 completion, stale movement and membership enforcement", async t => {
  const { scope, workspace, create, userId, access, memberships } = await fixture(t);
  const card = await create();
  const { columnId, updatedAt } = card;
  const app = express();
  app.use(express.json());
  app.use("/:organizationId/:workspaceId/projects", (req, _res, next) => {
    req.auth = { userId }; // Only the JWT step is stubbed in the request chain.
    next();
  }, projectRoutes);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => { server.close(); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const root = `http://127.0.0.1:${address.port}/${scope.organizationId}/${workspace.id}/projects/${scope.projectId}`;
  const patch = (path: string, body: object) => fetch(`${root}/tasks/${card.id}/${path}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const done = await patch("status", { status: "done" });
  assert.equal(done.status, 200);
  const { data } = await done.json();
  assert.notEqual(data.columnId, columnId);
  assert.ok(data.completedAt);
  const repeated = await patch("status", { status: "done" });
  assert.deepEqual((await repeated.json()).data, data);
  const move = { columnId, position: "end" };
  assert.equal((await patch("move", { ...move, expectedUpdatedAt: updatedAt })).status, 409);
  assert.equal((await patch("move", { ...move, columnId: data.columnId, expectedColumnId: columnId })).status, 409);
  assert.equal((await patch("move", { ...move, expectedColumnId: data.columnId, expectedUpdatedAt: data.updatedAt })).status, 200);
  assert.equal(card.completedAt, null);
  assert.equal((await patch("priority", { priority: "urgent" })).status, 403);
  access.pop();
  assert.equal((await patch("status", { status: "done" })).status, 404);
  memberships.pop();
  assert.equal((await patch("move", move)).status, 404);
});
