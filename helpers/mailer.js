"use strict";

/** Sends the API's emails with Azure Communication Services (CU-1k5vxj9fudk).
 *
 * In Azure the app signs in as its managed identity, so there's no key to
 * store: infra/modules/serve.bicep sets EMAIL_ENDPOINT and EMAIL_SENDER, and
 * gives the identity permission to send.
 *
 * With those unset, development prints the message to the console so the flow
 * works locally. Production refuses, because printing a reset link would put
 * it in the logs.
 */

const { EMAIL_ENDPOINT, EMAIL_SENDER, AZURE_CLIENT_ID } = require("../config");

const SEND_TIMEOUT_MS = 60 * 1000;

let client;

/** Made on first use: the Azure packages are slow to load, and most requests
 * never send an email. */
function getClient() {
  if (!client) {
    const { EmailClient } = require("@azure/communication-email");
    const { ManagedIdentityCredential } = require("@azure/identity");
    client = new EmailClient(
      EMAIL_ENDPOINT,
      new ManagedIdentityCredential({ clientId: AZURE_CLIENT_ID })
    );
  }
  return client;
}

async function sendMail({ to, subject, text, html }) {
  if (EMAIL_ENDPOINT && EMAIL_SENDER) {
    // Resolves once Azure has accepted the email. It doesn't wait for the
    // delivery: the Azure-managed domain allows few status checks an hour.
    await getClient().beginSend(
      {
        senderAddress: EMAIL_SENDER,
        recipients: { to: [{ address: to }] },
        content: { subject, plainText: text, html },
      },
      { abortSignal: AbortSignal.timeout(SEND_TIMEOUT_MS) }
    );
    return;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("EMAIL_ENDPOINT and EMAIL_SENDER aren't set, so the email wasn't sent.");
  }
  console.log(`--- email to ${to}: ${subject} ---\n${text}\n---`);
}

module.exports = { sendMail };
