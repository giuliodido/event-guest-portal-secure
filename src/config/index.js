import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const WEAK_PASSWORDS = new Set(["cambia-questa-password", "change-me-please", "passwordpassword"]);

function positiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseOrigins(value = "") {
  return value
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter((origin) => origin && origin !== "*");
}

/** Parses the environment into the runtime configuration. Throws on unsafe or incomplete settings. */
export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === "production";
  const r2 =
    env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET
      ? {
          endpoint: env.R2_ENDPOINT || `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
          accessKeyId: env.R2_ACCESS_KEY_ID,
          secretAccessKey: env.R2_SECRET_ACCESS_KEY,
          bucket: env.R2_BUCKET,
          dataKey: env.R2_DATA_KEY || "site-data/data.json",
        }
      : null;

  // Silently falling back to local disk in production would lose guest data on redeploy.
  if (production && !r2 && env.ALLOW_LOCAL_STORAGE !== "true") {
    throw new Error("R2 variables missing: set them or ALLOW_LOCAL_STORAGE=true");
  }

  const password = env.ADMIN_PASS || "";
  const quizOpensAt = env.QUIZ_OPENS_AT ? Date.parse(env.QUIZ_OPENS_AT) : 0;
  if (Number.isNaN(quizOpensAt)) throw new Error("QUIZ_OPENS_AT must be an ISO 8601 date");
  // A short HMAC key can be brute forced offline from a single signed token.
  if (env.SIGNING_SECRET && env.SIGNING_SECRET.length < 32) {
    throw new Error("SIGNING_SECRET must have at least 32 characters");
  }

  return {
    production,
    port: positiveInt(env.PORT, 3000),
    trustProxy: Number(env.TRUST_PROXY) || 0,
    corsOrigins: parseOrigins(env.CORS_ORIGIN),
    admin: {
      user: env.ADMIN_USER || "",
      password,
      enabled: Boolean(env.ADMIN_USER) && password.length >= 12 && !WEAK_PASSWORDS.has(password),
      sessionTtlMs: positiveInt(env.ADMIN_SESSION_MINUTES, 120) * 60_000,
    },
    // Random per process: tickets become invalid on restart, which is acceptable for minute-long TTLs.
    signingSecret: env.SIGNING_SECRET || crypto.randomBytes(32).toString("hex"),
    dataFile: path.resolve(ROOT_DIR, env.DATA_FILE || "data/data.json"),
    uploadDir: path.resolve(ROOT_DIR, env.UPLOAD_DIR || "data/uploads"),
    maxUploadBytes: positiveInt(env.MAX_UPLOAD_MB, 8) * 1024 * 1024,
    uploadUrlTtl: Math.min(positiveInt(env.UPLOAD_URL_TTL_SECONDS, 300), 900),
    readUrlTtl: Math.min(positiveInt(env.READ_URL_TTL_SECONDS, 300), 900),
    quizOpensAt,
    r2,
  };
}
