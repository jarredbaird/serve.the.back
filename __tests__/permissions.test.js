"use strict";

/** Permission tests for every route in docs/permissions.md (CU-86bd4ax1q).
 *
 * These run against the real serve_test database (config.js picks it when
 * NODE_ENV=test), so the admin lookup and the SQL behind each route run for
 * real. Every test starts from the rows in helpers/fixtures.js.
 *
 * For each route: signed out, volunteer and admin, plus expired, forged and
 * old-format tokens, and a demoted admin whose token still says isAdmin.
 * When a call is refused, the tests also check that nothing was written.
 */

const request = require("supertest");
const jwt = require("jsonwebtoken");
const app = require("../app");
const db = require("../db");
const { JWT_EXPIRES_IN } = require("../config");
const {
  ADMIN,
  VOLUNTEER,
  OTHER,
  PASSWORD,
  ids,
  tokens,
  resetDb,
  count,
} = require("./helpers/fixtures");

beforeEach(resetDb);
afterAll(() => db.end());

const users = () => ({
  volunteer: { uId: ids.volunteer, username: VOLUNTEER.username },
  other: { uId: ids.other, username: OTHER.username },
});

/** Send a route's request, with a token if given. */
function send(route, target, token) {
  const { path, body } = route.request(target);
  let req = request(app)[route.method.toLowerCase()](path);
  if (body !== undefined) req = req.send(body);
  if (token) req = req.set("Authorization", `Bearer ${token}`);
  return req;
}

/** Expect the call to be refused with `status` and to write nothing. */
async function expectRefused(route, target, token, status) {
  const before = route.writes ? await count(route.writes) : null;
  const res = await send(route, target, token);
  expect(res.status).toBe(status);
  if (route.writes) expect(await count(route.writes)).toBe(before);
}

// ---------------------------------------------------------------------------
// The matrix. `request(target)` builds the call; target is the user a
// self-or-admin route acts on. `writes` names the table a write changes.

const ADMIN_ROUTES = [
  {
    method: "GET",
    path: "/users",
    ok: 200,
    request: () => ({ path: "/users" }),
  },
  {
    method: "POST",
    path: "/users/qualify/:uId",
    ok: 201,
    writes: "user_qualified_roles",
    request: () => ({ path: `/users/qualify/${ids.other}`, body: [ids.roleB] }),
  },
  {
    method: "GET",
    path: "/ministries",
    ok: 200,
    request: () => ({ path: "/ministries" }),
  },
  {
    method: "POST",
    path: "/ministries",
    ok: 201,
    writes: "ministries",
    request: () => ({ path: "/ministries", body: { mName: "Production" } }),
  },
  {
    method: "POST",
    path: "/event-templates",
    ok: 201,
    writes: "event_templates",
    request: () => ({
      path: "/event-templates",
      body: { etName: "Worship Night", etDescr: "Monthly", selectedRoles: [ids.roleA] },
    }),
  },
  {
    method: "POST",
    path: "/scheduled-events",
    ok: 201,
    writes: "scheduled_events",
    request: () => ({
      path: "/scheduled-events",
      body: {
        etId: ids.template,
        location: "Main campus",
        startTime: "2030-01-06T15:30:00.000Z",
        endTime: "2030-01-06T17:00:00.000Z",
      },
    }),
  },
  {
    method: "GET",
    path: "/scheduled-users",
    ok: 200,
    request: () => ({ path: "/scheduled-users" }),
  },
];

const SIGNED_IN_ROUTES = [
  { method: "GET", path: "/roles", ok: 200, request: () => ({ path: "/roles" }) },
  { method: "GET", path: "/event-templates", ok: 200, request: () => ({ path: "/event-templates" }) },
  { method: "GET", path: "/scheduled-events", ok: 200, request: () => ({ path: "/scheduled-events" }) },
  { method: "GET", path: "/scheduled-events/roles", ok: 200, request: () => ({ path: "/scheduled-events/roles" }) },
];

const SELF_OR_ADMIN_ROUTES = [
  {
    method: "GET",
    path: "/users/:username",
    ok: 200,
    request: (t) => ({ path: `/users/${encodeURIComponent(t.username)}` }),
  },
  {
    method: "GET",
    path: "/scheduled-users/:uId",
    ok: 200,
    request: (t) => ({ path: `/scheduled-users/${t.uId}` }),
  },
  {
    method: "GET",
    path: "/schedule-user/:uId",
    ok: 200,
    request: (t) => ({ path: `/schedule-user/${t.uId}` }),
  },
  {
    // Open slot 1 on event 1, for whoever the target is.
    method: "POST",
    path: "/scheduled-users",
    ok: 201,
    writes: "scheduled_users",
    request: (t) => ({
      path: "/scheduled-users",
      body: { seId: ids.event1, etrrId: ids.slot1, uId: t.uId },
    }),
  },
  {
    // The target's own slot on event 2 (OTHER has slot 1, VOLUNTEER slot 2).
    method: "DELETE",
    path: "/scheduled-users",
    ok: 202,
    writes: "scheduled_users",
    request: (t) => ({
      path: "/scheduled-users",
      body: {
        seId: ids.event2,
        etrrId: t.uId === ids.volunteer ? ids.slot2 : ids.slot1,
        uId: t.uId,
      },
    }),
  },
];

