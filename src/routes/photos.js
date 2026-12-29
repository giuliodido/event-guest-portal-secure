import crypto from "node:crypto";
import { Router } from "express";
import { sanitizeImage, toJpeg } from "../services/imageService.js";
import { createUploadKey, isStorageKey, publishedKey } from "../services/storageKeys.js";
import { confirmInput, fileName, listQuery, presignInput } from "../validators/photos.js";
import { ValidationError } from "../validators/common.js";

const MAX_PHOTOS = 5000;

/** Builds the mapping from stored objects to signed photo entries. */
export function createPhotoPresenter(storage) {
  return async (photo) => ({
    ...photo,
    url: await storage.presignRead(photo.key),
    downloadUrl: `/api/photos/download?key=${encodeURIComponent(photo.key)}&filename=${encodeURIComponent(photo.originalName)}`,
  });
}

const minutes = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));

/** Presign, confirm and list routes of the photo album. */
export function photoRoutes({ config, storage, store, signer, limiters }) {
  const router = Router();
  const present = createPhotoPresenter(storage);

  router.post("/presign", limiters.upload, async (req, res) => {
    const { uploaderName, type, size } = presignInput(req, config.maxUploadBytes);
    const key = createUploadKey(type);
    // The ticket ties the later confirmation to this key, so clients cannot register arbitrary objects.
    const ticket = signer.sign("upload-ticket", { key, type, uploaderName }, config.uploadUrlTtl);
    const uploadUrl = await storage.presignUpload(key, type, size);
    res.json({ ok: true, ticket, uploadUrl, expiresIn: config.uploadUrlTtl });
  });

  router.post("/confirm", limiters.upload, async (req, res) => {
    const { ticket, originalName } = confirmInput(req);
    const claim = signer.verify("upload-ticket", ticket);
    if (!claim) throw new ValidationError("Autorizzazione di caricamento non valida o scaduta.");

    const key = publishedKey(claim.key);
    let photo = (await store.load()).photos.find((item) => item.key === key);
    if (!photo) {
      const uploaded = await storage.read(claim.key, config.maxUploadBytes);
      const clean = uploaded && (await sanitizeImage(uploaded, claim.type));
      if (!clean) {
        await storage.remove([claim.key]);
        throw new ValidationError("File mancante, troppo grande o non riconosciuto come immagine.");
      }
      // Published under a different prefix: a still-valid upload URL cannot overwrite it.
      await storage.write(key, clean, "image/webp");
      await storage.remove([claim.key]);
      photo = await store.mutate((data) => {
        const existing = data.photos.find((item) => item.key === key);
        if (existing) return existing;
        if (data.photos.length >= MAX_PHOTOS) throw new ValidationError("Album pieno.");
        const created = {
          id: crypto.randomUUID(),
          key,
          uploaderName: claim.uploaderName,
          originalName,
          size: clean.length,
          type: "image/webp",
          createdAt: new Date().toISOString(),
        };
        data.photos.unshift(created);
        return created;
      });
    }
    res.json({ ok: true, photo: await present(photo) });
  });

  router.get("/", async (req, res) => {
    const { search, date, time, limit, page } = listQuery(req.query);
    const byDate = (a, b) => a.createdAt.localeCompare(b.createdAt);
    const distance = (photo) => Math.abs(minutes(photo.createdAt.slice(11, 16)) - minutes(time));
    const filtered = (await store.load()).photos
      .filter(
        (photo) =>
          (!search || photo.uploaderName.toLowerCase().includes(search)) &&
          (!date || photo.createdAt.startsWith(date)),
      )
      .sort(time ? (a, b) => distance(a) - distance(b) || byDate(a, b) : byDate);
    const photos = await Promise.all(filtered.slice((page - 1) * limit, page * limit).map(present));
    res.json({ ok: true, photos, total: filtered.length, page, limit });
  });

  router.get("/download", limiters.download, async (req, res) => {
    const { key } = req.query;
    if (!isStorageKey(key, "photos")) throw new ValidationError("Chiave foto non valida.");
    const known = (await store.load()).photos.some((photo) => photo.key === key);
    const source = known ? await storage.read(key) : null;
    if (!source) return res.status(404).json({ ok: false, message: "Foto non trovata." });
    const jpeg = await toJpeg(source);
    res.attachment(fileName(req.query.filename));
    return res.type("image/jpeg").send(jpeg);
  });

  return router;
}
