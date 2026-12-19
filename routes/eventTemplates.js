"use strict";

/** Routes for eventTemplates. */

const { ensureValid } = require("../helpers/validate");
const express = require("express");
const { ensureLoggedIn, ensureIsAdmin } = require("../middleware/auth");
const EventTemplate = require("../models/eventTemplate");
const createEventTemplateSchema = require("../schemas/createEventTemplate.json");

const router = express.Router();

/** Create a new event template */

router.post("/", ensureIsAdmin, async (req, res, next) => {
  try {
    ensureValid(req.body, createEventTemplateSchema);
    const createdEventTemplate = await EventTemplate.create(req.body);
    return res.status(201).json(createdEventTemplate);
  } catch (err) {
    return next(err);
  }
});

router.get("/", ensureLoggedIn, async (req, res, next) => {
  try {
    const results = await EventTemplate.getAll();
    return res.status(200).json(results);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
