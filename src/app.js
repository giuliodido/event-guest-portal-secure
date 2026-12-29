import path from "node:path";
import express from "express";
import { ROOT_DIR } from "./config/index.js";
import { errorHandler, notFoundApi } from "./middleware/errorHandler.js";
import { createLimiters } from "./middleware/rateLimit.js";
import { corsPolicy, securityHeaders } from "./middleware/security.js";
import { adminRoutes } from "./routes/admin.js";
import { messageRoutes } from "./routes/messages.js";
import { photoRoutes } from "./routes/photos.js";
import { quizRoutes } from "./routes/quiz.js";
import { localStorageRoutes } from "./routes/storage.js";
import { createDataStore } from "./services/dataStore.js";
import { createLocalStorageService } from "./services/localStorageService.js";
import { createR2Service } from "./services/r2Service.js";
import { createSessionService } from "./services/sessionService.js";
import { createSigner } from "./services/signer.js";

/** Builds the Express application with its middleware and routes. */
export function createApp(config, { storage, limits } = {}) {
  const signer = createSigner(config.signingSecret);
  storage ??= config.r2 ? createR2Service(config) : createLocalStorageService(config, signer);
  const deps = {
    config,
    signer,
    storage,
    store: createDataStore(config, storage),
    sessions: createSessionService(config.admin.sessionTtlMs),
    limiters: createLimiters(limits),
  };

  const app = express();
  app.set("trust proxy", config.trustProxy);
  app.use(securityHeaders(config, storage));
  app.use("/api", corsPolicy(config), deps.limiters.global);

  if (storage.kind === "local") app.use("/api/storage", localStorageRoutes(deps));
  app.use("/api", express.json({ limit: "32kb" }));
  app.get("/api/health", (req, res) => res.json({ ok: true, status: "online" }));
  app.use("/api/photos", photoRoutes(deps));
  app.use("/api/messages", messageRoutes(deps));
  app.use("/api/quiz", quizRoutes(deps));
  app.use("/api/admin", adminRoutes(deps));
  app.use("/api", notFoundApi);

  app.use(express.static(path.join(ROOT_DIR, "public"), { extensions: ["html"] }));
  app.use((req, res) => res.status(404).sendFile(path.join(ROOT_DIR, "public", "index.html")));
  app.use(errorHandler);
  return app;
}
