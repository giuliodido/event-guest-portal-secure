/** Returns the bearer token of a request, or an empty string. */
export function bearerToken(req) {
  const header = req.get("authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

/** Returns middleware that rejects requests without a valid admin session. */
export function requireAdmin(config, sessions) {
  return (req, res, next) => {
    if (!config.admin.enabled) {
      return res.status(503).json({ ok: false, message: "Area riservata non configurata." });
    }
    if (!sessions.isValid(bearerToken(req))) {
      return res.status(401).json({ ok: false, message: "Accesso non autorizzato." });
    }
    res.set("Cache-Control", "no-store");
    return next();
  };
}
