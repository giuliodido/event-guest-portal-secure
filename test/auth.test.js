import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { loadConfig } from "../src/config/index.js";
import { createSessionService } from "../src/services/sessionService.js";
import { ADMIN, startApp } from "./helpers.js";

describe("admin authentication", () => {
  let app;
  before(async () => (app = await startApp()));
  after(() => app.close());

  const routes = [
    ["GET", "/api/admin/dashboard"],
    ["GET", "/api/admin/photos"],
    ["DELETE", "/api/admin/photos"],
    ["GET", "/api/admin/messages"],
    ["PATCH", "/api/admin/messages/x/read"],
    ["DELETE", "/api/admin/messages/x"],
    ["GET", "/api/admin/quiz"],
    ["POST", "/api/admin/quiz/questions"],
    ["PUT", "/api/admin/quiz/questions/order"],
    ["PUT", "/api/admin/quiz/questions/x"],
    ["DELETE", "/api/admin/quiz/questions/x"],
    ["DELETE", "/api/admin/quiz/submissions/x"],
  ];

  test("every admin route rejects missing and forged tokens", async () => {
    for (const [method, url] of routes) {
      assert.equal((await app.request(url, { method })).status, 401, `${method} ${url}`);
      assert.equal((await app.request(url, { method, token: "a".repeat(43) })).status, 401, `${method} ${url}`);
    }
  });

  test("wrong credentials and non-string types are rejected", async () => {
    const login = (json) => app.request("/api/admin/login", { method: "POST", json });
    assert.equal((await login({ ...ADMIN, password: "wrong" })).status, 401);
    assert.equal((await login({ ...ADMIN, username: "wrong" })).status, 401);
    assert.equal((await login({ username: [ADMIN.username], password: ADMIN.password })).status, 400);
    assert.equal((await login({})).status, 400);
  });

  test("tokens are random per login and revoked on logout", async () => {
    const first = await app.login();
    const second = await app.login();
    assert.notEqual(first, second);
    assert.equal((await app.request("/api/admin/dashboard", { token: first })).status, 200);
    await app.request("/api/admin/logout", { method: "POST", token: first });
    assert.equal((await app.request("/api/admin/dashboard", { token: first })).status, 401);
    assert.equal((await app.request("/api/admin/dashboard", { token: second })).status, 200);
  });

  test("sessions expire", () => {
    let time = 0;
    const sessions = createSessionService(1000, () => time);
    const token = sessions.create();
    assert.equal(sessions.isValid(token), true);
    time = 1001;
    assert.equal(sessions.isValid(token), false);
  });
});

describe("admin configuration", () => {
  test("weak or short passwords disable the admin area", async () => {
    const app = await startApp({ env: { ADMIN_PASS: "short" } });
    const res = await app.request("/api/admin/login", { method: "POST", json: ADMIN });
    assert.equal(res.status, 503);
    await app.close();
  });

  test("production refuses to start without R2", () => {
    assert.throws(() => loadConfig({ NODE_ENV: "production" }), /R2 variables missing/);
  });
});

describe("rate limiting", () => {
  test("login is throttled after repeated failures", async () => {
    const app = await startApp({ limits: { login: { limit: 3 } } });
    const attempt = () =>
      app.request("/api/admin/login", { method: "POST", json: { ...ADMIN, password: "wrong" } });
    for (let i = 0; i < 3; i += 1) assert.equal((await attempt()).status, 401);
    assert.equal((await attempt()).status, 429);
    await app.close();
  });

  test("a spoofed X-Forwarded-For does not reset the counter", async () => {
    const app = await startApp({ limits: { global: { limit: 2 } } });
    const get = (ip) => app.request("/api/health", { headers: { "X-Forwarded-For": ip } });
    await get("10.0.0.1");
    await get("10.0.0.2");
    assert.equal((await get("10.0.0.3")).status, 429);
    await app.close();
  });
});
