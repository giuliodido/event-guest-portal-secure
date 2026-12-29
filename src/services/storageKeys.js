import crypto from "node:crypto";

const EXTENSIONS = { "image/webp": "webp", "image/jpeg": "jpg" };
const KEY_PATTERN = /^(incoming|photos)\/\d{13}-[0-9a-f-]{36}\.(webp|jpg)$/;

export const ALLOWED_UPLOAD_TYPES = Object.keys(EXTENSIONS);

/** Builds a server-generated upload key. The client filename never reaches it. */
export function createUploadKey(type) {
  return `incoming/${Date.now()}-${crypto.randomUUID()}.${EXTENSIONS[type]}`;
}

/** Maps an upload key to its published key. */
export function publishedKey(uploadKey) {
  return uploadKey.replace(/^incoming\//, "photos/").replace(/\.jpg$/, ".webp");
}

/** Checks a key against the strict pattern of a prefix. */
export function isStorageKey(key, prefix) {
  return typeof key === "string" && KEY_PATTERN.test(key) && key.startsWith(`${prefix}/`);
}
