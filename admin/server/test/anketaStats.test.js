"use strict";
// Scoring rules of the customer survey (anketaStats.js). Run: npm test
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "anketa-test-"));
process.env.ANKETA_DATA_DIR = tmp;
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));

const stats = require("../src/anketaStats");
const store = require("../src/anketaStore");

const survey = stats.loadSurvey();
const questions = new Map(stats.questionList(survey).map((q) => [q.id, q]));
const TASHKENT = 0;
const SAMARKAND = 1;

// Answers are written as in anketa.json; a typo fails the test instead of passing silently.
let seq = 0;
function client(role, answers, extra = {}) {
  const indices = {};
  for (const [id, text] of Object.entries(answers)) {
    const index = questions.get(id).answers.findIndex((a) => a.ru === text);
    assert.notStrictEqual(index, -1, `нет варианта «${text}» в ${id}`);
    indices[id] = index;
  }
  seq += 1;
  return { id: `id-${seq}`, ts: "2026-03-10T08:00:00Z", lang: "ru", city: TASHKENT, role, answers: indices, improve: "", contact: `клиент ${seq}`, ...extra };
}
const summary = (clients, filters, deleted = new Set()) => stats.summarize(survey, stats.select(survey, clients, deleted, filters));
const dept = (s, name) => s.departments.find((d) => d.name === name);
const orders = (s) => dept(s, "Приём заявок");

// ── the task's examples ──
const A = client("orders", { "А1": "Иногда грубо", "А2": "Полный, но приходится переспрашивать", "А3": "Проверяют и перезванивают", "А4": "Такого не было" });
const B = client("orders", { "А1": "Всегда вежливо", "А2": "Полный с первого раза", "А3": "Сразу говорят точно", "А4": "Сразу, и нам предлагают решение" });
const C = client("lab", { orders: "Да", "А1": "Часто грубо", "А2": "Ответа так и нет", "А3": "Не знают" });
const D = client("lab", { orders: "Нет, это делает другой сотрудник" });

test("example from the task: «Приём заявок» = 57", () => {
  assert.strictEqual(orders(summary([A])).score, 57);
});

test("+ client B: 78, the mean of client scores (81 would mean answers pooled together)", () => {
  assert.strictEqual(orders(summary([A, B])).score, 78);
});

test("+ client C (lab head, «Да»): 52, and C is in «Кому позвонить»", () => {
  const s = summary([A, B, C]);
  assert.strictEqual(orders(s).score, 52);
  assert.deepStrictEqual(s.callList.map((c) => c.contact), [C.contact]);
});

test("+ client D (lab head, «Нет»): still 52 from 3 clients, «Пока мало ответов»", () => {
  const s = summary([A, B, C, D]);
  assert.deepStrictEqual(orders(s), { name: "Приём заявок", score: 52, n: 3, status: "few" });
  assert.strictEqual(s.statusLabels.few, "Пока мало ответов");
});

test("О2: two positive of four = 50%, the client who said «Нет» is in «Кому позвонить»", () => {
  const four = ["Да, без сомнений", "Скорее да", "Сначала сравнили бы с другими", "Нет"].map((a) => client("head", { "О2": a }));
  const s = summary(four);
  assert.deepStrictEqual(s.again, { pct: 50, n: 4 });
  assert.deepStrictEqual(s.callList.map((c) => c.contact), [four[3].contact]);
  assert.strictEqual(s.callList[0].bad, "О2: Нет");
});

// ── overall score and filters ──
test("overall = plain mean of the departments that have a score", () => {
  // «Инженеры» 100 from one client, «Бухгалтерия» 30 from three: (100 + 30) / 2,
  // however many clients stand behind each department.
  const s = summary([
    client("lab", { "З2": "Ни одного" }),
    ...[1, 2, 3].map(() => client("accountant", { "Б1": questions.get("Б1").answers[2].ru })),
  ]);
  assert.strictEqual(s.overall.score, 65);
  assert.strictEqual(s.overall.n, 4);
  assert.strictEqual(s.overall.status, "few");
});

test("city filter narrows every number, including the overall score", () => {
  const clients = [A, { ...B, city: SAMARKAND }, { ...C, city: SAMARKAND }];
  const tashkent = summary(clients, { city: TASHKENT });
  assert.strictEqual(tashkent.total, 1);
  assert.strictEqual(orders(tashkent).score, 57);
  assert.strictEqual(tashkent.overall.score, 57);
  assert.strictEqual(tashkent.callList.length, 0);
  const samarkand = summary(clients, { city: SAMARKAND });
  assert.strictEqual(samarkand.total, 2);
  assert.strictEqual(orders(samarkand).score, 50);
  assert.strictEqual(samarkand.callList.length, 1);
  const table = summary(clients).cityTable;
  const row = table.rows.find((r) => r.dept === "Приём заявок");
  assert.deepStrictEqual([row.cells[TASHKENT].score, row.cells[SAMARKAND].score], [57, 50]);
});

