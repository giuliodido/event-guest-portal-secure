import crypto from "node:crypto";

/** Compares fixed-length digests, so neither content nor length leaks through timing. */
export function constantTimeEqual(a, b) {
  const digest = (value) => crypto.createHash("sha256").update(String(value)).digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
}

/** HMAC tokens bound to a purpose and an expiry. */
export function createSigner(secret) {
  const mac = (purpose, body) =>
    crypto.createHmac("sha256", secret).update(`${purpose}.${body}`).digest("base64url");

  return {
    sign(purpose, payload, ttlSeconds) {
      const body = Buffer.from(
        JSON.stringify({ ...payload, exp: Date.now() + ttlSeconds * 1000 }),
      ).toString("base64url");
      return `${body}.${mac(purpose, body)}`;
    },
    // The purpose is part of the MAC so a token cannot be replayed on another endpoint.
    verify(purpose, token) {
      if (typeof token !== "string" || token.length > 2048) return null;
      const [body, signature, extra] = token.split(".");
      if (!body || !signature || extra !== undefined) return null;
      if (!constantTimeEqual(signature, mac(purpose, body))) return null;
      const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
      return payload.exp > Date.now() ? payload : null;
    },
  };
}
