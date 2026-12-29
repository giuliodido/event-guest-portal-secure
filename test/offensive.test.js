import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import sharp from "sharp";
import { loadConfig } from "../src/config/index.js";
import { startApp } from "./helpers.js";

const post = (app, url, json, extra = {}) => app.request(url, { method: "POST", json, ...extra });

describe("Offensive scenarios", () => {
  let app;
  before(async () => {
    app = await startApp({ limits: { login: { limit: 3 } } });
  });
  after(() => app.close());

  async function upload(bytes, type = "image/jpeg") {
    const presign = await post(app, "/api/photos/presign", {
      uploaderName: "Ospite Demo",
      fileName: "a.jpg",
      type,
      size: bytes.length,
    });
    await app.request(presign.data.uploadUrl, { method: "PUT", body: bytes, headers: { "Content-Type": type } });
    return post(app, "/api/photos/confirm", { ticket: presign.data.ticket, originalName: "../../etc/passwd.jpg" });
  }

  it("drops GPS metadata and appended polyglot payloads", async () => {
    const jpeg = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#445566" } })
      .withExif({ IFD0: { Copyright: "gps-canary" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "41/1 53/1 0/1" } })
      .jpeg()
      .toBuffer();
    const confirmed = await upload(Buffer.concat([jpeg, Buffer.from("<?php system($_GET['c']); ?>")]));
    assert.equal(confirmed.status, 200);
    assert.doesNotMatch(confirmed.data.photo.originalName, /[/\\]|\.\./);
    const served = (await app.request(confirmed.data.photo.url)).buffer;
    assert.equal((await sharp(served).metadata()).exif, undefined);
    assert.equal(served.includes("<?php"), false);
    assert.equal(served.includes("gps-canary"), false);
  });

  it("does not restart the quiz clock when a new ticket is requested", async () => {
    const startedAt = async () => {
      const { data } = await post(app, "/api/quiz/start", { name: "Timer Prova" });
      return JSON.parse(Buffer.from(data.token.split(".")[0], "base64url")).startedAt;
    };
    const first = await startedAt();
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(await startedAt(), first);
  });

  it("rejects a quiz ticket with a rewritten start time", async () => {
    const { data } = await post(app, "/api/quiz/start", { name: "Forger Prova" });
    const [payload, mac] = data.token.split(".");
    const forged = { ...JSON.parse(Buffer.from(payload, "base64url")), startedAt: Date.now() };
    const token = `${Buffer.from(JSON.stringify(forged)).toString("base64url")}.${mac}`;
    assert.equal((await post(app, "/api/quiz/submit", { token, answers: [] })).status, 400);
  });

  it("ignores duplicated query parameters", async () => {
    assert.equal((await app.request("/api/photos?search=a&search=b&page=1&page=9")).status, 200);
    assert.equal((await app.request("/api/photos/download?key=a&key=b")).status, 400);
    assert.equal((await app.request("/api/storage/object?token=a&token=b")).status, 403);
  });

  it("blocks the admin API without a session", async () => {
    for (const url of ["/api/admin/dashboard", "/api/admin/messages", "/api/admin/quiz", "/API/ADMIN/photos"]) {
      assert.equal((await app.request(url)).status, 401, url);
      assert.equal((await app.request(url, { token: "forged" })).status, 401, url);
    }
  });

  it("limits login even when the client spoofs X-Forwarded-For", async () => {
    const statuses = [];
    for (let i = 0; i < 5; i += 1) {
      const attempt = await post(app, "/api/admin/login", { username: "x", password: "y" }, {
        headers: { "X-Forwarded-For": `203.0.113.${i}` },
      });
      statuses.push(attempt.status);
    }
    assert.deepEqual(statuses, [401, 401, 401, 429, 429]);
  });

  it("refuses a short signing secret", () => {
    assert.throws(() => loadConfig({ SIGNING_SECRET: "short" }), /at least 32/);
  });
});