test("date filter uses Tashkent days; deleted answers are left out", () => {
  const late = client("head", { "О2": "Нет" }, { ts: "2026-01-01T20:30:00Z" }); // already 2 January in Tashkent
  const other = client("head", { "О2": "Нет" }, { ts: "2026-01-05T08:00:00Z" });
  assert.strictEqual(summary([late, other], { from: "2026-01-02", to: "2026-01-02" }).total, 1);
  assert.strictEqual(summary([late, other], { from: "2026-01-01", to: "2026-01-01" }).total, 0);
  assert.strictEqual(summary([late, other], {}, new Set([late.id])).total, 1);
});

// ── counting rules ──
test("«не считается» is skipped, not counted as zero", () => {
  assert.strictEqual(orders(summary([client("orders", { "А3": "Сразу говорят точно", "А4": "Такого не было" })])).score, 100);
  const none = summary([client("orders", { "А4": "Такого не было" })]);
  assert.deepStrictEqual(orders(none), { name: "Приём заявок", score: null, n: 0, status: null });
  assert.strictEqual(none.overall.score, null);
});

test("questions without a department are never scored", () => {
  const s = summary([client("head", { "О2": "Да, без сомнений" }), client("lab", { orders: "Да" })]);
  assert.ok(s.departments.every((d) => d.n === 0));
  assert.strictEqual(s.overall.score, null);
});

test("status: 75 good, 60–74 remarks, below 60 bad, fewer than 10 clients «few»", () => {
  assert.strictEqual(stats.statusFor(100, 9), "few");
  assert.strictEqual(stats.statusFor(75, 10), "good");
  assert.strictEqual(stats.statusFor(74, 10), "mid");
  assert.strictEqual(stats.statusFor(60, 10), "mid");
  assert.strictEqual(stats.statusFor(59, 10), "bad");
  assert.strictEqual(stats.statusFor(null, 0), null);
});

test("a mean of exactly 74,5 is shown as 75 «Хорошо», despite floating-point error", () => {
  // Ten clients, each list = points of that client's answers to А1, А2, …
  // Their scores average to exactly 74,5, which floats compute as 74,49999999999999.
  const points = [
    [100, 100], [100, 100, 100, 100], [100, 100], [30, 30, 70], [30, 30, 30, 30],
    [30, 70, 70, 70], [100, 100, 100, 100], [100, 100, 100, 100], [30, 100], [0, 70, 70],
  ];
  const clients = points.map((list) =>
    client("orders", Object.fromEntries(list.map((p, i) => [`А${i + 1}`, questions.get(`А${i + 1}`).answers.find((a) => a.points === p).ru])))
  );
  const s = summary(clients);
  assert.deepStrictEqual(orders(s), { name: "Приём заявок", score: 75, n: 10, status: "good" });
  assert.strictEqual(s.overall.score, 75);
  assert.strictEqual(s.overall.status, "good");
});

test("percentages round half up: 29 of 200 is 15%, not 14%", () => {
  const clients = Array.from({ length: 200 }, (_, i) => client("head", { "О2": i < 29 ? "Скорее да" : "Нет" }));
  assert.deepStrictEqual(summary(clients).again, { pct: 15, n: 200 });
});

test("«Кому позвонить»: any 0-point answer or О2 = «Нет», newest first", () => {
  const s = summary([
    client("lab", { "З2": "Больше недели" }, { ts: "2026-03-01T08:00:00Z", contact: "старый" }),
    client("head", { "О2": "Нет" }, { contact: "новый", improve: "перезвоните" }),
    client("orders", { "А1": "Иногда грубо", "А4": "Такого не было" }, { contact: "без нулей" }),
  ]);
  assert.deepStrictEqual(s.callList.map((c) => c.contact), ["новый", "старый"]);
  assert.strictEqual(s.callList[1].bad, "З2: Больше недели");
  assert.strictEqual(s.wishes.length, 1);
});

test("per-question counts and percentages", () => {
  const q = questions.get("Б1");
  const s = summary([0, 0, 2].map((i) => client("accountant", { "Б1": q.answers[i].ru })));
  const row = s.questions.find((x) => x.id === "Б1");
  assert.strictEqual(row.answered, 3);
  assert.deepStrictEqual(row.answers.slice(0, 3).map((a) => [a.count, a.pct]), [[2, 67], [0, 0], [1, 33]]);
});

