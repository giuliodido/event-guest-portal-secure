import crypto from "node:crypto";
import { Router } from "express";
import { messageInput } from "../validators/messages.js";

const MAX_MESSAGES = 2000;

/** Guestbook routes. */
export function messageRoutes({ store, limiters }) {
  const router = Router();

  router.post("/", limiters.message, async (req, res) => {
    const input = messageInput(req);
    const saved = await store.mutate((data) => {
      // The whole dataset is one document: unbounded growth would be a denial of service.
      if (data.messages.length >= MAX_MESSAGES) return null;
      const item = { id: crypto.randomUUID(), ...input, read: false, createdAt: new Date().toISOString() };
      data.messages.unshift(item);
      return item;
    });
    if (!saved) return res.status(503).json({ ok: false, message: "Libro degli ospiti pieno." });
    return res.json({ ok: true, message: { id: saved.id, createdAt: saved.createdAt } });
  });

  return router;
}
