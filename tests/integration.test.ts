import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import app from "../apps/api/src/app.js";
import { db } from "../apps/api/src/prisma/db.js";

const enabled = Boolean(process.env.TEST_DATABASE_URL);
const password = "IntegrationPassword123!";
const createdEmails: string[] = [];
let baseUrl = "";
let server: ReturnType<typeof app.listen>;

async function request(path: string, init: RequestInit = {}) {
  return fetch(`${baseUrl}${path}`, { ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) } });
}
function extractRefreshCookie(response: Response): string {
  const cookie = response.headers
    .getSetCookie()
    .find((value) => value.startsWith("workos_refresh="));

  assert.ok(cookie, "Refresh-token cookie is missing");

  const cookiePair = cookie.split(";")[0];

  assert.ok(cookiePair, "Refresh-token cookie is invalid");

  return cookiePair;
}

async function register(name: string) {
  const email = `integration-${randomUUID()}@example.test`;

  createdEmails.push(email);

  const response = await request("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify({
      name,
      email,
      password,
      organizationName: `${name}'s Organization`,
    }),
  });

  assert.equal(response.status, 201);

  const refreshCookie = extractRefreshCookie(response);
  const body = await response.json();

  return {
    ...body.data,
    refreshCookie,
  };
}

before(async () => {
  if (!enabled) return;
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (!enabled) return;
  for (const email of createdEmails) {
    const user = await db.orm.public.User.where({ email }).first();
    if (user) {
      const organizations = await db.orm.public.Organization.where({ ownerId: user.id }).all();
      for (const organization of organizations) await db.orm.public.Organization.where({ id: organization.id }).deleteFirst();
      const memberships = await db.orm.public.Membership.where({ userId: user.id }).all();
      for (const membership of memberships) await db.orm.public.Membership.where({ organizationId: membership.organizationId, userId: user.id }).deleteFirst();
      await db.orm.public.User.where({ id: user.id }).deleteFirst();
    }
  }
  server.close();
  await db.close();
});

test("integration database is explicitly isolated", { skip: !enabled }, () => {
  assert.match(process.env.TEST_DATABASE_URL!, /workos_test/i);
});

test("registration, login, /me and duplicate registration", { skip: !enabled }, async () => {
  const first = await register("Auth User");
  const me = await request("/api/v1/auth/me", { headers: { authorization: `Bearer ${first.accessToken}` } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).data.user.email, first.user.email);
  const duplicate = await request("/api/v1/auth/register", { method: "POST", body: JSON.stringify({ name: "Auth User", email: first.user.email, password, organizationName: "Duplicate" }) });
  assert.equal(duplicate.status, 409);
  const login = await request("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ email: first.user.email, password }) });
  assert.equal(login.status, 200);
  assert.equal((await request("/api/v1/auth/me")).status, 401);
});

test("organization access is tenant-scoped", { skip: !enabled }, async () => {
  const a = await register("Tenant A");
  const b = await register("Tenant B");
  const own = await request(`/api/v1/organizations/${a.organization.id}`, { headers: { authorization: `Bearer ${a.accessToken}` } });
  assert.equal(own.status, 200);
  const foreign = await request(`/api/v1/organizations/${b.organization.id}`, { headers: { authorization: `Bearer ${a.accessToken}` } });
  assert.equal(foreign.status, 404);
  const invalid = await request("/api/v1/organizations/not-a-uuid", { headers: { authorization: `Bearer ${a.accessToken}` } });
  assert.equal(invalid.status, 400);
});

test(
  "refresh rotation rejects replay",
  { skip: !enabled },
  async () => {
    const user = await register("Refresh User");

    // Step 1: Rotate the original refresh token.
    const refresh = await request("/api/v1/auth/refresh", {
      method: "POST",
      headers: {
        cookie: user.refreshCookie,
      },
    });

    assert.equal(
      refresh.status,
      200,
      "Initial refresh rotation should succeed"
    );

    const rotatedCookie = extractRefreshCookie(refresh);

    // Step 2: Verify that a new token was issued.
    assert.notEqual(
      rotatedCookie,
      user.refreshCookie,
      "Refresh token should be rotated"
    );

    // Step 3: Replay the original token.
    const replay = await request("/api/v1/auth/refresh", {
      method: "POST",
      headers: {
        cookie: user.refreshCookie,
      },
    });

    assert.equal(
      replay.status,
      401,
      "Replayed refresh token should be rejected"
    );

    // Step 4: Confirm session-family revocation.
    const revoked = await request("/api/v1/auth/refresh", {
      method: "POST",
      headers: {
        cookie: rotatedCookie,
      },
    });

    assert.equal(
      revoked.status,
      401,
      "The rotated token should also be revoked after replay"
    );
  }
);
