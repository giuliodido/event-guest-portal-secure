/** Invalid client input, reported as HTTP 400. */
export class ValidationError extends Error {
  status = 400;
}

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/;
const MARKUP = /<\s*[a-z!/?]/i;
const NAME = /^[\p{L}\p{M}\p{N} .,'’&()_-]+$/u;

/** Returns the JSON object body. Throws ValidationError. */
export function body(req) {
  const value = req.body;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ValidationError("Richiesta non valida.");
  }
  return value;
}

/** Validates a text field and rejects markup. Throws ValidationError. */
export function text(value, field, { max, required = true }) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new ValidationError(`Campo obbligatorio: ${field}.`);
    return "";
  }
  if (typeof value !== "string") throw new ValidationError(`Campo non valido: ${field}.`);
  const clean = value.normalize("NFC").replace(/\s+/g, " ").trim();
  if (required && !clean) throw new ValidationError(`Campo obbligatorio: ${field}.`);
  if (clean.length > max) throw new ValidationError(`Campo troppo lungo: ${field} (max ${max}).`);
  // Output encoding in the frontend is the primary XSS control; this keeps markup out of storage.
  if (CONTROL_CHARS.test(clean) || MARKUP.test(clean)) {
    throw new ValidationError(`Caratteri non consentiti: ${field}.`);
  }
  return clean;
}

/** Validates a person name. Throws ValidationError. */
export function personName(value, field = "nome", max = 80) {
  const clean = text(value, field, { max });
  if (!NAME.test(clean)) throw new ValidationError(`Caratteri non consentiti: ${field}.`);
  return clean;
}

/** Validates an integer within bounds. Throws ValidationError. */
export function integer(value, field, { min, max }) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ValidationError(`Campo non valido: ${field}.`);
  }
  return value;
}

/** Validates an array length. Throws ValidationError. */
export function array(value, field, { min = 0, max }) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new ValidationError(`Campo non valido: ${field}.`);
  }
  return value;
}
