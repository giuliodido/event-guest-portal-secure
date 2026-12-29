import path from "node:path";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";

/** Fills missing collections of the stored document. */
export function normalizeData(parsed = {}) {
  const list = (value) => (Array.isArray(value) ? value : []);
  return {
    photos: list(parsed.photos),
    messages: list(parsed.messages),
    quiz: { questions: list(parsed.quiz?.questions), submissions: list(parsed.quiz?.submissions) },
  };
}

/** Single JSON document with writes serialized in process. Run one instance only. */
export function createDataStore(config, storage) {
  const remote = storage.kind === "r2";
  let cache = null;
  let queue = Promise.resolve();

  async function readLocal() {
    try {
      return normalizeData(JSON.parse(await readFile(config.dataFile, "utf8")));
    } catch (error) {
      if (error.code === "ENOENT") return normalizeData();
      throw error;
    }
  }

  async function persist(data) {
    const body = JSON.stringify(data, null, 2);
    if (remote) {
      await storage.write(config.r2.dataKey, body, "application/json");
    } else {
      await mkdir(path.dirname(config.dataFile), { recursive: true });
      await writeFile(`${config.dataFile}.tmp`, body, "utf8");
      await rename(`${config.dataFile}.tmp`, config.dataFile);
    }
    cache = data;
  }

  async function load() {
    if (cache) return cache;
    if (!remote) return (cache = await readLocal());
    // Only a confirmed missing object may be initialized; read errors propagate.
    const stored = await storage.read(config.r2.dataKey);
    if (stored) return (cache = normalizeData(JSON.parse(stored.toString("utf8"))));
    await persist(await readLocal());
    return cache;
  }

  return {
    load,
    // The mutator works on a copy: a failed write leaves the cache untouched.
    mutate(mutator) {
      const run = queue.then(async () => {
        const draft = structuredClone(await load());
        const result = await mutator(draft);
        await persist(draft);
        return result;
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
}
