"use strict";

/** Sends the API's emails (CU-1k5vxj9fudk).
 *
 * With no email service set up, development prints the message to the console
 * so the flow works locally; production refuses, because printing a reset
 * link would put it in the logs.
 */

async function sendMail({ to, subject, text }) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("No email service is set up, so the email wasn't sent.");
  }
  console.log(`--- email to ${to}: ${subject} ---\n${text}\n---`);
}

module.exports = { sendMail };
