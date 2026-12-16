"use strict";

/** Permission tests for /scheduled-users (CU-86bd4ax19).
 *
 * The database is mocked, so these run without Postgres. They check who may
 * call each route, not the SQL itself.
 */

jest.mock("../db", () => ({ query: jest.fn() }));

const request = require("supertest");
const jwt = require("jsonwebtoken");
const db = require("../db");
const app = require("../app");
const { createToken } = require("../helpers/tokens");
const { SECRET_KEY } = require("../config");

// Users in the mocked database: uId -> is_admin. 99 is not in it (deleted).
const ADMIN = { uId: 1, username: "admin@serve.test", isAdmin: true };
const VOLUNTEER = { uId: 2, username: "sarah.mitchell@serve.test", isAdmin: false };
const OTHER = { uId: 3, username: "james.carter@serve.test", isAdmin: false };
const DELETED = { uId: 99, username: "gone@serve.test", isAdmin: true };
const IS_ADMIN_IN_DB = { 1: true, 2: false, 3: false };

const adminToken = createToken(ADMIN);
const volunteerToken = createToken(VOLUNTEER);
const deletedToken = createToken(DELETED);
// A demoted admin: the token still says isAdmin, the database says no.
const staleAdminToken = createToken({ ...VOLUNTEER, isAdmin: true });
const expiredToken = jwt.sign(
  { uId: VOLUNTEER.uId, username: VOLUNTEER.username, isAdmin: false },
  SECRET_KEY,
  { expiresIn: -10 }
);

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const slot = (uId) => ({ seId: 10, etrrId: 20, uId });

/** Calls that read or change scheduled_users (anything but the admin lookup). */
const writes = () =>
  db.query.mock.calls.filter(([sql]) => /scheduled_users/i.test(sql));

beforeEach(() => {
  db.query.mockReset();
  db.query.mockImplementation(async (sql, params = []) => {
    if (/SELECT is_admin/i.test(sql)) {
      const isAdmin = IS_ADMIN_IN_DB[params[0]];
      return { rows: isAdmin === undefined ? [] : [{ isAdmin }] };
    }
    const [seId, etrrId, uId] = params;
    return { rows: [{ suId: 5, seId, etrrId, uId }] };
  });
});

describe.each([
  ["POST", "post", 201],
  ["DELETE", "delete", 202],
])("%s /scheduled-users", (_label, method, okStatus) => {
  const call = (body, token) => {
    const req = request(app)[method]("/scheduled-users").send(body);
    return token ? req.set(auth(token)) : req;
  };

  test("signed out: 401, nothing changes", async () => {
    const res = await call(slot(VOLUNTEER.uId));
    expect(res.status).toBe(401);
    expect(writes()).toHaveLength(0);
  });

  test("expired token: 401, nothing changes", async () => {
    const res = await call(slot(VOLUNTEER.uId), expiredToken);
    expect(res.status).toBe(401);
    expect(writes()).toHaveLength(0);
  });

  test("volunteer acting on themselves: allowed", async () => {
    const res = await call(slot(VOLUNTEER.uId), volunteerToken);
    expect(res.status).toBe(okStatus);
    expect(writes()).toHaveLength(1);
    expect(writes()[0][1]).toEqual([10, 20, VOLUNTEER.uId]);
  });

  test("volunteer acting on someone else: 403, nothing changes", async () => {
    const res = await call(slot(OTHER.uId), volunteerToken);
    expect(res.status).toBe(403);
    expect(writes()).toHaveLength(0);
  });

  test("demoted admin with an old admin token, acting on someone else: 403", async () => {
    const res = await call(slot(OTHER.uId), staleAdminToken);
    expect(res.status).toBe(403);
    expect(writes()).toHaveLength(0);
  });

  test("deleted user acting on someone else: 401", async () => {
    const res = await call(slot(OTHER.uId), deletedToken);
    expect(res.status).toBe(401);
    expect(writes()).toHaveLength(0);
  });

  test("admin acting on someone else: allowed", async () => {
    const res = await call(slot(OTHER.uId), adminToken);
    expect(res.status).toBe(okStatus);
    expect(writes()[0][1]).toEqual([10, 20, OTHER.uId]);
  });

  test("bad body (uId as text): 400, nothing changes", async () => {
    const res = await call({ ...slot(VOLUNTEER.uId), uId: "2" }, volunteerToken);
    expect(res.status).toBe(400);
    expect(writes()).toHaveLength(0);
  });

  test("missing uId: 400, nothing changes", async () => {
    const res = await call({ seId: 10, etrrId: 20 }, volunteerToken);
    expect(res.status).toBe(400);
    expect(writes()).toHaveLength(0);
  });
});

describe("GET /scheduled-users/:uId", () => {
  test("signed out: 401", async () => {
    const res = await request(app).get(`/scheduled-users/${VOLUNTEER.uId}`);
    expect(res.status).toBe(401);
    expect(writes()).toHaveLength(0);
  });

  test("volunteer reading their own: 200", async () => {
    const res = await request(app)
      .get(`/scheduled-users/${VOLUNTEER.uId}`)
      .set(auth(volunteerToken));
    expect(res.status).toBe(200);
    expect(writes()[0][1]).toEqual([String(VOLUNTEER.uId)]);
  });

  test("volunteer reading someone else's: 403", async () => {
    const res = await request(app)
      .get(`/scheduled-users/${OTHER.uId}`)
      .set(auth(volunteerToken));
    expect(res.status).toBe(403);
    expect(writes()).toHaveLength(0);
  });

  test("admin reading someone else's: 200", async () => {
    const res = await request(app)
      .get(`/scheduled-users/${OTHER.uId}`)
      .set(auth(adminToken));
    expect(res.status).toBe(200);
  });
});

describe("GET /scheduled-users (everyone's assignments)", () => {
  test("signed out: 401", async () => {
    const res = await request(app).get("/scheduled-users");
    expect(res.status).toBe(401);
  });

  test("volunteer: 403", async () => {
    const res = await request(app).get("/scheduled-users").set(auth(volunteerToken));
    expect(res.status).toBe(403);
    expect(writes()).toHaveLength(0);
  });

  test("admin: 200", async () => {
    const res = await request(app).get("/scheduled-users").set(auth(adminToken));
    expect(res.status).toBe(200);
  });
});
