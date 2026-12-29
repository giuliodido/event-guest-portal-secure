import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import sharp from "sharp";
import { loadConfig } from "../src/config/index.js";
import { createR2Client, createR2Service } from "../src/services/r2Service.js";
import { image, startApp } from "./helpers.js";

describe("photo upload flow (local storage)", () => {
  let app;
  let token;
  before(async () => {
    app = await startApp();
    token = await app.login();
  });
  after(() => app.close());

  const presign = (overrides = {}) =>
    app.request("/api/photos/presign", {
      method: "POST",
      json: { uploaderName: "Maria", fileName: "festa.jpg", type: "image/webp", size: 100, ...overrides },
    });
  const put = (url, body, type = "image/webp") =>
    app.request(url, { method: "PUT", body, headers: { "Content-Type": type } });
  const confirm = (ticket, originalName = "festa.webp") =>
    app.request("/api/photos/confirm", { method: "POST", json: { ticket, originalName } });

  test("presign rejects disallowed types, extensions, sizes and names", async () => {
    const cases = [
      { type: "image/svg+xml" },
      { type: "text/html" },
      { type: "image/png" },
      { fileName: "shell.php" },
      { fileName: "page.html" },
      { size: 0 },
      { size: 9 * 1024 * 1024 },
      { size: "100" },
      { uploaderName: "<b>x</b>" },
    ];
    for (const item of cases) assert.equal((await presign(item)).status, 400, JSON.stringify(item));
  });

  test("uploads, sanitizes, lists, downloads and deletes a photo", async () => {
    const original = await image("webp");
    assert.ok(original.includes("secret-metadata"));
    const { data } = await presign({ size: original.length, fileName: "../../etc/passwd.jpg" });
    assert.equal((await put(data.uploadUrl, original)).status, 201);
    const done = await confirm(data.ticket, "../../Foto <x>.webp");
    assert.equal(done.status, 200);
    assert.match(done.data.photo.key, /^photos\/\d{13}-[0-9a-f-]{36}\.webp$/);
    assert.equal(done.data.photo.originalName, "Foto-x.jpg");

    const list = await app.request("/api/photos?limit=20");
    assert.equal(list.data.total, 1);
    const stored = await app.request(list.data.photos[0].url);
    assert.equal(stored.status, 200);
    assert.ok(!stored.buffer.includes("secret-metadata"));

    const download = await app.request(list.data.photos[0].downloadUrl);
    assert.equal((await sharp(download.buffer).metadata()).format, "jpeg");
    assert.match(download.headers.get("content-disposition"), /^attachment/);

    const removed = await app.request("/api/admin/photos", { method: "DELETE", token, json: { keys: [done.data.photo.key] } });
    assert.equal(removed.data.deleted, 1);
    assert.equal((await app.request(list.data.photos[0].url)).status, 404);
  });

  test("rejects a PUT that differs from the signed type or size", async () => {
    const webp = await image("webp");
    const { data } = await presign({ size: webp.length });
    assert.equal((await put(data.uploadUrl, webp, "text/html")).status, 400);
    assert.equal((await put(data.uploadUrl, Buffer.concat([webp, Buffer.from("x")]))).status, 400);
    const html = Buffer.alloc(webp.length, "<script>");
    assert.equal((await put(data.uploadUrl, html)).status, 400);
    assert.equal((await put(data.uploadUrl, webp)).status, 201);
    assert.equal((await put(data.uploadUrl, webp)).status, 409);
  });

  test("a fake image with valid magic bytes is deleted at confirmation", async () => {
    const fake = Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBP"), Buffer.from("<script>alert(1)</script>")]);
    const { data } = await presign({ size: fake.length });
    assert.equal((await put(data.uploadUrl, fake)).status, 201);
    assert.equal((await confirm(data.ticket)).status, 400);
    assert.equal((await confirm(data.ticket)).status, 400);
  });

  test("forged or tampered URLs and tickets are refused", async () => {
    assert.equal((await put("/api/storage/upload?token=abc.def", "x")).status, 403);
    assert.equal((await app.request("/api/storage/object?token=abc.def")).status, 403);
    assert.equal((await confirm("abc.def")).status, 400);
    const { data } = await presign();
    // An upload ticket must not work as a storage URL token.
    assert.equal((await app.request(`/api/storage/object?token=${data.ticket}`)).status, 403);
  });

  test("download and delete refuse keys outside the photo prefix", async () => {
    for (const key of ["site-data/data.json", "photos/../data.json", "incoming/x.webp", ""]) {
      const res = await app.request(`/api/photos/download?key=${encodeURIComponent(key)}`);
      assert.equal(res.status, 400, key);
      const del = await app.request("/api/admin/photos", { method: "DELETE", token, json: { keys: [key] } });
      assert.equal(del.status, 400, key);
    }
  });

  test("invalid list filters are rejected", async () => {
    assert.equal((await app.request("/api/photos?date=yesterday")).status, 400);
    assert.equal((await app.request("/api/photos?time=25:00")).status, 400);
  });
});

describe("R2 presigned URLs (offline signing)", () => {
  const config = loadConfig({
    R2_ACCOUNT_ID: "account",
    R2_ACCESS_KEY_ID: "test-key",
    R2_SECRET_ACCESS_KEY: "test-secret",
    R2_BUCKET: "bucket",
  });
  const r2 = createR2Service(config);
  const key = "incoming/1700000000000-00000000-0000-0000-0000-000000000000.webp";

  test("upload URL binds type and length with a short TTL", async () => {
    const url = new URL(await r2.presignUpload(key, "image/webp", 1234));
    assert.equal(url.origin, r2.origin);
    assert.equal(url.pathname, `/bucket/${key}`);
    assert.equal(url.searchParams.get("X-Amz-SignedHeaders"), "content-length;content-type;host");
    assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
    assert.ok(![...url.searchParams.keys()].some((name) => name.includes("checksum-crc")));
  });

  test("read URL expires and TTL is capped", async () => {
    const url = new URL(await r2.presignRead(key));
    assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
    assert.equal(loadConfig({ READ_URL_TTL_SECONDS: "999999" }).readUrlTtl, 900);
  });

  test("oversized objects are rejected before download", async () => {
    const sent = [];
    const client = createR2Client(config.r2);
    client.send = async (command) => {
      sent.push(command.constructor.name);
      return { ContentLength: 10_000 };
    };
    assert.equal(await createR2Service(config, client).read(key, 100), null);
    assert.deepEqual(sent, ["HeadObjectCommand"]);
  });
});
