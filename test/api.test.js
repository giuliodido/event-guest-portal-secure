import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { startApp } from "./helpers.js";

describe("HTTP hardening", () => {
  let app;
  before(async () => (app = await startApp({ env: { CORS_ORIGIN: "https://allowed.example" } })));
  after(() => app.close());

  test("security headers are set on pages and API", async () => {
    for (const url of ["/", "/api/health"]) {
      const { headers } = await app.request(url);
      const csp = headers.get("content-security-policy");
      assert.match(csp, /script-src 'self'(;|$)/);
      assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
      assert.match(csp, /frame-ancestors 'none'/);
      assert.equal(headers.get("x-content-type-options"), "nosniff");
      assert.equal(headers.get("x-powered-by"), null);
    }
  });

  test("health does not disclose configuration", async () => {
    assert.deepEqual((await app.request("/api/health")).data, { ok: true, status: "online" });
  });

  test("CORS is limited to the allowlist, without credentials", async () => {
    const from = (origin) => app.request("/api/health", { headers: { Origin: origin } });
    const good = await from("https://allowed.example");
    assert.equal(good.headers.get("access-control-allow-origin"), "https://allowed.example");
    assert.equal(good.headers.get("access-control-allow-credentials"), null);
    assert.equal((await from("https://evil.example")).headers.get("access-control-allow-origin"), null);
  });

  test("malformed and oversized bodies get generic errors", async () => {
    const headers = { "Content-Type": "application/json" };
    const bad = await app.request("/api/messages", { method: "POST", body: "{oops", headers });
    assert.equal(bad.status, 400);
    assert.deepEqual(Object.keys(bad.data), ["ok", "message"]);
    const big = await app.request("/api/messages", { method: "POST", json: { message: "a".repeat(40_000) } });
    assert.equal(big.status, 413);
  });

  test("unknown API routes and path traversal return 404", async () => {
    assert.equal((await app.request("/api/nope")).status, 404);
    assert.equal((await app.request("/..%2f..%2fpackage.json")).status, 404);
  });
});

describe("guestbook", () => {
  let app;
  let token;
  before(async () => {
    app = await startApp();
    token = await app.login();
  });
  after(() => app.close());

  const post = (json) => app.request("/api/messages", { method: "POST", json });

  test("stores a message visible only to the admin", async () => {
    const res = await post({ name: "Zoë D'Amico", message: "Auguri <3", email: "zoe@example.com" });
    assert.equal(res.status, 200);
    assert.equal(res.data.message.email, undefined);
    const list = await app.request("/api/admin/messages", { token });
    assert.equal(list.data.messages[0].message, "Auguri <3");
    const id = list.data.messages[0].id;
    const patch = await app.request(`/api/admin/messages/${id}/read`, { method: "PATCH", json: { read: true }, token });
    assert.equal(patch.data.message.read, true);
    assert.equal((await app.request(`/api/admin/messages/${id}`, { method: "DELETE", token })).status, 200);
  });

  test("rejects XSS payloads, wrong types and oversized fields", async () => {
    const payloads = [
      { name: "<script>alert(1)</script>", message: "x" },
      { name: "a", message: "<img src=x onerror=alert(1)>" },
      { name: "a", message: "</textarea><svg/onload=alert(1)>" },
      { name: "a", message: "x", email: "\"><iframe src=//evil.example>" },
      { name: { $ne: null }, message: "x" },
      { name: "a", message: ["x"] },
      { name: "a", message: "x".repeat(1201) },
      { name: "a\u202Eb", message: "x" },
      { name: "a", message: "   " },
      {},
    ];
    for (const payload of payloads) {
      assert.equal((await post(payload)).status, 400, JSON.stringify(payload).slice(0, 80));
    }
    assert.equal((await app.request("/api/admin/messages", { token })).data.messages.length, 0);
  });
});

describe("quiz", () => {
  let app;
  let token;
  let questions;
  before(async () => {
    app = await startApp();
    token = await app.login();
    for (const correctIndex of [0, 1]) {
      await app.request("/api/admin/quiz/questions", {
        method: "POST",
        token,
        json: { question: `Domanda ${correctIndex}`, answers: ["si", "no"], correctIndex },
      });
    }
    questions = (await app.request("/api/quiz/questions")).data.questions;
  });
  after(() => app.close());

  const start = (name) => app.request("/api/quiz/start", { method: "POST", json: { name } });

  test("never exposes the correct answers", () => {
    assert.equal(questions.length, 2);
    assert.ok(questions.every((q) => !("correctIndex" in q)));
  });

  test("scores on the server and ignores client timing", async () => {
    const attempt = (await start("Luca")).data.token;
    const answers = questions.map((q, i) => ({ questionId: q.id, answerIndex: i }));
    const res = await app.request("/api/quiz/submit", {
      method: "POST",
      json: { token: attempt, answers, elapsedMs: 0, score: 999999 },
    });
    assert.equal(res.data.result.correctAnswers, 2);
    assert.ok(res.data.result.score <= 2000);
    assert.equal((await start("  LUCA ")).status, 409);
    const replay = await app.request("/api/quiz/submit", { method: "POST", json: { token: attempt, answers } });
    assert.equal(replay.status, 409);
  });

  test("submit and abandon require a genuine attempt token", async () => {
    const forged = Buffer.from(JSON.stringify({ name: "Vittima", startedAt: 0, exp: 9e15 })).toString("base64url");
    for (const bad of [undefined, "abc", `${forged}.AAAA`]) {
      const submit = await app.request("/api/quiz/submit", { method: "POST", json: { token: bad, answers: [] } });
      assert.equal(submit.status, 400);
    }
    const abandon = await app.request("/api/quiz/abandon", {
      method: "POST",
      body: JSON.stringify({ name: "Vittima" }),
      headers: { "Content-Type": "text/plain" },
    });
    assert.equal(abandon.status, 400);
    assert.equal((await start("Vittima")).status, 200);
  });

  test("abandon via text/plain records a zero", async () => {
    const attempt = (await start("Marta")).data.token;
    const res = await app.request("/api/quiz/abandon", {
      method: "POST",
      body: JSON.stringify({ token: attempt }),
      headers: { "Content-Type": "text/plain" },
    });
    assert.equal(res.data.recorded, true);
  });

  test("admin edits, reorders and deletes questions; invalid input is 400", async () => {
    const ids = questions.map((q) => q.id).reverse();
    const reorder = await app.request("/api/admin/quiz/questions/order", { method: "PUT", token, json: { ids } });
    assert.equal(reorder.data.questions[0].id, ids[0]);
    const bad = await app.request("/api/admin/quiz/questions/order", { method: "PUT", token, json: { ids: [ids[0]] } });
    assert.equal(bad.status, 400);
    const invalid = await app.request(`/api/admin/quiz/questions/${ids[0]}`, {
      method: "PUT",
      token,
      json: { question: "x", answers: ["solo"], correctIndex: 0 },
    });
    assert.equal(invalid.status, 400);
    const removed = await app.request(`/api/admin/quiz/questions/${ids[0]}`, { method: "DELETE", token });
    assert.equal(removed.status, 200);
  });

  test("the quiz stays locked before the opening date", async () => {
    const locked = await startApp({ env: { QUIZ_OPENS_AT: "2999-01-01T00:00:00Z" } });
    assert.equal((await locked.request("/api/quiz/questions")).status, 403);
    assert.equal((await locked.request("/api/quiz/status")).data.open, false);
    await locked.close();
  });
});
