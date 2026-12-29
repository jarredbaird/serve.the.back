"use strict";

const { ensureValid } = require("../helpers/validate");
const User = require("../models/user");
const express = require("express");
const router = new express.Router();
const userSignInSchema = require("../schemas/userSignIn.json");
const forgotPasswordSchema = require("../schemas/forgotPassword.json");
const resetPasswordSchema = require("../schemas/resetPassword.json");
const { createToken } = require("../helpers/tokens");
const { sendMail } = require("../helpers/mailer");
const { resetEmail } = require("../helpers/resetEmail");
const { PasswordReset } = require("../models/passwordReset");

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

/** Ask for a password reset link (CU-1k5vxj9fudk).
 *
 * The answer goes out before the account is looked up, so neither its words
 * nor its timing says whether the address has an account. Anything that goes
 * wrong after that can only be logged.
 */
router.post("/forgot-password", (req, res, next) => {
  try {
    ensureValid(req.body, forgotPasswordSchema);
  } catch (e) {
    return next(e);
  }
  res.status(202).json({
    message:
      "If that address has an account, a reset link is on its way. Check your junk folder if you don't see it.",
  });
  sendResetLink(req.body.username).catch((e) =>
    console.error("Password reset email failed:", e.message)
  );
});

async function sendResetLink(username) {
  const reset = await PasswordReset.create(username);
  if (reset) await sendMail(resetEmail(reset));
}

/** Save a new password with the token from a reset link. */
router.post("/reset-password", async (req, res, next) => {
  try {
    ensureValid(req.body, resetPasswordSchema);
    await PasswordReset.use(req.body.token, req.body.password);
    return res.json({ message: "Your password is changed. You can sign in with it now." });
  } catch (e) {
    return next(e);
  }
});

module.exports = router;
