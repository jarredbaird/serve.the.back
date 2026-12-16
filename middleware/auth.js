"use strict";

/** Convenience middleware to handle common auth cases in routes. */

const jwt = require("jsonwebtoken");
const { SECRET_KEY } = require("../config");
const db = require("../db");
const { UnauthorizedError, ForbiddenError } = require("../expressError");

/** Middleware: Authenticate user.
 *
 * If a token was provided, verify it (signature + expiry), and, if valid,
 * store the payload { uId, username, isAdmin } on res.locals.user.
 *
 * It's not an error if no token was provided or if the token is invalid or
 * expired — the request just continues as signed out. Tokens issued before
 * uId was added are treated as signed out, so those users sign in again.
 *
 * Convention: 401 = not signed in (frontend signs the user out),
 *             403 = signed in but not allowed.
 */

function authenticateJWT(req, res, next) {
  try {
    const authHeader = req.headers && req.headers.authorization;
    if (authHeader) {
      const token = authHeader.replace(/^[Bb]earer /, "").trim();
      const payload = jwt.verify(token, SECRET_KEY);
      if (payload.uId) res.locals.user = payload;
    }
    return next();
  } catch (err) {
    return next();
  }
}

function ensureLoggedIn(req, res, next) {
  try {
    if (!res.locals.user) throw new UnauthorizedError();
    return next();
  } catch (err) {
    return next(err);
  }
}

/** Look up whether a signed-in user is an admin right now.
 *
 * The token's isAdmin can be up to JWT_EXPIRES_IN old, so a demoted admin
 * would keep admin access until it expires. Admin checks ask the database
 * instead (one small query, and only on admin actions).
 *
 * Returns true or false, or null if the user no longer exists.
 */

async function isAdminNow(uId) {
  const result = await db.query(
    `SELECT is_admin AS "isAdmin" FROM users WHERE u_id = $1`,
    [uId]
  );
  const row = result.rows[0];
  return row ? row.isAdmin === true : null;
}

/** Middleware: signed in, and users.is_admin is true in the database.
 *
 * 401 if signed out or the user no longer exists; 403 if not an admin.
 */

async function ensureIsAdmin(req, res, next) {
  try {
    const user = res.locals.user;
    if (!user) throw new UnauthorizedError();
    const isAdmin = await isAdminNow(user.uId);
    if (isAdmin === null) throw new UnauthorizedError();
    if (!isAdmin) throw new ForbiddenError("User must have admin privileges");
    return next();
  } catch (err) {
    return next(err);
  }
}

/** Middleware: the user named in the URL (username or uId), or an admin.
 *
 * Acting on yourself needs only the token. Acting on someone else checks
 * admin status in the database, the same way ensureIsAdmin does.
 */

async function ensureIsUserOrAdmin(req, res, next) {
  try {
    const user = res.locals.user;
    if (!user) throw new UnauthorizedError();
    const { username, uId } = req.params;
    const isSelf =
      (username !== undefined && user.username === username) ||
      (uId !== undefined && String(user.uId) === String(uId));
    if (isSelf) return next();
    const isAdmin = await isAdminNow(user.uId);
    if (isAdmin === null) throw new UnauthorizedError();
    if (!isAdmin)
      throw new ForbiddenError("You can only request your own information");
    return next();
  } catch (err) {
    return next(err);
  }
}

/** Throw unless the signed-in user is targetUId, or is an admin right now.
 *
 * For routes that name the user in the request body (slot sign-up and
 * leave). The caller's own id always comes from the token; the body's uId
 * is only the target. Acting on yourself needs only the token; acting on
 * someone else checks admin status in the database.
 *
 * 401 if signed out or the caller no longer exists; 403 if not allowed.
 */

async function assertSelfOrAdmin(user, targetUId, message = "You can only change your own sign-ups") {
  if (!user) throw new UnauthorizedError();
  if (targetUId !== undefined && String(user.uId) === String(targetUId)) return;
  const isAdmin = await isAdminNow(user.uId);
  if (isAdmin === null) throw new UnauthorizedError();
  if (!isAdmin) throw new ForbiddenError(message);
}

module.exports = {
  assertSelfOrAdmin,
  authenticateJWT,
  ensureIsAdmin,
  ensureIsUserOrAdmin,
  ensureLoggedIn,
  isAdminNow,
};
