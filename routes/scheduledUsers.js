"use strict";

/** Routes for scheduledUsers (who is signed up for which role slot). */

const jsonschema = require("jsonschema");
const express = require("express");
const {
  assertSelfOrAdmin,
  ensureIsAdmin,
  ensureIsUserOrAdmin,
  ensureLoggedIn,
} = require("../middleware/auth");
const { BadRequestError } = require("../expressError");
const ScheduledUser = require("../models/scheduledUser");
const createScheduledUserSchema = require("../schemas/createScheduledUser.json");

const router = express.Router();

function validateBody(body) {
  const validator = jsonschema.validate(body, createScheduledUserSchema);
  if (!validator.valid) {
    const errs = validator.errors.map((e) => e.stack);
    throw new BadRequestError(errs);
  }
}

/** Sign a user up for a role slot.
 *  Volunteers may sign up only themselves; admins may sign up anyone. */

router.post("/", ensureLoggedIn, async (req, res, next) => {
  try {
    validateBody(req.body);
    await assertSelfOrAdmin(res.locals.user, req.body.uId);
    const createdScheduledUser = await ScheduledUser.create(req.body);
    return res.status(201).json(createdScheduledUser);
  } catch (err) {
    return next(err);
  }
});

/** Remove a user from a role slot.
 *  Volunteers may remove only themselves; admins may remove anyone. */

router.delete("/", ensureLoggedIn, async (req, res, next) => {
  try {
    validateBody(req.body);
    await assertSelfOrAdmin(res.locals.user, req.body.uId);
    const deletedScheduledUser = await ScheduledUser.delete(req.body);
    return res.status(202).json(deletedScheduledUser);
  } catch (err) {
    return next(err);
  }
});

/** Every assignment for every user (admin only). */

router.get("/", ensureIsAdmin, async (req, res, next) => {
  try {
    const results = await ScheduledUser.getAll();
    return res.status(200).json(results);
  } catch (err) {
    return next(err);
  }
});

/** One user's assignments: that user, or an admin. */

router.get("/:uId", ensureIsUserOrAdmin, async (req, res, next) => {
  try {
    const results = await ScheduledUser.getOne(req.params);
    return res.status(200).json(results);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
