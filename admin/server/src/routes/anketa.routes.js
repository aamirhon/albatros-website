"use strict";
const express = require("express");
const { requireAuth } = require("../auth");
const { logAuth } = require("../loginGuard");
const store = require("../anketaStore");
const stats = require("../anketaStats");
const { createReport } = require("../anketaReport");

// Customer survey results: read-only over the answers the site collects, plus
// hiding individual answers (test entries).

const router = express.Router();
router.use(requireAuth);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// Query filters, or null when a value is malformed.
function filtersFrom(query) {
  const { from = "", to = "", city = "", role = "" } = query;
  if ((from && !DAY.test(from)) || (to && !DAY.test(to))) return null;
  if (city !== "" && !/^\d{1,2}$/.test(city)) return null;
  if (role && !/^[a-z]{1,20}$/.test(role)) return null;
  return { from, to, city: city === "" ? null : Number(city), role };
}

function handle(build) {
  return (req, res) => {
    const filters = filtersFrom(req.query);
    if (!filters) return res.status(400).json({ error: "Неверные параметры фильтра." });
    try {
      build(req, res, filters);
    } catch (err) {
      console.error("[anketa]", err);
      res.status(500).json({ error: "Не удалось прочитать ответы анкеты." });
    }
  };
}

// GET /api/anketa/summary?from&to&city
router.get(
  "/summary",
  handle((req, res, filters) => {
    const { survey, list } = stats.loadSelection({ ...filters, role: "" });
    res.json({ ...stats.summarize(survey, list), cities: survey.cities.map((c) => c.ru) });
  })
);

// GET /api/anketa/responses?from&to&city&role -> newest first
router.get(
  "/responses",
  handle((req, res, filters) => {
    res.json({ items: stats.loadSelection(filters).list });
  })
);

// GET /api/anketa/report.pdf?from&to&city
router.get(
  "/report.pdf",
  handle((req, res, filters) => {
    const { survey, list } = stats.loadSelection({ ...filters, role: "" });
    // The whole document is drawn before any header is sent, so a failure
    // still answers with an error instead of a broken file.
    const doc = createReport({
      summary: stats.summarize(survey, list),
      from: filters.from,
      to: filters.to,
      cityName: filters.city === null ? "" : survey.cities[filters.city]?.ru || "—",
    });
    res.type("application/pdf");
    res.set("Content-Disposition", `attachment; filename="anketa-itogi-${stats.tashkentDate(Date.now())}.pdf"`);
    doc.pipe(res);
  })
);

// DELETE /api/anketa/responses/:id -> remembered in anketa-deleted.json
router.delete("/responses/:id", (req, res) => {
  try {
    const { id } = req.params;
    if (!store.readResponses().some((r) => r.id === id) || store.readDeleted().has(id)) {
      return res.status(404).json({ error: "Ответ не найден." });
    }
    store.addDeleted(id);
    logAuth("anketa_response_deleted", req, req.user.email, { id });
    res.json({ ok: true });
  } catch (err) {
    console.error("[anketa]", err);
    res.status(500).json({ error: "Не удалось удалить ответ." });
  }
});

module.exports = router;
