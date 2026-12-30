"use strict";
// Survey logic of the public site: src/lib/anketa.ts and POST /api/anketa,
// loaded from the TypeScript sources. Needs the site's node_modules. Run: npm test
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");
const ts = require("typescript");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "anketa-site-test-"));
process.env.ANKETA_DATA_DIR = tmp;
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));

// Just enough of the site's TypeScript setup: .ts files and the "@/" alias.
const SRC = path.join(__dirname, "..", "..", "..", "src");
Module._extensions[".ts"] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  module._compile(outputText, filename);
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return resolve.call(this, request.startsWith("@/") ? path.join(SRC, request.slice(2)) : request, ...rest);
};

const lib = require(path.join(SRC, "lib", "anketa.ts"));
const { POST } = require(path.join(SRC, "app", "api", "anketa", "route.ts"));

const range = (letter, n) => Array.from({ length: n }, (_, i) => `${letter}${i + 1}`);
const LAB = range("З", 8);
const APT = range("А", 9);
const ACC = range("Б", 6);
const HEAD = range("Р", 6);
const COMMON = range("О", 3);
const FOLLOW_UP = ["А1", "А2", "А3", "А5", "А6", "А8"];
const ids = (roles, orders) => lib.questionsFor(roles, orders).map((q) => q.id);

// Every non-empty combination of the four roles.
const ALL = ["lab", "orders", "accountant", "head"];
const COMBOS = Array.from({ length: 15 }, (_, m) => ALL.filter((_, i) => (m + 1) & (1 << i)));

test("questions for every combination of roles, always in the same order", () => {
  for (const roles of COMBOS) {
    for (const orders of [undefined, 0, 1]) {
      const has = (r) => roles.includes(r);
      const expected = [
        ...(has("lab") ? LAB : []),
        // the lab head without the pharmacist is asked about ordering
        ...(has("lab") && !has("orders") ? ["orders", ...(orders === 0 ? FOLLOW_UP : [])] : []),
        ...(has("orders") ? APT : []),
        ...(has("accountant") ? ACC : []),
        ...(has("head") ? HEAD : []),
        ...COMMON,
      ];
      const got = ids(roles, orders);
      assert.deepStrictEqual(got, expected, `${roles.join("+")} orders=${orders}`);
      assert.strictEqual(new Set(got).size, got.length, "no question twice");
      // the order the roles were ticked in does not matter
      assert.deepStrictEqual(ids([...roles].reverse(), orders), expected);
    }
  }
});

test("lab head + pharmacist: no «orders» question, А1–А9 once", () => {
  const got = ids(["lab", "orders"], 0);
  assert.ok(!got.includes("orders"));
  assert.deepStrictEqual(got.filter((id) => id.startsWith("А")), APT);
});

test("unticking a role removes only its questions' answers", () => {
  const answers = { "З1": 0, "Б1": 1, "Б2": 2, "Р1": 0, "О1": 3, "О3": [0, 2] };
  const next = lib.toggleRole(["lab", "accountant", "head"], "accountant", answers);
  assert.deepStrictEqual(next.roles, ["lab", "head"]);
  assert.deepStrictEqual(next.answers, { "З1": 0, "Р1": 0, "О1": 3, "О3": [0, 2] });
});

test("unticking the only role keeps the answers to the common questions", () => {
  assert.deepStrictEqual(lib.toggleRole(["head"], "head", { "Р1": 0, "О2": 1 }), { roles: [], answers: { "О2": 1 } });
});

test("ticking a role keeps every answer and keeps survey order", () => {
  const next = lib.toggleRole(["head"], "lab", { "Р1": 1 });
  assert.deepStrictEqual(next, { roles: ["lab", "head"], answers: { "Р1": 1 } });
});

test("unticking the pharmacist: what the lab head still sees keeps its answers", () => {
  const answers = { "З1": 0, orders: 0, "А1": 1, "А4": 2, "А9": 0 };
  // the lab head had said «Да», so the follow-up А-questions stay theirs
  assert.deepStrictEqual(lib.toggleRole(["lab", "orders"], "orders", answers).answers, { "З1": 0, orders: 0, "А1": 1 });
  // never said «Да»: the pharmacist's answers go
  assert.deepStrictEqual(lib.toggleRole(["lab", "orders"], "orders", { "З1": 0, "А1": 1 }).answers, { "З1": 0 });
});

test("unticking the lab head keeps the pharmacist's answers", () => {
  const next = lib.toggleRole(["lab", "orders"], "lab", { "З1": 0, orders: 0, "А1": 1, "А4": 2 });
  assert.deepStrictEqual(next, { roles: ["orders"], answers: { "А1": 1, "А4": 2 } });
});

