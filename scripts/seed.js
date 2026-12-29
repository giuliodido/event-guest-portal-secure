import "dotenv/config";
import crypto from "node:crypto";
import path from "node:path";
import { access, mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { loadConfig } from "../src/config/index.js";

const config = loadConfig({ ...process.env, NODE_ENV: "development" });
const force = process.argv.includes("--force");

if (!force && (await access(config.dataFile).then(() => true, () => false))) {
  console.log("Data file already present, nothing changed. Use --force to overwrite.");
  process.exit(0);
}

const guests = ["Ospite Demo", "Elena Prova", "Davide Esempio", "Sara Test"];
const at = (minutes) => new Date(Date.UTC(2030, 5, 15, 11, minutes)).toISOString();

const photos = [];
for (const [index, color] of ["#b9a17e", "#8f9f8a", "#c48f7a", "#7d8ca3"].entries()) {
  const key = `photos/${Date.parse(at(index))}-${crypto.randomUUID()}.webp`;
  const file = path.join(config.uploadDir, ...key.split("/"));
  await mkdir(path.dirname(file), { recursive: true });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect width="900" height="900" fill="${color}"/><circle cx="${260 + index * 120}" cy="380" r="190" fill="#ffffff" opacity="0.35"/><rect y="640" width="900" height="260" fill="#000000" opacity="0.15"/></svg>`;
  await sharp(Buffer.from(svg)).webp().toFile(file);
  if (!config.r2) {
    photos.push({
      id: crypto.randomUUID(),
      key,
      uploaderName: guests[index],
      originalName: `demo-${index + 1}.jpg`,
      size: 0,
      type: "image/webp",
      createdAt: at(index * 7),
    });
  }
}

const messages = [
  "Auguri di cuore, ci vediamo in pista.",
  "Che bella giornata, grazie per l'invito.",
  "Tanti auguri da tutta la famiglia.",
].map((message, index) => ({
  id: crypto.randomUUID(),
  name: guests[index],
  email: `ospite${index + 1}@example.com`,
  message,
  type: "guestbook",
  read: index === 2,
  createdAt: at(30 + index),
}));

const questions = [
  ["Dove si sono conosciuti Alice e Marco?", ["In treno", "A un corso di cucina", "In biblioteca", "A un concerto"], 1],
  ["Qual è la meta del viaggio di nozze?", ["Islanda", "Giappone", "Portogallo", "Canada"], 0],
  ["Chi dei due cucina meglio?", ["Alice", "Marco", "Nessuno dei due"], 0],
].map(([question, answers, correctIndex]) => ({ id: crypto.randomUUID(), question, answers, correctIndex }));

const submissions = [
  ["Elena Prova", 3, 42_000],
  ["Davide Esempio", 2, 35_000],
].map(([name, correctAnswers, elapsedMs]) => ({
  id: crypto.randomUUID(),
  name,
  correctAnswers,
  score: correctAnswers * 1000 - elapsedMs / 1000,
  total: questions.length,
  elapsedMs,
  createdAt: at(60),
}));

await mkdir(path.dirname(config.dataFile), { recursive: true });
await writeFile(config.dataFile, JSON.stringify({ photos, messages, quiz: { questions, submissions } }, null, 2));
console.log(`Seeded ${photos.length} photos, ${messages.length} messages, ${questions.length} questions.`);
