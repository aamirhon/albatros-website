"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");

// Survey answers written by the public site. Must resolve the same folder as
// src/lib/anketaStore.ts in the site. The panel never rewrites the answers
// file (the site appends to it); deletions are a separate list of ids.
function dataDir() {
  return path.resolve(process.env.ANKETA_DATA_DIR || path.join(os.homedir(), "albatros-data"));
}

const answersPath = () => path.join(dataDir(), "anketa-answers.jsonl");
const deletedPath = () => path.join(dataDir(), "anketa-deleted.json");

function readLines() {
  try {
    return fs.readFileSync(answersPath(), "utf8").split("\n");
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

function readResponses() {
  const out = [];
  readLines().forEach((line, i) => {
    if (!line.trim()) return;
    try {
      const r = JSON.parse(line);
      if (!r || typeof r.id !== "string" || isNaN(Date.parse(r.ts)) || !r.answers || typeof r.answers !== "object") {
        throw new Error("нет обязательных полей");
      }
      out.push(r);
    } catch (err) {
      console.warn(`[anketa] строка ${i + 1} пропущена: ${err.message}`);
    }
  });
  return out;
}

function readDeleted() {
  try {
    const ids = JSON.parse(fs.readFileSync(deletedPath(), "utf8"));
    return new Set(Array.isArray(ids) ? ids : []);
  } catch (err) {
    if (err.code !== "ENOENT") console.warn(`[anketa] список удалённых не читается: ${err.message}`);
    return new Set();
  }
}

// Synchronous read-modify-write: one panel process, so no two calls interleave.
function addDeleted(id) {
  const ids = readDeleted();
  // A broken list must not be silently overwritten with a shorter one.
  if (!ids.size && fs.existsSync(deletedPath())) JSON.parse(fs.readFileSync(deletedPath(), "utf8"));
  ids.add(id);
  fs.mkdirSync(dataDir(), { recursive: true, mode: 0o700 });
  const tmp = `${deletedPath()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify([...ids]) + "\n", { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, deletedPath());
}

module.exports = { dataDir, readResponses, readDeleted, addDeleted };
