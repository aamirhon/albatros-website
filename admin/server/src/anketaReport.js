"use strict";
const fs = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");
const { SITE_ROOT } = require("./config");

// PDF of the survey results, in Russian. Client wishes are printed as written
// (Cyrillic or Uzbek Latin), so the bundled Noto Sans is used, never system fonts.

const FONTS = path.join(__dirname, "..", "assets", "fonts");
const INK = "#0C1B3A";
const SOFT = "#5E6E8F";
const LINE = "#D9E0EC";
const HEAD = "#F4F7FB";
const BLUE = "#2E549C";
const TONE = {
  good: { fill: "#E7F6EC", text: "#1F7A45" },
  mid: { fill: "#FDF3E0", text: "#8A5A00" },
  bad: { fill: "#FDEBEC", text: "#B4232A" },
  few: { fill: "#F1F3F7", text: "#6B7893" },
};
const PAD = 4;

const clean = (v) => String(v ?? "").replace(/\r/g, "");
const ruDay = (iso) => iso.split("-").reverse().join(".");

function period(from, to) {
  if (from && to) return `${ruDay(from)} — ${ruDay(to)}`;
  if (from) return `с ${ruDay(from)}`;
  if (to) return `по ${ruDay(to)}`;
  return "за всё время";
}

function createReport({ summary, from, to, cityName }) {
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: 40, bottom: 48, left: 40, right: 40 },
    bufferPages: true,
    info: { Title: "Оценка работы Альбатрос — итоги" },
  });
  doc.registerFont("regular", path.join(FONTS, "NotoSans-Regular.ttf"));
  doc.registerFont("bold", path.join(FONTS, "NotoSans-Bold.ttf"));

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const room = (height) => doc.y + height <= bottom();
  const newPageIfNeeded = (height) => {
    if (!room(height)) doc.addPage();
  };

  const write = (value, { size = 9.5, bold = false, color = INK, gap = 0 } = {}) => {
    doc.font(bold ? "bold" : "regular").fontSize(size).fillColor(color).text(clean(value), left, doc.y, { width });
    doc.y += gap;
  };

  const section = (title, keepWith = 60) => {
    doc.y += 10;
    newPageIfNeeded(20 + keepWith);
    write(title, { size: 12.5, bold: true, gap: 4 });
  };

  // columns: [{ title, width }]; rows: arrays of strings or { text, tone, bold }.
  // The header row is repeated on every page the table runs onto.
  function table(columns, rows, { size = 8.5 } = {}) {
    const cellOf = (c) => (c && typeof c === "object" ? c : { text: c });
    const heightOf = (cells, header) => {
      doc.fontSize(size);
      return (
        Math.max(
          ...cells.map((c, i) => {
            const cell = cellOf(c);
            doc.font(header || cell.bold ? "bold" : "regular");
            return doc.heightOfString(clean(cell.text) || " ", { width: columns[i].width - PAD * 2 });
          })
        ) +
        PAD * 2
      );
    };
    const draw = (cells, height, header) => {
      const y = doc.y;
      let x = left;
      cells.forEach((c, i) => {
        const cell = cellOf(c);
        const tone = cell.tone ? TONE[cell.tone] : null;
        const w = columns[i].width;
        if (header || tone) doc.rect(x, y, w, height).fill(header ? HEAD : tone.fill);
        doc.rect(x, y, w, height).lineWidth(0.5).stroke(LINE);
        doc
          .font(header || cell.bold ? "bold" : "regular")
          .fontSize(size)
          .fillColor(header ? SOFT : tone ? tone.text : INK)
          .text(clean(cell.text), x + PAD, y + PAD, { width: w - PAD * 2, height: height - PAD * 2 + 1, ellipsis: true });
        x += w;
      });
      doc.x = left;
      doc.y = y + height;
    };

    const titles = columns.map((c) => c.title);
    const headHeight = heightOf(titles, true);
    const pageRoom = doc.page.height - doc.page.margins.top - doc.page.margins.bottom - headHeight;
    const header = () => draw(titles, headHeight, true);

    newPageIfNeeded(headHeight + (rows.length ? Math.min(heightOf(rows[0]), pageRoom) : 0));
    header();
    rows.forEach((row) => {
      const height = Math.min(heightOf(row), pageRoom);
      if (!room(height)) {
        doc.addPage();
        header();
      }
      draw(row, height, false);
    });
  }

  // ── header ──
  const logo = path.join(SITE_ROOT, "public", "logo.png");
  if (fs.existsSync(logo)) {
    doc.image(logo, left, doc.y, { width: 160 });
    doc.y += 160 * (300 / 1998) + 14;
  }
  write("Оценка работы Альбатрос — итоги", { size: 17, bold: true, gap: 4 });
  const created = new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Tashkent", dateStyle: "short", timeStyle: "short" }).format(new Date());
  write(`Период: ${period(from, to)}`, { color: SOFT });
  write(`Город: ${cityName || "Все города"}`, { color: SOFT });
  write(`Дата создания: ${created} (Ташкент)`, { color: SOFT });

  if (!summary.total) {
    doc.y += 16;
    write("За выбранный период анкет нет.", { size: 12 });
  } else {
    const label = (status) => (status ? summary.statusLabels[status] : "—");
    const scoreText = (v) => (v === null ? "—" : String(v));

    // ── totals ──
    section(`Всего анкет: ${summary.total}`, 110);
    table(
      [{ title: "По городам", width: 200 }, { title: "Анкет", width: 60 }],
      summary.byCity.map((c) => [c.name, String(c.count)])
    );
    doc.y += 6;
    table(
      [{ title: "По ролям", width: 200 }, { title: "Анкет", width: 60 }],
      summary.byRole.map((r) => [r.name, String(r.count)])
    );
    doc.y += 3;
    write("Клиент с несколькими ролями считается в каждой.", { size: 8, color: SOFT });

    section("Общая оценка", 40);
    const { overall, again } = summary;
    const tone = TONE[overall.status] || TONE.few;
    const y = doc.y;
    doc.rect(left, y, width, 30).fill(tone.fill);
    doc.font("bold").fontSize(overall.status === "few" ? 12 : 16).fillColor(tone.text);
    doc.text(`${scoreText(overall.score)}   ${label(overall.status)}`, left + 10, y + (overall.status === "few" ? 7 : 4), { width: width - 20 });
    doc.x = left;
    doc.y = y + 38;
    write(`Выбрали бы снова: ${again.pct === null ? "—" : `${again.pct}%`} (ответили ${again.n})`, { size: 11, bold: true });

    // ── departments ──
    section("Отделы");
    table(
      [
        { title: "Отдел", width: 210 },
        { title: "Оценка", width: 65 },
        { title: "Ответили", width: 70 },
        { title: "Статус", width: width - 345 },
      ],
      summary.departments.map((d) => [
        { text: d.name, bold: true },
        scoreText(d.score),
        String(d.n),
        { text: label(d.status), tone: d.status },
      ])
    );

    section("По городам: оценка (сколько ответили)");
    const first = 155;
    const other = (width - first) / summary.cityTable.cities.length;
    table(
      [{ title: "Отдел", width: first }, ...summary.cityTable.cities.map((c) => ({ title: c, width: other }))],
      summary.cityTable.rows.map((row) => [
        { text: row.dept, bold: true },
        ...row.cells.map((c) => (c.n ? { text: `${c.score} (${c.n})`, tone: c.status } : "—")),
      ])
    );

    // ── questions ──
    section("Ответы по вопросам", 120);
    const answerWidth = width - 110;
    for (const q of summary.questions) {
      const title = `${q.id ? `${q.id}. ` : ""}${q.text}`;
      doc.font("bold").fontSize(9.5);
      let height = doc.heightOfString(title, { width }) + 16;
      doc.font("regular").fontSize(8.5);
      for (const a of q.answers) height += doc.heightOfString(a.text, { width: answerWidth }) + 2;
      newPageIfNeeded(height);
      write(title, { size: 9.5, bold: true, gap: 1 });
      write(`ответили: ${q.answered}${q.multi ? " · можно было выбрать несколько" : ""}`, { size: 8, color: SOFT, gap: 1 });
      for (const a of q.answers) {
        const top = doc.y;
        doc.font("regular").fontSize(8.5).fillColor(INK).text(a.text, left + 8, top, { width: answerWidth - 8 });
        const next = doc.y + 2;
        doc.fillColor(SOFT).text(`${a.count} · ${a.pct}%`, left + answerWidth, top, { width: 48, align: "right" });
        doc.rect(left + width - 55, top + 3, 55, 5).fill(HEAD);
        if (a.pct) doc.rect(left + width - 55, top + 3, (55 * a.pct) / 100, 5).fill(BLUE);
        doc.x = left;
        doc.y = next;
      }
      doc.y += 7;
    }

    // ── call list ──
    section(`Кому позвонить: ${summary.callList.length}`);
    if (!summary.callList.length) write("Плохих ответов нет.");
    else {
      table(
        [
          { title: "Дата", width: 52 },
          { title: "Город", width: 58 },
          { title: "Роль", width: 72 },
          { title: "Контакт", width: 92 },
          { title: "Плохие ответы", width: 122 },
          { title: "Пожелание", width: width - 396 },
        ],
        summary.callList.map((c) => [ruDay(c.date), c.cityName, c.roleName, c.contact || "—", c.bad, c.improve || "—"]),
        { size: 8 }
      );
    }

    // ── wishes ──
    section(`Пожелания: ${summary.wishes.length}`, 40);
    if (!summary.wishes.length) write("Пожеланий нет.");
    for (const w of summary.wishes) {
      newPageIfNeeded(34);
      write(`${ruDay(w.date)} · ${w.cityName} · ${w.roleName}`, { size: 8, color: SOFT });
      write(w.improve, { gap: 7 });
    }
  }

  // ── page numbers ──
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    const keep = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // writing inside the margin must not add a page
    doc.font("regular").fontSize(8).fillColor(SOFT).text(`${i + 1} из ${count}`, left, doc.page.height - 30, { width, align: "center" });
    doc.page.margins.bottom = keep;
  }
  doc.end();
  return doc;
}

module.exports = { createReport };