// Tokens that must count as signed out on every protected route.
const SIGNED_OUT = [
  ["no token", () => undefined],
  ["expired token", () => tokens.expired],
  ["expired admin token", () => tokens.expiredAdmin],
  ["token signed with another key", () => tokens.forged],
  ["old token without a user id", () => tokens.oldFormat],
  ["malformed token", () => "not-a-jwt"],
];

const label = (r) => `${r.method} ${r.path}`;

// ---------------------------------------------------------------------------

describe.each(ADMIN_ROUTES.map((r) => [label(r), r]))("Admin: %s", (_name, route) => {
  test.each(SIGNED_OUT)("%s: 401, nothing written", async (_t, token) => {
    await expectRefused(route, null, token(), 401);
  });

  test("volunteer: 403, nothing written", async () => {
    await expectRefused(route, null, tokens.volunteer, 403);
  });

  test("demoted admin whose token still says admin: 403, nothing written", async () => {
    await expectRefused(route, null, tokens.staleAdmin, 403);
  });

  test("admin: allowed", async () => {
    const before = route.writes ? await count(route.writes) : null;
    const res = await send(route, null, tokens.admin);
    expect(res.status).toBe(route.ok);
    if (route.writes) expect(await count(route.writes)).toBeGreaterThan(before);
  });
});

describe.each(SIGNED_IN_ROUTES.map((r) => [label(r), r]))("Signed in: %s", (_name, route) => {
  test.each(SIGNED_OUT)("%s: 401", async (_t, token) => {
    await expectRefused(route, null, token(), 401);
  });

  test("volunteer: allowed", async () => {
    const res = await send(route, null, tokens.volunteer);
    expect(res.status).toBe(route.ok);
  });

  test("admin: allowed", async () => {
    const res = await send(route, null, tokens.admin);
    expect(res.status).toBe(route.ok);
  });
});

describe.each(SELF_OR_ADMIN_ROUTES.map((r) => [label(r), r]))(
  "Self or admin: %s",
  (_name, route) => {
    test.each(SIGNED_OUT)("%s: 401, nothing written", async (_t, token) => {
      await expectRefused(route, users().volunteer, token(), 401);
    });

    test("volunteer acting on themselves: allowed", async () => {
      const res = await send(route, users().volunteer, tokens.volunteer);
      expect(res.status).toBe(route.ok);
    });

    test("volunteer acting on someone else: 403, nothing written", async () => {
      await expectRefused(route, users().other, tokens.volunteer, 403);
    });

    test("demoted admin acting on someone else: 403, nothing written", async () => {
      await expectRefused(route, users().other, tokens.staleAdmin, 403);
    });

    test("admin acting on someone else: allowed", async () => {
      const res = await send(route, users().other, tokens.admin);
      expect(res.status).toBe(route.ok);
    });
  }
);

describe("Self or admin: what the allowed calls actually did", () => {
  const signUps = async (uId) =>
    (await db.query(`SELECT se_id, etrr_id FROM scheduled_users WHERE u_id = $1 ORDER BY se_id`, [uId])).rows;

  test("volunteer signs themselves up: the slot is theirs", async () => {
    await request(app)
      .post("/scheduled-users")
      .set("Authorization", `Bearer ${tokens.volunteer}`)
      .send({ seId: ids.event1, etrrId: ids.slot1, uId: ids.volunteer })
      .expect(201);
    expect(await signUps(ids.volunteer)).toContainEqual({ se_id: ids.event1, etrr_id: ids.slot1 });
  });

  test("volunteer leaves their own slot: only their row goes", async () => {
    await request(app)
      .delete("/scheduled-users")
      .set("Authorization", `Bearer ${tokens.volunteer}`)
      .send({ seId: ids.event2, etrrId: ids.slot2, uId: ids.volunteer })
      .expect(202);
    expect(await signUps(ids.volunteer)).toEqual([]);
    expect(await signUps(ids.other)).toEqual([{ se_id: ids.event2, etrr_id: ids.slot1 }]);
  });

  test("volunteer reading their own sign-ups sees only their own", async () => {
    const res = await request(app)
      .get(`/scheduled-users/${ids.volunteer}`)
      .set("Authorization", `Bearer ${tokens.volunteer}`)
      .expect(200);
    const uIds = new Set(res.body.map((row) => row.uId));
    expect([...uIds]).toEqual([ids.volunteer]);
  });
});

