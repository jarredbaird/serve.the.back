"use strict";

const { ensureValid } = require("../helpers/validate");
const User = require("../models/user");
const express = require("express");
const router = new express.Router();
const userSignInSchema = require("../schemas/userSignIn.json");
const { createToken } = require("../helpers/tokens");

router.post("/get-token", async (req, res, next) => {
  try {
    ensureValid(req.body, userSignInSchema);

    const user = await User.authenticate(req.body);
    const token = createToken(user);
    return res.status(201).json({ user, token });
  } catch (e) {
    return next(e);
  }
});

module.exports = router;
