# API permission matrix

Who may call each endpoint. This is the spec that the permission tasks implement and that the automated tests check.

**Access levels**

| Level | Meaning |
|---|---|
| Public | No token needed |
| Signed in | Any valid JWT (volunteer or admin) |
| Self or admin | A volunteer may act only on their **own** user (id taken from the JWT, never trusted from the request); admins may act on anyone |
| Admin | Signed in, and `users.is_admin` is true in the database when the request arrives (the token's `isAdmin` isn't trusted for this) |

Status: ✅ already enforced · ❌ **gap**, not enforced today (anyone, even signed out, can call it) · ⚠️ partially enforced

## Matrix

| Method | Path | Purpose | Required | Today | Fixed by |
|---|---|---|---|---|---|
| GET | `/health` | Uptime / DB check | Public | ✅ Public | (none) |
| POST | `/auth/get-token` | Sign in | Public | ✅ Public | (none) |
| POST | `/auth/forgot-password` | Email a password reset link (same answer whether or not the account exists) | Public | ✅ Public | CU-1k5vxj9fudk |
| POST | `/auth/reset-password` | Save a new password with the token from a reset link | Public, with a valid reset token | ✅ Token checked | CU-1k5vxj9fudk |
| POST | `/users` | Sign up (body `isAdmin: true` allowed only for admins, and saved) | Public | ✅ Public, admin flag checked | CU-86bd4ax13 |
| GET | `/users` | List every user with email and qualifications | Admin | ✅ Admin | CU-86bd4ax13 |
| GET | `/users/:username` | One user's profile and qualifications | Self or admin | ✅ Self or admin | CU-86bd4ax13 |
| POST | `/users/qualify/:uId` | Qualify a user for roles | Admin | ✅ Admin | CU-86bd4ax13 |
| GET | `/ministries` | List ministries | Admin | ✅ Admin | (none) |
| POST | `/ministries` | Create a ministry | Admin | ✅ Admin | (none) |
| GET | `/roles` | List roles | Signed in | ✅ Signed in | CU-86bd4ax13 |
| GET | `/event-templates` | List templates and their required roles | Signed in | ✅ Signed in | (none) |
| POST | `/event-templates` | Create a template | Admin | ✅ Admin | (none) |
| GET | `/scheduled-events` | List scheduled events | Signed in | ✅ Signed in | CU-86bd4ax13 |
| GET | `/scheduled-events/roles` | Events with each role slot and who fills it | Signed in | ✅ Signed in | CU-86bd4ax13 |
| POST | `/scheduled-events` | Put an event on the calendar | Admin | ✅ Admin | CU-86bd4ax13 |
| GET | `/scheduled-users` | Every assignment, all users | Admin | ✅ Admin | CU-86bd4ax13 |
| GET | `/scheduled-users/:uId` | One user's assignments | Self or admin | ✅ Self or admin | CU-86bd4ax19 |
| POST | `/scheduled-users` | Sign a user up for a slot | Self or admin | ✅ Self or admin (body `uId` must be the caller's own unless admin) | CU-86bd4ax19 |
| DELETE | `/scheduled-users` | Remove a user from a slot | Self or admin | ✅ Self or admin (body `uId` must be the caller's own unless admin) | CU-86bd4ax19 |
| GET | `/schedule-user/:uId` | Open slots a user is qualified for | Self or admin | ✅ Self or admin (looks up the id by username) | CU-86bd4ax1e (read `uId` from the token instead) |

**Summary:** 21 endpoints, all enforced. The last three open ones, the self-or-admin `/scheduled-users` routes, were closed by CU-86bd4ax19 and are also covered by `__tests__/scheduledUsers.permissions.test.js`.

**Tests:** `__tests__/permissions.test.js` (CU-86bd4ax1q) checks every row of this table against the `serve_test` database: signed out, volunteer and admin for each route, expired and forged tokens, and a demoted admin. It also fails if a route is added here without tests. Run with `npm test`.

## Other findings

- ~~`routes/roles.js`, `routes/scheduledEvents.js`, `routes/scheduledUsers.js` and `routes/users.js` import `ensureCorrectUserOrAdmin` and `ensureAdmin`, which don't exist in `middleware/auth.js`.~~ Fixed in CU-86bd4ax13: they now import the real `ensureIsAdmin` / `ensureLoggedIn` / `ensureIsUserOrAdmin`.
- JWTs never expire and carry only `username` and `isAdmin`. CU-86bd4ax1e adds an expiry and `uId`.
- `POST /scheduled-users` checks that the user is *qualified* for the role (SQL join), and since CU-86bd4ax19 also that the caller *is* that user or an admin.

## Frontend impact

Once enforced, a volunteer's data load (`DataContext`) gets 401s for `/users` and `/ministries`. The frontend already treats those as empty lists, and volunteer pages don't use them. Admin pages are unaffected.
