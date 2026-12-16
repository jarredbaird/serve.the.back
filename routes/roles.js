"use strict";

/** Routes for roles. */

const express = require("express");
const { ensureLoggedIn } = require("../middleware/auth");
const Role = require("../models/role");

const router = express.Router();

/** List roles (any signed-in user) */

router.get("/", ensureLoggedIn, async (req, res, next) => {
  try {
    const results = await Role.getAll();
    return res.status(200).json(results);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
