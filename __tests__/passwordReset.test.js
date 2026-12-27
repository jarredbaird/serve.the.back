"use strict";

/** "Forgot password" (CU-1k5vxj9fudk), against the serve_test database.
 * Only the sending is mocked: the tests read the link out of the email. */

jest.mock("../helpers/mailer", () => ({ sendMail: jest.fn() }));

const request = require("supertest");
const app = require("../app");
const db = require("../db");
const { sendMail } = require("../helpers/mailer");
const { BAD_LINK, MAX_LINKS_PER_HOUR } = require("../models/passwordReset");
const { VOLUNTEER, OTHER, PASSWORD, resetDb, count } = require("./helpers/fixtures");

const NEW_PASSWORD = "brand-new-one";

beforeEach(async () => {
  sendMail.mockReset().mockResolvedValue();
  await resetDb();
});
afterAll(() => db.end());

const forgot = (username) => request(app).post("/auth/forgot-password").send({ username });
const reset = (token, password = NEW_PASSWORD) =>
  request(app).post("/auth/reset-password").send({ token, password });
const signIn = (password, username = VOLUNTEER.username) =>
  request(app).post("/auth/get-token").send({ username, password });

/** The email goes out after the response, so give it a moment to arrive. */
async function waitForMails(n) {
  for (let i = 0; i < 200 && sendMail.mock.calls.length < n; i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
  expect(sendMail).toHaveBeenCalledTimes(n);
}
const settle = () => new Promise((r) => setTimeout(r, 200));
const tokenIn = (mail) => mail.text.match(/\/reset-password#token=([\w-]+)/)[1];

async function getToken(username = VOLUNTEER.username) {
  const already = sendMail.mock.calls.length;
  await forgot(username).expect(202);
  await waitForMails(already + 1);
  return tokenIn(sendMail.mock.calls[already][0]);
}

describe("POST /auth/forgot-password", () => {
  test("emails a link to the account's own address", async () => {
    await getToken();
    expect(sendMail.mock.calls[0][0].to).toBe(VOLUNTEER.username);
  });

  test("upper case in the address doesn't matter", async () => {
    await getToken(VOLUNTEER.username.toUpperCase());
    expect(sendMail.mock.calls[0][0].to).toBe(VOLUNTEER.username);
  });

  test("answers the same with no account, and sends nothing", async () => {
    const known = await forgot(VOLUNTEER.username);
    await waitForMails(1);
    const unknown = await forgot("nobody@serve.test");
    await settle();
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  test("stores a hash, never the token itself", async () => {
    const token = await getToken();
    const { rows } = await db.query("SELECT * FROM password_resets");
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  test("stops after the hourly limit, with the same answer", async () => {
    for (let i = 0; i < MAX_LINKS_PER_HOUR; i++) await getToken();
    await forgot(VOLUNTEER.username).expect(202);
    await settle();
    expect(sendMail).toHaveBeenCalledTimes(MAX_LINKS_PER_HOUR);
    expect(await count("password_resets")).toBe(MAX_LINKS_PER_HOUR);
  });

  test("a failed send still answers 202 and doesn't log the link", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      sendMail.mockRejectedValue(new Error("mail is down"));
      const token = await getToken();
      await settle();
      const logged = JSON.stringify(log.mock.calls);
      expect(logged).toContain("mail is down");
      expect(logged).not.toContain(token);
    } finally {
      log.mockRestore();
    }
  });

  test("a bad address gets a plain sentence", async () => {
    const res = await forgot("not-an-email");
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("Email address must be a valid email address.");
  });
});

describe("POST /auth/reset-password", () => {
  test("the new password works and the old one doesn't", async () => {
    await reset(await getToken()).expect(200);
    await signIn(NEW_PASSWORD).expect(201);
    await signIn(PASSWORD).expect(401);
  });

  test("nobody else's password changes", async () => {
    await reset(await getToken()).expect(200);
    await signIn(PASSWORD, OTHER.username).expect(201);
  });

  test("a link works once", async () => {
    const token = await getToken();
    await reset(token).expect(200);
    const again = await reset(token, "another-one");
    expect(again.status).toBe(400);
    expect(again.body.error.message).toBe(BAD_LINK);
    await signIn(NEW_PASSWORD).expect(201);
  });

  test("two submits at the same moment: only one goes through", async () => {
    const token = await getToken();
    const results = await Promise.all([reset(token, "first-one"), reset(token, "second-one")]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });

  test("using one link closes the person's other links", async () => {
    const first = await getToken();
    const second = await getToken();
    await reset(second).expect(200);
    await reset(first, "another-one").expect(400);
  });

  test("an expired link is refused", async () => {
    const token = await getToken();
    await db.query("UPDATE password_resets SET expires_at = now() - interval '1 second'");
    const res = await reset(token);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe(BAD_LINK);
    await signIn(PASSWORD).expect(201);
  });

  test("a made-up token is refused", async () => {
    await reset("made-up").expect(400);
  });

  test("a password that breaks the sign-up rule doesn't use up the link", async () => {
    const token = await getToken();
    const res = await reset(token, "abc");
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("Password must be at least 5 characters.");
    await reset(token).expect(200);
  });
});
