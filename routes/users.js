"use strict";

/** Routes for users. */

const jsonschema = require("jsonschema");
const { createToken } = require("../helpers/tokens");
const express = require("express");
const { ensureIsAdmin, ensureIsUserOrAdmin, isAdminNow } = require("../middleware/auth");
const { BadRequestError, UnauthorizedError, ForbiddenError } = require("../expressError");
const User = require("../models/user");
const userNewSchema = require("../schemas/userSignUp.json");

const router = express.Router();

/** Create a new user */

router.post("/", async (req, res, next) => {
  try {
    const validator = jsonschema.validate(req.body, userNewSchema);
    if (!validator.valid) {
      const errs = validator.errors.map((e) => e.stack);
      throw new BadRequestError(errs);
    }
    // Only admins may create admins: 401 if signed out (the frontend signs
    // the user out), 403 if signed in but not an admin. Admin status comes
    // from the database, not the token.
    if (req.body.isAdmin) {
      const me = res.locals.user;
      if (!me) throw new UnauthorizedError();
      const isAdmin = await isAdminNow(me.uId);
      if (isAdmin === null) throw new UnauthorizedError();
      if (!isAdmin) throw new ForbiddenError("Only admins can create admin users");
    }

    const user = await User.register(req.body);
    const token = createToken(user);
    return res.status(201).json({ token });
  } catch (err) {
    return next(err);
  }
});

router.get("/", ensureIsAdmin, async (req, res, next) => {
  try {
    const results = await User.getAll();
    return res.status(200).json(results);
  } catch (err) {
    return next(err);
  }
});

router.get("/:username", ensureIsUserOrAdmin, async (req, res, next) => {
  try {
    const userInfo = await User.getUserInfo(req.params);
    return res.status(200).json(userInfo);
  } catch (e) {
    return next(e);
  }
});

router.post("/qualify/:uId", ensureIsAdmin, async (req, res, next) => {
  try {
    const results = await User.qualifyForRoles(req.params.uId, req.body);
    return res.status(201).json(results);
  } catch (e) {
    return next(e);
  }
});

module.exports = router;
