"use strict";

/** Password reset links (CU-1k5vxj9fudk). */

const crypto = require("crypto");
const bcrypt = require("bcrypt");
const db = require("../db");
const { BadRequestError } = require("../expressError");
const { BCRYPT_WORK_FACTOR } = require("../config");

const LINK_MINUTES = 30;
const MAX_LINKS_PER_HOUR = 3;
const BAD_LINK =
  "This reset link has expired or was already used. Please ask for a new one.";

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

class PasswordReset {
  /** Make a reset token for the account with this email address.
   *
   * Returns { token, username, first }, or null if there is no such account
   * or it has already been sent MAX_LINKS_PER_HOUR links in the past hour.
   * Upper and lower case don't matter here; the link goes to the address the
   * account was created with.
   */
  static async create(username) {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      // FOR UPDATE makes two requests for one person take turns, so both
      // can't pass the hourly limit at once.
      const found = await client.query(
        `SELECT u_id AS "uId", username, first
         FROM users
         WHERE lower(username) = lower($1)
         ORDER BY (username = $1) DESC, u_id
         LIMIT 1
         FOR UPDATE`,
        [username]
      );
      const user = found.rows[0];
      let token = null;
      if (user) {
        const recent = await client.query(
          `SELECT COUNT(*)::int AS n FROM password_resets
           WHERE u_id = $1 AND created_at > now() - interval '1 hour'`,
          [user.uId]
        );
        if (recent.rows[0].n < MAX_LINKS_PER_HOUR) {
          token = crypto.randomBytes(32).toString("base64url");
          await client.query(
            `DELETE FROM password_resets
             WHERE u_id = $1 AND created_at < now() - interval '1 day'`,
            [user.uId]
          );
          await client.query(
            `INSERT INTO password_resets (u_id, token_hash, expires_at)
             VALUES ($1, $2, now() + make_interval(mins => $3))`,
            [user.uId, hashToken(token), LINK_MINUTES]
          );
        }
      }
      await client.query("COMMIT");
      return token ? { token, username: user.username, first: user.first } : null;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  /** Save a new password using a reset token, and use up all of that
   * person's open links.
   *
   * Throws BadRequestError if the token is unknown, expired or already used.
   */
  static async use(token, password) {
    const tokenHash = hashToken(token);
    // Check before hashing: bcrypt is slow on purpose, and a made-up token
    // shouldn't cost that much work.
    const open = await db.query(
      `SELECT 1 FROM password_resets
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()`,
      [tokenHash]
    );
    if (!open.rows[0]) throw new BadRequestError(BAD_LINK);
    const hashedPassword = await bcrypt.hash(password, BCRYPT_WORK_FACTOR);

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      // Checks again and marks it used in one step, so a link works only once
      // even if it's submitted twice at the same moment.
      const claimed = await client.query(
        `UPDATE password_resets SET used_at = now()
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
         RETURNING u_id AS "uId"`,
        [tokenHash]
      );
      if (!claimed.rows[0]) throw new BadRequestError(BAD_LINK);
      const { uId } = claimed.rows[0];
      await client.query(`UPDATE users SET password = $1 WHERE u_id = $2`, [hashedPassword, uId]);
      await client.query(
        `UPDATE password_resets SET used_at = now() WHERE u_id = $1 AND used_at IS NULL`,
        [uId]
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
}

module.exports = { PasswordReset, LINK_MINUTES, MAX_LINKS_PER_HOUR, BAD_LINK };
