import crypto from "node:crypto";
import express, { Router } from "express";
import { answersInput } from "../validators/quiz.js";
import { ValidationError, body, personName } from "../validators/common.js";

const ATTEMPT_TTL_SECONDS = 7200;
const MAX_SUBMISSIONS = 2000;
const MAX_OPEN_ATTEMPTS = 5000;

const participantKey = (name) =>
  String(name).normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase("it-IT");
const hasPlayed = (submissions, name) =>
  submissions.some((item) => participantKey(item.name) === participantKey(name));

/** Quiz routes with server-timed attempts. */
export function quizRoutes({ config, store, signer, limiters }) {
  const router = Router();
  const alreadyPlayed = (res) =>
    res.status(409).json({ ok: false, message: "Hai già partecipato al quiz." });

  router.get("/status", (req, res) => {
    res.json({ ok: true, opensAt: config.quizOpensAt, open: Date.now() >= config.quizOpensAt });
  });

  router.use((req, res, next) => {
    if (Date.now() >= config.quizOpensAt) return next();
    return res.status(403).json({ ok: false, message: "Il quiz non è ancora disponibile." });
  });

  router.get("/questions", async (req, res) => {
    const { quiz } = await store.load();
    const questions = quiz.questions.map(({ id, intro, question, answers }) => ({ id, intro, question, answers }));
    res.json({ ok: true, questions });
  });

  const startTimes = new Map();
  // Timer manipulation: asking for a new ticket must not restart the clock of a participant.
  const firstStart = (name) => {
    const now = Date.now();
    const key = participantKey(name);
    const known = startTimes.get(key);
    if (known && now - known < ATTEMPT_TTL_SECONDS * 1000) return known;
    startTimes.delete(key);
    if (startTimes.size >= MAX_OPEN_ATTEMPTS) startTimes.delete(startTimes.keys().next().value);
    startTimes.set(key, now);
    return now;
  };

  // Elapsed time is measured from this signed server timestamp, never from client values.
  router.post("/start", limiters.quiz, async (req, res) => {
    const name = personName(body(req).name);
    if (hasPlayed((await store.load()).quiz.submissions, name)) return alreadyPlayed(res);
    const token = signer.sign("quiz-attempt", { name, startedAt: firstStart(name) }, ATTEMPT_TTL_SECONDS);
    return res.json({ ok: true, token });
  });

  const record = (name, build) =>
    store.mutate((data) => {
      const { submissions, questions } = data.quiz;
      if (hasPlayed(submissions, name) || submissions.length >= MAX_SUBMISSIONS) return null;
      const item = { id: crypto.randomUUID(), name, createdAt: new Date().toISOString(), ...build(questions) };
      submissions.unshift(item);
      return item;
    });

  const attempt = (token) => {
    const claim = signer.verify("quiz-attempt", token);
    if (!claim) throw new ValidationError("Tentativo quiz non valido o scaduto.");
    return claim;
  };

  router.post("/submit", limiters.quiz, async (req, res) => {
    const input = body(req);
    const { name, startedAt } = attempt(input.token);
    const answers = answersInput(input.answers);
    const elapsedMs = Date.now() - startedAt;
    const saved = await record(name, (questions) => {
      const correctAnswers = questions.filter((q) => answers.get(q.id) === q.correctIndex).length;
      return {
        correctAnswers,
        score: correctAnswers * 1000 - elapsedMs / 1000,
        total: questions.length,
        elapsedMs,
      };
    });
    if (!saved) return alreadyPlayed(res);
    const { score, correctAnswers, total, createdAt } = saved;
    return res.json({ ok: true, result: { score, correctAnswers, total, createdAt } });
  });

  // sendBeacon can only send "simple" content types, hence text/plain. The token blocks forged requests.
  router.post("/abandon", limiters.quiz, express.text({ type: "text/plain", limit: "4kb" }), async (req, res) => {
    if (typeof req.body === "string") {
      try {
        req.body = JSON.parse(req.body);
      } catch {
        throw new ValidationError("Richiesta non valida.");
      }
    }
    const { name } = attempt(body(req).token);
    const saved = await record(name, () => ({
      score: 0,
      correctAnswers: 0,
      total: 0,
      elapsedMs: ATTEMPT_TTL_SECONDS * 1000,
    }));
    res.json({ ok: true, recorded: Boolean(saved) });
  });

  return router;
}

/** Orders submissions into the public leaderboard. */
export function leaderboard(submissions) {
  return [...submissions]
    .sort(
      (a, b) =>
        b.correctAnswers - a.correctAnswers ||
        a.elapsedMs - b.elapsedMs ||
        a.createdAt.localeCompare(b.createdAt),
    )
    .map((item, index) => ({ ...item, position: index + 1 }));
}
