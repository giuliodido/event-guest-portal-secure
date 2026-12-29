import { rateLimit } from "express-rate-limit";

const MINUTE = 60_000;

// Guests share the venue Wi-Fi, so public limits are sized per NAT, not per person.
export const DEFAULT_LIMITS = {
  global: { windowMs: MINUTE, limit: 600 },
  login: { windowMs: 15 * MINUTE, limit: 10, skipSuccessfulRequests: true },
  message: { windowMs: 10 * MINUTE, limit: 30 },
  upload: { windowMs: 10 * MINUTE, limit: 200 },
  quiz: { windowMs: 10 * MINUTE, limit: 120 },
  download: { windowMs: 10 * MINUTE, limit: 100 },
};

/** Builds the per-route rate limiters. */
export function createLimiters(overrides = {}) {
  return Object.fromEntries(
    Object.entries(DEFAULT_LIMITS).map(([name, options]) => [
      name,
      rateLimit({
        ...options,
        ...overrides[name],
        standardHeaders: "draft-7",
        legacyHeaders: false,
        message: { ok: false, message: "Troppe richieste. Riprova più tardi." },
      }),
    ]),
  );
}
