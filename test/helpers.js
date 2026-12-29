import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import sharp from "sharp";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/index.js";

export const ADMIN = { username: "admin-test", password: "test-only-password-123" };

export async function startApp({ env = {}, limits, storage } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "wedding-test-"));
  const config = loadConfig({
    ADMIN_USER: ADMIN.username,
    ADMIN_PASS: ADMIN.password,
    DATA_FILE: path.join(dir, "data.json"),
    UPLOAD_DIR: path.join(dir, "uploads"),
    ...env,
  });
  const server = createApp(config, { limits, storage }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function request(url, { method = "GET", json, body, token, headers = {} } = {}) {
    const response = await fetch(new URL(url, base), {
      method,
      headers: {
        ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: json !== undefined ? JSON.stringify(json) : body,
    });
    const buffer = Buffer.from(await response.arrayBuffer());
    const isJson = response.headers.get("content-type")?.includes("application/json");
    return {
      status: response.status,
      headers: response.headers,
      buffer,
      data: isJson ? JSON.parse(buffer.toString("utf8")) : null,
    };
  }

  return {
    request,
    async login() {
      return (await request("/api/admin/login", { method: "POST", json: ADMIN })).data.token;
    },
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export const image = (format = "webp") =>
  sharp({ create: { width: 32, height: 32, channels: 3, background: "#887766" } })
    .withExif({ IFD0: { Copyright: "secret-metadata" } })
    .toFormat(format)
    .toBuffer();
