import crypto from "node:crypto";
import { Router } from "express";
import { bearerToken, requireAdmin } from "../middleware/requireAdmin.js";
import { constantTimeEqual } from "../services/signer.js";
import { isStorageKey } from "../services/storageKeys.js";
import { ValidationError, array, body } from "../validators/common.js";
import { questionInput } from "../validators/quiz.js";
import { createPhotoPresenter } from "./photos.js";
import { leaderboard } from "./quiz.js";

/** Admin login, logout and content management routes. */
export function adminRoutes({ config, storage, store, sessions, limiters }) {
  const router = Router();
  const present = createPhotoPresenter(storage);
  const notFound = (res, message) => res.status(404).json({ ok: false, message });

  router.post("/login", limiters.login, (req, res) => {
    if (!config.admin.enabled) {
      return res.status(503).json({ ok: false, message: "Area riservata non configurata." });
    }
    const { username, password } = body(req);
    if (typeof username !== "string" || typeof password !== "string" || password.length > 128) {
      throw new ValidationError("Credenziali non valide.");
    }
    // Both comparisons always run: no early exit that reveals a valid username.
    const userOk = constantTimeEqual(username, config.admin.user);
    const passOk = constantTimeEqual(password, config.admin.password);
    if (!(userOk & passOk)) {
      console.warn(`[auth] failed admin login from ${req.ip}`);
      return res.status(401).json({ ok: false, message: "Credenziali non corrette." });
    }
    res.set("Cache-Control", "no-store");
    return res.json({ ok: true, token: sessions.create() });
  });

  router.use(requireAdmin(config, sessions));

  router.post("/logout", (req, res) => {
    sessions.revoke(bearerToken(req));
    res.json({ ok: true });
  });

  router.get("/dashboard", async (req, res) => {
    const data = await store.load();
    res.json({
      ok: true,
      stats: {
        photos: data.photos.length,
        messages: data.messages.length,
        unreadMessages: data.messages.filter((message) => !message.read).length,
        quizQuestions: data.quiz.questions.length,
        quizSubmissions: data.quiz.submissions.length,
        storage: storage.kind,
      },
    });
  });

  router.get("/photos", async (req, res) => {
    const photos = await Promise.all((await store.load()).photos.map(present));
    res.json({ ok: true, photos });
  });

  router.delete("/photos", async (req, res) => {
    const keys = array(body(req).keys, "foto", { min: 1, max: 1000 });
    if (!keys.every((key) => isStorageKey(key, "photos"))) throw new ValidationError("Chiave foto non valida.");
    const failedKeys = await storage.remove(keys);
    const deleted = keys.filter((key) => !failedKeys.includes(key));
    if (!deleted.length) return res.status(502).json({ ok: false, message: "Eliminazione non riuscita." });
    const remaining = await store.mutate((data) => {
      data.photos = data.photos.filter((photo) => !deleted.includes(photo.key));
      return data.photos.length;
    });
    return res.json({
      ok: true,
      deleted: deleted.length,
      remaining,
      failed: failedKeys.length,
      ...(failedKeys.length ? { message: "Alcune foto non sono state eliminate." } : {}),
    });
  });

  router.get("/messages", async (req, res) => {
    const { messages } = await store.load();
    const type = ["contact", "guestbook"].includes(req.query.type) ? req.query.type : "";
    res.json({ ok: true, messages: type ? messages.filter((m) => m.type === type) : messages });
  });

  router.patch("/messages/:id/read", async (req, res) => {
    const { read } = body(req);
    if (typeof read !== "boolean") throw new ValidationError("Campo non valido: read.");
    const updated = await store.mutate((data) => {
      const item = data.messages.find((message) => message.id === req.params.id);
      if (item) item.read = read;
      return item;
    });
    return updated ? res.json({ ok: true, message: updated }) : notFound(res, "Messaggio non trovato.");
  });

  const removeById = (select, message) => async (req, res) => {
    const removed = await store.mutate((data) => {
      const list = select(data);
      const index = list.findIndex((item) => item.id === req.params.id);
      if (index >= 0) list.splice(index, 1);
      return index >= 0;
    });
    return removed ? res.json({ ok: true, removed: true }) : notFound(res, message);
  };

  router.delete("/messages/:id", removeById((d) => d.messages, "Messaggio non trovato."));
  router.delete("/quiz/submissions/:id", removeById((d) => d.quiz.submissions, "Partecipante non trovato."));
  router.delete("/quiz/questions/:id", removeById((d) => d.quiz.questions, "Domanda non trovata."));

  router.get("/quiz", async (req, res) => {
    const { quiz } = await store.load();
    res.json({ ok: true, ...quiz, leaderboard: leaderboard(quiz.submissions) });
  });

  router.post("/quiz/questions", async (req, res) => {
    const input = questionInput(req);
    const question = await store.mutate((data) => {
      if (data.quiz.questions.length >= 100) throw new ValidationError("Troppe domande.");
      const item = { id: crypto.randomUUID(), ...input };
      data.quiz.questions.push(item);
      return item;
    });
    res.json({ ok: true, question });
  });

  router.put("/quiz/questions/order", async (req, res) => {
    const ids = array(body(req).ids, "ordine", { max: 100 });
    const questions = await store.mutate((data) => {
      const byId = new Map(data.quiz.questions.map((q) => [q.id, q]));
      const valid = ids.length === byId.size && new Set(ids).size === ids.length && ids.every((id) => byId.has(id));
      if (!valid) throw new ValidationError("Ordine delle domande non valido.");
      data.quiz.questions = ids.map((id) => byId.get(id));
      return data.quiz.questions;
    });
    res.json({ ok: true, questions });
  });

  router.put("/quiz/questions/:id", async (req, res) => {
    const { intro, ...input } = questionInput(req);
    const updated = await store.mutate((data) => {
      const item = data.quiz.questions.find((q) => q.id === req.params.id);
      // The admin form has no intro field: keep the stored one unless a new one is sent.
      if (item) Object.assign(item, input, intro ? { intro } : {});
      return item;
    });
    return updated ? res.json({ ok: true, question: updated }) : notFound(res, "Domanda non trovata.");
  });

  return router;
}
