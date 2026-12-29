import express, { Router } from "express";
import { sniffImageType } from "../services/imageService.js";

/** Upload and download routes of local storage. Not mounted with R2. */
export function localStorageRoutes({ config, storage, signer, limiters }) {
  const router = Router();
  const denied = (res) => res.status(403).json({ ok: false, message: "URL non valido o scaduto." });

  router.put(
    "/upload",
    limiters.upload,
    (req, res, next) => {
      req.claim = signer.verify("local-put", req.query.token);
      return req.claim ? next() : denied(res);
    },
    express.raw({ type: () => true, limit: config.maxUploadBytes }),
    async (req, res) => {
      const { key, type, size } = req.claim;
      const valid =
        req.get("content-type") === type &&
        Buffer.isBuffer(req.body) &&
        req.body.length === size &&
        sniffImageType(req.body) === type;
      if (!valid) return res.status(400).json({ ok: false, message: "Il file non corrisponde alla richiesta." });
      try {
        await storage.write(key, req.body, type, { exclusive: true });
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        return res.status(409).json({ ok: false, message: "File già caricato." });
      }
      return res.status(201).json({ ok: true });
    },
  );

  router.get("/object", async (req, res) => {
    const claim = signer.verify("local-get", req.query.token);
    if (!claim) return denied(res);
    const file = await storage.read(claim.key);
    if (!file) return res.status(404).json({ ok: false, message: "File non trovato." });
    res.set("Cache-Control", "private, max-age=60");
    return res.type("image/webp").send(file);
  });

  return router;
}
