"use strict";

/** Shared request-body validation that answers in plain sentences (CU-1k5vxj9f92a).
 *
 * jsonschema's own messages read like "instance.password does not meet
 * maximum length of 20". The front end shows the API's error message as-is,
 * so every route validates through ensureValid() and gets sentences such as
 * "Password can be at most 20 characters." instead.
 */

const jsonschema = require("jsonschema");
const { BadRequestError } = require("../expressError");

/** Names people see for the fields our schemas use. */
const FIELD_LABELS = {
  username: "Email address",
  password: "Password",
  token: "Reset link",
  first: "First name",
  last: "Last name",
  isAdmin: "Admin",
  mName: "Ministry name",
  etName: "Event name",
  etDescr: "Event description",
  selectedRoles: "Roles",
  etId: "Event template",
  location: "Location",
  startTime: "Start time",
  endTime: "End time",
  seId: "Scheduled event",
  etrrId: "Role",
  uId: "User",
};

/** "someFieldName" -> "Some field name", for fields without a label. */
function humanize(name) {
  const words = String(name)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function labelFor(name) {
  return FIELD_LABELS[name] || humanize(name);
}

const TYPE_WORDS = {
  string: "text",
  integer: "a whole number",
  number: "a number",
  boolean: "true or false",
  array: "a list",
  object: "a set of fields",
};

const FORMAT_WORDS = {
  email: "a valid email address",
  "date-time": "a date and time",
  date: "a date",
};

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Turn one jsonschema ValidationError into a plain sentence. */
function sentenceFor(err) {
  // `required` and `additionalProperties` report the parent object; the
  // field they're about is in `argument`. Other rules report the field itself.
  const fieldPath = Array.isArray(err.path) ? err.path : [];
  const own = fieldPath.length ? fieldPath[fieldPath.length - 1] : null;

  switch (err.name) {
    case "required":
      return `${labelFor(err.argument)} is required.`;
    case "additionalProperties":
      return `${labelFor(err.argument)} isn't accepted here.`;
    case "minLength":
      return err.argument <= 1
        ? `${labelFor(own)} can't be empty.`
        : `${labelFor(own)} must be at least ${plural(err.argument, "character")}.`;
    case "maxLength":
      return `${labelFor(own)} can be at most ${plural(err.argument, "character")}.`;
    case "format":
      return `${labelFor(own)} must be ${FORMAT_WORDS[err.argument] || "in the right format"}.`;
    case "type": {
      const types = [].concat(err.argument).map((t) => TYPE_WORDS[t] || t);
      if (own === null) return "The request must be a set of fields.";
      return `${labelFor(own)} must be ${types.join(" or ")}.`;
    }
    default:
      return own === null
        ? "The request isn't in the right shape."
        : `${labelFor(own)} isn't valid.`;
  }
}

/** Plain-language message for a list of jsonschema errors. */
function validationMessage(errors) {
  const sentences = errors.map(sentenceFor);
  return [...new Set(sentences)].join(" ");
}

/** Throw a BadRequestError with plain sentences if `body` doesn't fit `schema`. */
function ensureValid(body, schema) {
  const result = jsonschema.validate(body, schema);
  if (!result.valid) throw new BadRequestError(validationMessage(result.errors));
}

module.exports = { ensureValid, validationMessage, sentenceFor };
