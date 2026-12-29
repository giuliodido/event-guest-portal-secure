import { ALLOWED_UPLOAD_TYPES } from "../services/storageKeys.js";
import { ValidationError, body, integer, personName, text } from "./common.js";

const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp|heic|heif)$/i;

/** Validates an upload request. Throws ValidationError. */
export function presignInput(req, maxBytes) {
  const input = body(req);
  const uploaderName = personName(input.uploaderName, "nome", 80);
  const fileName = text(input.fileName, "file", { max: 200 });
  // The browser re-encodes to WebP or JPEG before upload, the source extension may differ.
  if (!ALLOWED_EXTENSIONS.test(fileName)) throw new ValidationError("Estensione file non consentita.");
  if (!ALLOWED_UPLOAD_TYPES.includes(input.type)) throw new ValidationError("Tipo di file non consentito.");
  const size = integer(input.size, "dimensione", { min: 1, max: maxBytes });
  return { uploaderName, type: input.type, size };
}

/** Validates an upload confirmation. Throws ValidationError. */
export function confirmInput(req) {
  const input = body(req);
  return {
    ticket: input.ticket,
    originalName: fileName(input.originalName),
  };
}

/** Sanitises the display name of a photo. */
export function fileName(value) {
  const base = String(typeof value === "string" ? value : "")
    .replace(/\.[^.]*$/, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${base || "foto"}.jpg`;
}

/** Parses photo pagination parameters. */
export function listQuery(query) {
  const one = (value) => (typeof value === "string" ? value : "");
  const date = one(query.date);
  const time = one(query.time);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ValidationError("Data filtro non valida.");
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new ValidationError("Orario filtro non valido.");
  const bounded = (value, fallback, max) => Math.min(Math.max(Math.trunc(Number(value)) || fallback, 1), max);
  return {
    date,
    time,
    search: one(query.search).trim().slice(0, 80).toLowerCase(),
    limit: bounded(query.limit, 18, 50),
    page: bounded(query.page, 1, 10_000),
  };
}
