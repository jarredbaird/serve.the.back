"use strict";

/** Jest global setup: make sure the serve_test database exists and is migrated.
 *
 * Runs once before all test files. Creates serve_test on the local Postgres
 * if it isn't there yet, then applies the migrations with migrate.js. Test
 * files that use the database fill it with their own rows.
 */

const path = require("path");
const { execFileSync } = require("child_process");
const { Client } = require("pg");

const TEST_DB = "serve_test";

module.exports = async function globalSetup() {
  process.env.NODE_ENV = "test";

  const admin = new Client({ connectionString: "postgresql:///postgres" });
  try {
    await admin.connect();
  } catch (err) {
    throw new Error(
      `Permission tests need a local Postgres (${err.message}). ` +
        "Start it, e.g. `brew services start postgresql@17`, then run npm test again."
    );
  }
  try {
    const exists = await admin.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [TEST_DB]
    );
    if (exists.rowCount === 0) await admin.query(`CREATE DATABASE ${TEST_DB}`);
  } finally {
    await admin.end();
  }

  const root = path.join(__dirname, "..", "..");
  execFileSync(process.execPath, [path.join(root, "migrate.js"), "up"], {
    cwd: root,
    env: { ...process.env, NODE_ENV: "test" },
    stdio: "pipe",
  });
};