// ── several roles, several answers ──
// The helper above writes the old rows («role» as a string, «О3» as a number), so
// every test before this one also checks that old answers are still read.
const newClient = (roles, answers, o3, extra = {}) => {
  const c = client(undefined, answers, extra);
  delete c.role;
  c.roles = roles;
  if (o3) c.answers["О3"] = o3;
  return c;
};

test("old rows: «role» as a string and «О3» as a number", () => {
  const old = client("lab", { "О3": "Знающих специалистов" });
  const [item] = stats.select(survey, [old], new Set());
  assert.deepStrictEqual(item.roles, ["lab"]);
  assert.strictEqual(item.roleName, "Заведующий лабораторией");
  assert.strictEqual(item.qa.find((a) => a.id === "О3").answer, "Знающих специалистов");
  const row = summary([old]).questions.find((q) => q.id === "О3");
  assert.deepStrictEqual([row.answered, row.answers[1].count, row.answers[1].pct], [1, 1, 100]);
});

test("several roles: names joined, every question counted once", () => {
  // lab head + pharmacist: «Приём заявок» is the mean of this one client's
  // answers to the pharmacist's questions, each taken once.
  const both = newClient(["lab", "orders"], { "З2": "Ни одного", "А1": "Иногда грубо", "А2": "Полный, но приходится переспрашивать", "А3": "Проверяют и перезванивают", "А4": "Такого не было" });
  const [item] = stats.select(survey, [both], new Set());
  assert.strictEqual(item.roleName, "Заведующий лабораторией, Аптекарь или заказчик реагентов");
  assert.strictEqual(item.qa.filter((a) => a.id === "А1").length, 1);
  const s = summary([both]);
  assert.strictEqual(orders(s).score, 57);
  assert.strictEqual(orders(s).n, 1);
  assert.strictEqual(s.total, 1);
});

test("by role: a client counts in each of their roles; the role filter finds them by any", () => {
  const clients = [newClient(["lab", "orders"], {}), newClient(["head"], {}), client("orders", {})];
  const s = summary(clients);
  assert.strictEqual(s.total, 3);
  assert.deepStrictEqual(s.byRole.map((r) => r.count), [1, 2, 0, 1]);
  assert.strictEqual(summary(clients, { role: "orders" }).total, 2);
  assert.strictEqual(summary(clients, { role: "lab" }).total, 1);
  assert.strictEqual(summary(clients, { role: "accountant" }).total, 0);
});

test("О3: clients per option and % of those who answered О3, sum may pass 100", () => {
  const clients = [newClient(["head"], {}, [0, 1]), newClient(["head"], {}, [1, 3]), newClient(["head"], {}, [5]), client("head", { "О3": "Быстрого сервиса" }), newClient(["head"], {})];
  const s = summary(clients);
  const row = s.questions.find((q) => q.id === "О3");
  assert.strictEqual(row.multi, true);
  assert.strictEqual(row.answered, 4);
  assert.deepStrictEqual(row.answers.map((a) => a.count), [2, 2, 0, 1, 0, 1]);
  assert.deepStrictEqual(row.answers.map((a) => a.pct), [50, 50, 0, 25, 0, 25]);
  assert.ok(!s.questions.find((q) => q.id === "О2").multi);
  const [item] = stats.select(survey, [clients[0]], new Set());
  assert.strictEqual(item.qa.find((a) => a.id === "О3").answer, "Быстрого сервиса; Знающих специалистов");
});

// ── storage ──
test("broken lines are skipped and unknown values do not crash", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const unknown = { ...client("head", {}), role: "nobody", city: 77, answers: { "Р1": 99, zzz: 1 } };
  fs.writeFileSync(path.join(tmp, "anketa-answers.jsonl"), [JSON.stringify(A), "{broken", "null", "", JSON.stringify(unknown)].join("\n") + "\n");
  const list = store.readResponses();
  assert.strictEqual(list.length, 2);
  assert.strictEqual(warn.mock.callCount(), 2);
  assert.strictEqual(summary(list).total, 2);
});

test("delete list: ids are added once; a broken file is never overwritten", (t) => {
  t.mock.method(console, "warn", () => {});
  const file = path.join(tmp, "anketa-deleted.json");
  store.addDeleted("a");
  store.addDeleted("b");
  store.addDeleted("a");
  assert.deepStrictEqual([...store.readDeleted()], ["a", "b"]);
  assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
  fs.writeFileSync(file, "broken");
  assert.throws(() => store.addDeleted("c"));
  assert.strictEqual(fs.readFileSync(file, "utf8"), "broken");
});
