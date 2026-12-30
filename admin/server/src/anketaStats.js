"use strict";
const fs = require("fs");
const path = require("path");
const { SITE_ROOT } = require("./config");
const store = require("./anketaStore");

// Results of the customer survey. The counting rules come from the task
// document: an answer scores its `points`; null is skipped (never zero);
// questions without a department are not scored; a department score is the
// mean of the per-client means; the overall score is the plain mean of the
// department scores.

const MIN_ANSWERS = 10;
const STATUS_RU = {
  good: "Хорошо",
  mid: "Есть замечания",
  bad: "Плохо, нужно исправлять",
  few: "Пока мало ответов",
};

const loadSurvey = () => JSON.parse(fs.readFileSync(path.join(SITE_ROOT, "src", "data", "anketa.json"), "utf8"));

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
// Rounding happens only for display. The nudge keeps an exact x,5 from being
// rounded down when floating point makes it 74,49999999999999.
const round = (v) => (v === null ? null : Math.round(v + 1e-9));
const percent = (part, whole) => (whole ? round((part * 100) / whole) : null);

function statusFor(score, n) {
  if (!n) return null;
  if (n < MIN_ANSWERS) return "few";
  if (score >= 75) return "good";
  return score >= 60 ? "mid" : "bad";
}

const scored = (values) => {
  const score = round(mean(values));
  return { score, n: values.length, status: statusFor(score, values.length) };
};

const tashkentDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" });
const tashkentDate = (value) => tashkentDay.format(new Date(value));

// Every question in survey order (the lab's "do you order reagents" follows the lab block).
function questionList(survey) {
  const [lab, ...others] = survey.roles;
  return [...lab.questions, survey.ordersQuestion, ...others.flatMap((r) => r.questions), ...survey.common];
}

// Older rows hold one role as a string and one index per question.
const rolesOf = (response) => [].concat(response.roles ?? response.role ?? []);

function enrich(survey, response) {
  const roles = rolesOf(response);
  const roleNames = roles.map((id) => survey.roles.find((r) => r.id === id)?.ru || String(id));
  const byDept = {};
  const qa = [];
  const bad = [];
  for (const q of questionList(survey)) {
    const options = [].concat(response.answers[q.id] ?? []).map((i) => (Number.isInteger(i) ? q.answers[i] : undefined)).filter(Boolean);
    if (!options.length) continue;
    const [option] = options; // only unscored questions take several answers
    const answers = options.map((o) => o.ru);
    const points = q.dept ? option.points ?? null : null;
    if (q.dept && points !== null) (byDept[q.dept] = byDept[q.dept] || []).push(points);
    const isBad = points === 0 || (q.id === "О2" && option.ru === "Нет");
    if (isBad) bad.push(`${q.id}: ${option.ru}`);
    qa.push({ id: q.id, question: q.ru, answer: answers.join("; "), answers, dept: q.dept || null, points, bad: isBad });
  }
  const deptScores = Object.fromEntries(Object.entries(byDept).map(([dept, list]) => [dept, mean(list)]));
  return {
    id: response.id,
    ts: response.ts,
    date: tashkentDate(response.ts),
    lang: response.lang,
    city: response.city,
    cityName: survey.cities[response.city]?.ru || "—",
    roles,
    roleName: roleNames.join(", ") || "—",
    contact: response.contact || "",
    improve: response.improve || "",
    deptScores,
    qa,
    bad,
  };
}

// Newest first, deleted answers left out, dates compared as Tashkent days.
function select(survey, responses, deleted, { from, to, city, role } = {}) {
  return responses
    .filter((r) => !deleted.has(r.id))
    .map((r) => enrich(survey, r))
    .filter(
      (r) =>
        (!from || r.date >= from) &&
        (!to || r.date <= to) &&
        (city === undefined || city === null || r.city === city) &&
        (!role || r.roles.includes(role))
    )
    .sort((a, b) => b.ts.localeCompare(a.ts));
}

function departmentValues(list, dept) {
  return list.filter((r) => r.deptScores[dept] !== undefined).map((r) => r.deptScores[dept]);
}

function summarize(survey, list) {
  const departments = survey.departments.map((name) => ({ name, ...scored(departmentValues(list, name)) }));

  const exact = survey.departments.map((d) => mean(departmentValues(list, d))).filter((v) => v !== null);
  const respondents = list.filter((r) => Object.keys(r.deptScores).length).length;
  const overallScore = round(mean(exact));
  const overall = { score: overallScore, n: respondents, status: overallScore === null ? null : statusFor(overallScore, respondents) };

  const o2 = list.map((r) => r.qa.find((a) => a.id === "О2")).filter(Boolean);
  const positive = o2.filter((a) => survey.o2Positive.includes(a.answer)).length;

  const cities = survey.cities.map((c) => c.ru);
  const cityTable = {
    cities,
    rows: survey.departments.map((dept) => ({
      dept,
      cells: cities.map((_, i) => scored(departmentValues(list.filter((r) => r.city === i), dept))),
    })),
  };

  const questions = questionList(survey).map((q) => {
    const given = list.map((r) => r.qa.find((a) => a.id === q.id)).filter(Boolean);
    return {
      id: q.id === survey.ordersQuestion.id ? "" : q.id,
      text: q.ru,
      multi: Boolean(q.multi),
      answered: given.length,
      answers: q.answers.map((o) => {
        // for a multi question: clients who ticked it, so the shares can pass 100%
        const count = given.filter((a) => a.answers.includes(o.ru)).length;
        return { text: o.ru, count, pct: percent(count, given.length) ?? 0 };
      }),
    };
  });

  return {
    total: list.length,
    byCity: cities.map((name, i) => ({ name, count: list.filter((r) => r.city === i).length })),
    byRole: survey.roles.map((role) => ({ name: role.ru, count: list.filter((r) => r.roles.includes(role.id)).length })),
    overall,
    again: { pct: percent(positive, o2.length), n: o2.length },
    departments,
    cityTable,
    questions,
    callList: list
      .filter((r) => r.bad.length)
      .map(({ id, date, cityName, roleName, contact, bad, improve }) => ({ id, date, cityName, roleName, contact, bad: bad.join("; "), improve })),
    wishes: list.filter((r) => r.improve).map(({ id, date, cityName, roleName, improve }) => ({ id, date, cityName, roleName, improve })),
    statusLabels: STATUS_RU,
  };
}

const loadSelection = (filters) => {
  const survey = loadSurvey();
  return { survey, list: select(survey, store.readResponses(), store.readDeleted(), filters) };
};

module.exports = { MIN_ANSWERS, STATUS_RU, loadSurvey, loadSelection, questionList, enrich, select, summarize, statusFor, tashkentDate };
