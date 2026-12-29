import path from "node:path";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { isStorageKey } from "./storageKeys.js";

/** Development stand-in for R2 with the same contract and HMAC signed URLs. */
export function createLocalStorageService(config, signer) {
  const resolve = (key) => {
    if (!isStorageKey(key, "incoming") && !isStorageKey(key, "photos")) {
      throw new Error("Invalid storage key");
    }
    return path.join(config.uploadDir, ...key.split("/"));
  };

  return {
    kind: "local",
    origin: null,

    async presignUpload(key, type, size) {
      const token = signer.sign("local-put", { key, type, size }, config.uploadUrlTtl);
      return `/api/storage/upload?token=${token}`;
    },

    async presignRead(key) {
      const token = signer.sign("local-get", { key }, config.readUrlTtl);
      return `/api/storage/object?token=${token}`;
    },

    async read(key, maxBytes = Infinity) {
      try {
        const file = resolve(key);
        if ((await stat(file)).size > maxBytes) return null;
        return await readFile(file);
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    },

    async write(key, body, _type, { exclusive = false } = {}) {
      const file = resolve(key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, body, { flag: exclusive ? "wx" : "w" });
    },

    async remove(keys) {
      await Promise.all(keys.map((key) => rm(resolve(key), { force: true })));
      return [];
    },
  };
}
