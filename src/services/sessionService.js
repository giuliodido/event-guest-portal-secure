import crypto from "node:crypto";

const MAX_SESSIONS = 20;

/** In-memory admin sessions, stored by token hash. */
export function createSessionService(ttlMs, now = Date.now) {
  const sessions = new Map();
  const hash = (token) => crypto.createHash("sha256").update(token).digest("hex");

  return {
    create() {
      for (const [id, expiresAt] of sessions) if (expiresAt <= now()) sessions.delete(id);
      if (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
      const token = crypto.randomBytes(32).toString("base64url");
      sessions.set(hash(token), now() + ttlMs);
      return token;
    },
    // Lookup is by hash, so response timing reveals nothing about stored tokens.
    isValid(token) {
      return Boolean(token) && (sessions.get(hash(token)) ?? 0) > now();
    },
    revoke(token) {
      sessions.delete(hash(token));
    },
  };
}
