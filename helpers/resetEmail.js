"use strict";

/** The "reset your password" email (CU-1k5vxj9fudk). */

const { SITE_URL } = require("../config");
const { LINK_MINUTES } = require("../models/passwordReset");

const escapeHtml = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );

/** Returns { to, subject, text, html }.
 *
 * The token sits after the # so browsers never send it to a server, which
 * keeps it out of the site's request logs and Referer headers.
 */
function resetEmail({ token, username, first }) {
  const link = `${SITE_URL}/reset-password#token=${token}`;
  const hello = first ? `Hi ${first},` : "Hi,";
  const intro = `Someone asked to reset the password for ${username} on serve. To pick a new one, open this link in the next ${LINK_MINUTES} minutes:`;
  const outro = "If it wasn't you, you can ignore this email. Your password stays the same.";
  return {
    to: username,
    subject: "Reset your serve. password",
    text: [hello, intro, link, outro].join("\n\n"),
    html: [
      `<p>${escapeHtml(hello)}</p>`,
      `<p>${escapeHtml(intro)}</p>`,
      `<p><a href="${escapeHtml(link)}">Pick a new password</a></p>`,
      `<p>${escapeHtml(outro)}</p>`,
    ].join("\n"),
  };
}

module.exports = { resetEmail };
