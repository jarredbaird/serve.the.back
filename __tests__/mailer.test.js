"use strict";

/** The mailer (CU-1k5vxj9fudk). The Azure client is mocked; nothing is sent. */

const mockBeginSend = jest.fn();
const mockEmailClient = jest.fn(() => ({ beginSend: mockBeginSend }));
const mockCredential = jest.fn();
jest.mock("@azure/communication-email", () => ({ EmailClient: mockEmailClient }));
jest.mock("@azure/identity", () => ({ ManagedIdentityCredential: mockCredential }));

const MAIL = { to: "sarah@serve.test", subject: "Hello", text: "the-link", html: "<p>the-link</p>" };
const realEnv = process.env;

/** A fresh mailer that sees these env vars. */
function mailerWith(env) {
  jest.resetModules();
  process.env = { ...realEnv, EMAIL_ENDPOINT: "", EMAIL_SENDER: "", ...env };
  return require("../helpers/mailer");
}

let log;
beforeEach(() => {
  jest.clearAllMocks();
  log = jest.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  process.env = realEnv;
  log.mockRestore();
});

test("sends through Azure as the managed identity", async () => {
  const { sendMail } = mailerWith({
    EMAIL_ENDPOINT: "https://acs.example",
    EMAIL_SENDER: "DoNotReply@mail.example",
    AZURE_CLIENT_ID: "identity-id",
  });
  await sendMail(MAIL);
  await sendMail(MAIL);
  expect(mockCredential).toHaveBeenCalledWith({ clientId: "identity-id" });
  expect(mockEmailClient).toHaveBeenCalledTimes(1);
  expect(mockEmailClient.mock.calls[0][0]).toBe("https://acs.example");
  expect(mockBeginSend).toHaveBeenCalledTimes(2);
  expect(mockBeginSend.mock.calls[0][0]).toEqual({
    senderAddress: "DoNotReply@mail.example",
    recipients: { to: [{ address: MAIL.to }] },
    content: { subject: MAIL.subject, plainText: MAIL.text, html: MAIL.html },
  });
});

test("a refused send is an error", async () => {
  const { sendMail } = mailerWith({ EMAIL_ENDPOINT: "https://acs.example", EMAIL_SENDER: "a@b.co" });
  mockBeginSend.mockRejectedValueOnce(new Error("too many emails"));
  await expect(sendMail(MAIL)).rejects.toThrow("too many emails");
});

test("not set up, in development: prints the email", async () => {
  const { sendMail } = mailerWith({ NODE_ENV: "development" });
  await sendMail(MAIL);
  expect(JSON.stringify(log.mock.calls)).toContain("the-link");
  expect(mockBeginSend).not.toHaveBeenCalled();
});

test("not set up, in production: refuses and keeps the link out of the logs", async () => {
  const { sendMail } = mailerWith({ NODE_ENV: "production" });
  await expect(sendMail(MAIL)).rejects.toThrow("EMAIL_ENDPOINT");
  expect(JSON.stringify(log.mock.calls)).not.toContain("the-link");
});
