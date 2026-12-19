"use strict";

/** Plain-language validation errors (CU-1k5vxj9f92a).
 *
 * The front end shows the API's error message as-is, so a bad sign-up or
 * sign-in must come back as plain sentences, not raw jsonschema text.
 */

const request = require("supertest");
const app = require("../app");
const db = require("../db");
const { validationMessage } = require("../helpers/validate");
const jsonschema = require("jsonschema");
const userSignUpSchema = require("../schemas/userSignUp.json");
const createScheduledEventSchema = require("../schemas/createScheduledEvent.json");

afterAll(() => db.end());

const goodSignUp = {
  username: "new.person@example.com",
  password: "secret12",
  first: "New",
  last: "Person",
};

const messageFor = (body, schema) =>
  validationMessage(jsonschema.validate(body, schema).errors);

describe("validationMessage", () => {
  test("says how long a password can be", () => {
    expect(messageFor({ ...goodSignUp, password: "x".repeat(21) }, userSignUpSchema)).toBe(
      "Password can be at most 20 characters."
    );
  });

  test("says how short a password can be", () => {
    expect(messageFor({ ...goodSignUp, password: "abc" }, userSignUpSchema)).toBe(
      "Password must be at least 5 characters."
    );
  });

  test("names missing fields", () => {
    expect(messageFor({ username: "a@b.co", password: "secret12" }, userSignUpSchema)).toBe(
      "First name is required. Last name is required."
    );
  });

  test("names fields the API doesn't accept", () => {
    expect(messageFor({ ...goodSignUp, remember: "on" }, userSignUpSchema)).toBe(
      "Remember isn't accepted here."
    );
  });

  test("explains a bad email and an empty name", () => {
    expect(
      messageFor({ ...goodSignUp, username: "not-an-email", first: "" }, userSignUpSchema)
    ).toBe("Email address must be a valid email address. First name can't be empty.");
  });

  test("explains wrong types and date formats", () => {
    expect(
      messageFor(
        { etId: "one", location: "Main hall", startTime: "tomorrow", endTime: "2026-12-20T10:00:00Z" },
        createScheduledEventSchema
      )
    ).toBe("Event template must be a whole number. Start time must be a date and time.");
  });

  test("never contains raw jsonschema wording", () => {
    const msg = messageFor({ remember: "on", password: 5 }, userSignUpSchema);
    expect(msg).not.toMatch(/instance|additional property|does not meet/);
  });
});

describe("routes answer with plain sentences", () => {
  test("POST /users with a long password", async () => {
    const res = await request(app)
      .post("/users")
      .send({ ...goodSignUp, password: "x".repeat(25) });
    expect(res.statusCode).toBe(400);
    expect(res.body.error.message).toBe("Password can be at most 20 characters.");
  });

  test("POST /auth/get-token with a missing password", async () => {
    const res = await request(app).post("/auth/get-token").send({ username: "a@b.co" });
    expect(res.statusCode).toBe(400);
    expect(res.body.error.message).toBe("Password is required.");
  });
});