test("О3: several options, «Ничего, найдём замену» excludes the others", () => {
  const o3 = lib.questionsFor(["head"]).find((q) => q.id === "О3");
  assert.strictEqual(o3.multi, true);
  const nothing = o3.answers.findIndex((a) => a.ru === "Ничего, найдём замену");
  assert.deepStrictEqual(o3.answers.flatMap((a, i) => (a.exclusive ? [i] : [])), [nothing]);
  assert.deepStrictEqual(lib.toggleOption(o3, undefined, 3), [3]);
  assert.deepStrictEqual(lib.toggleOption(o3, [3], 0), [0, 3]);
  assert.deepStrictEqual(lib.toggleOption(o3, [0, 3], 3), [0]);
  assert.deepStrictEqual(lib.toggleOption(o3, [0, 3], nothing), [nothing]);
  assert.deepStrictEqual(lib.toggleOption(o3, [nothing], 1), [1]);
  assert.deepStrictEqual(lib.toggleOption(o3, [nothing], nothing), []);
});

// ── POST /api/anketa ──
const file = path.join(tmp, "anketa-answers.jsonl");
const stored = () => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim().split("\n").map(JSON.parse) : []);
const full = (roles, orders, extra = {}) => {
  const answers = Object.fromEntries(lib.questionsFor(roles, orders).map((q) => [q.id, q.multi ? [0] : 0]));
  if ("orders" in answers) answers.orders = orders ?? 1;
  return { lang: "ru", city: 0, roles, answers: { ...answers, ...extra }, improve: "", contact: "" };
};
let ip = 0;
const send = async (body) => {
  ip += 1;
  const res = await POST(
    new Request("http://localhost/api/anketa", { method: "POST", headers: { "x-forwarded-for": `10.0.0.${ip}` }, body: JSON.stringify(body) })
  );
  return res.status;
};

test("API saves roles as a list and О3 as a list", async () => {
  assert.strictEqual(await send(full(["orders", "lab"], undefined, { "О3": [3, 0] })), 200);
  const row = stored().at(-1);
  assert.deepStrictEqual(row.roles, ["lab", "orders"]);
  assert.strictEqual(row.role, undefined);
  assert.deepStrictEqual(row.answers["О3"], [0, 3]);
  assert.strictEqual(row.answers.orders, undefined);
});

test("API accepts every combination of roles", async () => {
  for (const roles of COMBOS) assert.strictEqual(await send(full(roles, 0)), 200, roles.join("+"));
});

test("API: bad roles are 400", async () => {
  const before = stored().length;
  for (const roles of [undefined, [], "lab", ["lab", "lab"], ["nobody"], ["lab", "nobody"], [1], { 0: "lab" }]) {
    assert.strictEqual(await send({ ...full(["lab"], 1), roles }), 400, JSON.stringify(roles));
  }
  const { roles: _roles, ...old } = full(["head"]);
  assert.strictEqual(await send({ ...old, role: "head" }), 400, "the old single role");
  assert.strictEqual(stored().length, before);
});

test("API: missing or extra questions are 400", async () => {
  const both = full(["lab", "orders"]);
  assert.strictEqual(await send({ ...both, answers: { ...both.answers, orders: 0 } }), 400, "orders with the pharmacist");
  const noLab = full(["head"]);
  assert.strictEqual(await send({ ...noLab, answers: { ...noLab.answers, orders: 0 } }), 400, "orders without the lab head");
  const { "Б1": _b1, ...partial } = full(["accountant", "head"]).answers;
  assert.strictEqual(await send({ ...full(["accountant", "head"]), answers: partial }), 400, "missing question");
  assert.strictEqual(await send({ ...full(["head"]), answers: { ...noLab.answers, "Б1": 0 } }), 400, "another role's question");
});

test("API: bad О3 is 400, and only О3 takes a list", async () => {
  const before = stored().length;
  for (const value of [0, [], [0, 0], [6], [-1], [0.5], ["0"], [null], [5, 0], "0", {}]) {
    assert.strictEqual(await send(full(["head"], undefined, { "О3": value })), 400, JSON.stringify(value));
  }
  assert.strictEqual(await send(full(["head"], undefined, { "О2": [0] })), 400, "a list for a single-choice question");
  assert.strictEqual(stored().length, before);
  assert.strictEqual(await send(full(["head"], undefined, { "О3": [5] })), 200, "the exclusive option alone");
});
