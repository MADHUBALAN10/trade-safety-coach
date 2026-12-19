// Catches the easy mistake of adding a file and forgetting to make it work offline.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const list = read("service-worker.js").match(/const FILES = \[([^\]]*)\]/)[1];
const saved = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);

test("every file the app uses is saved for offline use", () => {
  const inPage = [...read("index.html").matchAll(/(?:src|href)="([^"#]+)"/g)].map((m) => m[1]);
  const inCode = [...read("app.js").matchAll(/from "\.\/([^"]+)"/g)].map((m) => m[1]);
  const icons = JSON.parse(read("manifest.json")).icons.map((icon) => icon.src);
  for (const file of [...inPage, ...inCode, ...icons]) {
    assert.ok(saved.includes(file), `${file} is missing from FILES in service-worker.js`);
  }
});

test("every saved file exists, because one missing file breaks offline use completely", () => {
  for (const file of saved) assert.ok(existsSync(new URL(file, import.meta.url)), `${file} not found`);
});
