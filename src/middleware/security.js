import cors from "cors";
import helmet from "helmet";

/** Returns the helmet middleware with the CSP for the active storage. */
export function securityHeaders(config, storage) {
  const r2 = storage.origin ? [storage.origin] : [];
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        imgSrc: ["'self'", "data:", "blob:", ...r2],
        connectSrc: ["'self'", ...r2],
        frameSrc: ["https://maps.google.com", "https://www.google.com"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        ...(config.production ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    strictTransportSecurity: config.production ? { maxAge: 31_536_000, includeSubDomains: true } : false,
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  });
}

/** CORS allowlist. Auth uses the Authorization header, so credentialed CORS is never enabled. */
export function corsPolicy(config) {
  return cors({
    origin: config.corsOrigins.length ? config.corsOrigins : false,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600,
  });
}
