"use strict";

/** Routes for ministries. */

const { ensureValid } = require("../helpers/validate");
const express = require("express");
const { ensureIsAdmin } = require("../middleware/auth");
const Ministry = require("../models/ministry");
const createMinistrySchema = require("../schemas/createMinistry.json");

const router = express.Router();

/** get allll ministries */

router.get("/", ensureIsAdmin, async (req, res, next) => {
  try {
    const results = await Ministry.getAll();
    return res.status(200).json(results);
  } catch (err) {
    return next(err);
  }
});

/* Create a new ministry */
router.post("/", ensureIsAdmin, async (req, res, next) => {
  try {
    ensureValid(req.body, createMinistrySchema);
    const results = await Ministry.create(req.body);
    return res.status(201).json(results);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