// ---------------------------------------------------------------------------
// Public routes

describe("Public: GET /health", () => {
  test("signed out: 200", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });
});

describe("Public: POST /auth/get-token", () => {
  const signIn = (password) =>
    request(app).post("/auth/get-token").send({ username: VOLUNTEER.username, password });

  test("right password: 201 with a token that carries the user id and expires", async () => {
    const res = await signIn(PASSWORD);
    expect(res.status).toBe(201);
    const payload = jwt.decode(res.body.token);
    expect(payload).toMatchObject({ uId: ids.volunteer, username: VOLUNTEER.username, isAdmin: false });
    expect(payload.exp).toBeGreaterThan(payload.iat);
  });

  test("the token's lifetime is JWT_EXPIRES_IN (default 7 days)", async () => {
    const res = await signIn(PASSWORD);
    const { iat, exp } = jwt.decode(res.body.token);
    const expected =
      typeof JWT_EXPIRES_IN === "number" ? JWT_EXPIRES_IN : 7 * 24 * 60 * 60;
    if (JWT_EXPIRES_IN === "7d" || typeof JWT_EXPIRES_IN === "number") {
      expect(exp - iat).toBe(expected);
    } else {
      expect(exp).toBeGreaterThan(iat);
    }
  });

  test("the token it returns works on a signed-in route", async () => {
    const { body } = await signIn(PASSWORD);
    await request(app).get("/roles").set("Authorization", `Bearer ${body.token}`).expect(200);
  });

  test("wrong password: 401, no token", async () => {
    const res = await signIn("wrong-password");
    expect(res.status).toBe(401);
    expect(res.body.token).toBeUndefined();
  });

  test("unknown user: 401", async () => {
    const res = await request(app)
      .post("/auth/get-token")
      .send({ username: "nobody@serve.test", password: PASSWORD });
    expect(res.status).toBe(401);
  });
});

describe("Public: POST /users (sign up)", () => {
  const newUser = (extra = {}) => ({
    username: "new.volunteer@serve.test",
    password: "password",
    first: "New",
    last: "Volunteer",
    ...extra,
  });
  const isAdminInDb = async (username) =>
    (await db.query(`SELECT is_admin FROM users WHERE username = $1`, [username])).rows[0]?.is_admin;

  test("signed out: 201, and the new user is not an admin", async () => {
    const res = await request(app).post("/users").send(newUser());
    expect(res.status).toBe(201);
    expect(jwt.decode(res.body.token)).toMatchObject({ isAdmin: false });
    expect(await isAdminInDb("new.volunteer@serve.test")).toBe(false);
  });

  test.each([
    ["signed out", () => undefined, 401],
    ["expired admin token", () => tokens.expiredAdmin, 401],
    ["volunteer", () => tokens.volunteer, 403],
    ["demoted admin whose token still says admin", () => tokens.staleAdmin, 403],
  ])("%s asking for isAdmin: %i, no user created", async (_t, token, status) => {
    const before = await count("users");
    let req = request(app).post("/users").send(newUser({ isAdmin: true }));
    if (token()) req = req.set("Authorization", `Bearer ${token()}`);
    const res = await req;
    expect(res.status).toBe(status);
    expect(await count("users")).toBe(before);
  });

  test("admin creating an admin: 201, saved as admin", async () => {
    const res = await request(app)
      .post("/users")
      .set("Authorization", `Bearer ${tokens.admin}`)
      .send(newUser({ isAdmin: true }));
    expect(res.status).toBe(201);
    expect(await isAdminInDb("new.volunteer@serve.test")).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe("The matrix in docs/permissions.md", () => {
  test("every documented route has tests here", () => {
    const fs = require("fs");
    const path = require("path");
    const doc = fs.readFileSync(path.join(__dirname, "..", "docs", "permissions.md"), "utf8");
    const documented = [...doc.matchAll(/^\| (GET|POST|PUT|PATCH|DELETE) \| `([^`]+)` \|/gm)].map(
      ([, method, p]) => `${method} ${p}`
    );
    const tested = [
      ...ADMIN_ROUTES,
      ...SIGNED_IN_ROUTES,
      ...SELF_OR_ADMIN_ROUTES,
    ].map(label);
    // The two password routes are covered in passwordReset.test.js.
    tested.push(
      "GET /health",
      "POST /auth/get-token",
      "POST /auth/forgot-password",
      "POST /auth/reset-password",
      "POST /users"
    );
    expect(documented).toHaveLength(21);
    expect(tested.sort()).toEqual(documented.sort());
  });
});
