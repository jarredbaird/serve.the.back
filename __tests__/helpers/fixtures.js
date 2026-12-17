"use strict";

/** Known rows for the serve_test database, rebuilt before every test.
 *
 * Users: an admin and two volunteers, all with password "password".
 * One ministry with two roles (A and B); one template that needs role A
 * twice (two slots); two upcoming events from that template.
 * Event 1 has both slots open. On event 2, OTHER fills slot 1 and
 * VOLUNTEER fills slot 2, so there is something to remove.
 * VOLUNTEER and OTHER are qualified for role A, nobody for role B.
 */

const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const db = require("../../db");
const { createToken } = require("../../helpers/tokens");
const { SECRET_KEY } = require("../../config");

const PASSWORD = "password";
const passwordHash = bcrypt.hashSync(PASSWORD, 1);

const ADMIN = { username: "admin@serve.test", first: "Admin", last: "User", isAdmin: true };
const VOLUNTEER = { username: "sarah.mitchell@serve.test", first: "Sarah", last: "Mitchell", isAdmin: false };
const OTHER = { username: "james.carter@serve.test", first: "James", last: "Carter", isAdmin: false };

const ids = {};
const tokens = {};

const inDays = (n) => new Date(Date.now() + n * 24 * 60 * 60 * 1000);

async function insertUser(user) {
  const { rows } = await db.query(
    `INSERT INTO users (username, password, first, last, is_admin)
     VALUES ($1, $2, $3, $4, $5) RETURNING u_id`,
    [user.username, passwordHash, user.first, user.last, user.isAdmin]
  );
  return rows[0].u_id;
}

async function resetDb() {
  await db.query(`
    TRUNCATE scheduled_users, scheduled_events, event_template_required_roles,
      event_templates, user_qualified_roles, roles, users, ministries
    RESTART IDENTITY CASCADE`);

  ids.admin = await insertUser(ADMIN);
  ids.volunteer = await insertUser(VOLUNTEER);
  ids.other = await insertUser(OTHER);

  const m = await db.query(`INSERT INTO ministries (m_name) VALUES ('Worship') RETURNING m_id`);
  ids.ministry = m.rows[0].m_id;
  const roleA = await db.query(
    `INSERT INTO roles (r_title, m_id) VALUES ('Vocals', $1) RETURNING r_id`,
    [ids.ministry]
  );
  const roleB = await db.query(
    `INSERT INTO roles (r_title, m_id) VALUES ('Keys', $1) RETURNING r_id`,
    [ids.ministry]
  );
  ids.roleA = roleA.rows[0].r_id;
  ids.roleB = roleB.rows[0].r_id;

  await db.query(
    `INSERT INTO user_qualified_roles (u_id, r_id) VALUES ($1, $3), ($2, $3)`,
    [ids.volunteer, ids.other, ids.roleA]
  );

  const et = await db.query(
    `INSERT INTO event_templates (et_name, et_descr, m_id)
     VALUES ('Sunday Morning Service', 'Main gathering', $1) RETURNING et_id`,
    [ids.ministry]
  );
  ids.template = et.rows[0].et_id;
  const slots = await db.query(
    `INSERT INTO event_template_required_roles (r_id, et_id)
     VALUES ($1, $2), ($1, $2) RETURNING etrr_id`,
    [ids.roleA, ids.template]
  );
  [ids.slot1, ids.slot2] = slots.rows.map((r) => r.etrr_id);

  const events = await db.query(
    `INSERT INTO scheduled_events (et_id, location, start_time, end_time)
     VALUES ($1, 'Main campus', $2, $3), ($1, 'Main campus', $4, $5)
     RETURNING se_id`,
    [ids.template, inDays(7), inDays(7.1), inDays(14), inDays(14.1)]
  );
  [ids.event1, ids.event2] = events.rows.map((r) => r.se_id);

  await db.query(
    `INSERT INTO scheduled_users (se_id, etrr_id, u_id) VALUES ($1, $2, $3), ($1, $4, $5)`,
    [ids.event2, ids.slot1, ids.other, ids.slot2, ids.volunteer]
  );

  const admin = { uId: ids.admin, username: ADMIN.username, isAdmin: true };
  const volunteer = { uId: ids.volunteer, username: VOLUNTEER.username, isAdmin: false };
  tokens.admin = createToken(admin);
  tokens.volunteer = createToken(volunteer);
  // A demoted admin: the token still says isAdmin, the database says no.
  tokens.staleAdmin = createToken({ ...volunteer, isAdmin: true });
  tokens.expired = jwt.sign(volunteer, SECRET_KEY, { expiresIn: -10 });
  tokens.expiredAdmin = jwt.sign(admin, SECRET_KEY, { expiresIn: -10 });
  // Signed by someone else's key.
  tokens.forged = jwt.sign(admin, "not-the-secret", { expiresIn: "1h" });
  // A token from before uId was added (no uId, no expiry).
  tokens.oldFormat = jwt.sign({ username: ADMIN.username, isAdmin: true }, SECRET_KEY);
}

async function count(table) {
  const { rows } = await db.query(`SELECT COUNT(*)::int AS n FROM ${table}`);
  return rows[0].n;
}

module.exports = { ADMIN, VOLUNTEER, OTHER, PASSWORD, ids, tokens, resetDb, count };
