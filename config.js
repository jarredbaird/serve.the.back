"use strict";

/** Shared config for application; can be required many places. */

require("dotenv").config();
require("colors");

const SECRET_KEY = process.env.SECRET_KEY || "secret-dev";

const PORT = +process.env.PORT || 3001;

// How long a sign-in lasts: "7d", "12h", "30m", or a plain number of seconds.
// Env vars are always strings, and jsonwebtoken reads a digits-only *string*
// as milliseconds ("3600" -> 3.6 s), so convert digits-only values to a number.
function parseExpiresIn(value) {
  if (!value) return "7d";
  return /^\d+$/.test(value.trim()) ? Number(value) : value.trim();
}
const JWT_EXPIRES_IN = parseExpiresIn(process.env.JWT_EXPIRES_IN);

// Where the site lives, for links in emails.
const SITE_URL = (process.env.SITE_URL || "http://localhost:3000").replace(/\/+$/, "");

// Azure Communication Services, for sending emails (helpers/mailer.js).
// AZURE_CLIENT_ID says which managed identity to sign in as.
const { EMAIL_ENDPOINT, EMAIL_SENDER, AZURE_CLIENT_ID } = process.env;

// Use dev database, testing database, or via env var, production database
function getDatabaseUri() {
  return process.env.NODE_ENV === "test"
    ? "serve_test"
    : process.env.DATABASE_URL || "serve";
}

// Speed up bcrypt during tests, since the algorithm safety isn't being tested
//
// WJB: Evaluate in 2021 if this should be increased to 13 for non-test use
const BCRYPT_WORK_FACTOR = process.env.NODE_ENV === "test" ? 1 : 12;

// Never print the database password: production logs are shipped to Azure.
function redact(uri) {
  return uri.replace(/\/\/([^:/@]+):[^@]*@/, "//$1:****@");
}

console.log("Serve Config:".green);
console.log("PORT:".yellow, PORT.toString());
console.log("BCRYPT_WORK_FACTOR".yellow, BCRYPT_WORK_FACTOR);
console.log("Database:".yellow, redact(getDatabaseUri()));
console.log("---");

module.exports = {
  SECRET_KEY,
  JWT_EXPIRES_IN,
  PORT,
  SITE_URL,
  EMAIL_ENDPOINT,
  EMAIL_SENDER,
  AZURE_CLIENT_ID,
  BCRYPT_WORK_FACTOR,
  getDatabaseUri,
};
