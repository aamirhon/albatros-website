import { useEffect, useState } from "react";
import { anketaApi } from "../api";

const EMPTY_FILTERS = { from: "", to: "", city: "" };

const TONE = {
  good: "bg-emerald-50 text-emerald-700",
  mid: "bg-amber-50 text-amber-700",
  bad: "bg-red-50 text-red-700",
  few: "bg-slate-100 text-slate-500",
};

const day = (iso) => iso.split("-").reverse().join(".");

function Status({ status, labels }) {
  if (!status) return <span className="text-soft">—</span>;
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE[status]}`}>{labels[status]}</span>;
}

function Section({ title, hint, children }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-lg font-bold text-ink">
        {title} {hint !== undefined && <span className="text-sm font-medium text-soft">{hint}</span>}
      </h2>
      {children}
    </section>
  );
}

function Table({ head, children }) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-panel text-left text-xs uppercase tracking-wide text-soft">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-3 py-2 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const None = ({ text = "Пока нет ответов." }) => <div className="card p-4 text-sm text-soft">{text}</div>;

function Response({ item, open, onToggle, onDelete, busy }) {
  return (
    <>
      <tr className="cursor-pointer border-t border-line align-top hover:bg-panel" onClick={onToggle}>
        <td className="whitespace-nowrap px-3 py-2">
          <button type="button" aria-expanded={open} className="font-semibold text-clinical">
            {open ? "▾" : "▸"} {day(item.date)}
          </button>
        </td>
        <td className="px-3 py-2">{item.cityName}</td>
        <td className="px-3 py-2">{item.roleName}</td>
        <td className="px-3 py-2 uppercase">{item.lang}</td>
        <td className="whitespace-nowrap px-3 py-2 text-xs text-soft">
          {Object.keys(item.deptScores).length === 0
            ? "—"
            : Object.entries(item.deptScores).map(([dept, score]) => (
                <div key={dept}>
                  {dept} <span className="font-semibold text-ink">{Math.round(score)}</span>
                </div>
              ))}
        </td>
        <td className="px-3 py-2">
          <div className="max-w-[240px] [overflow-wrap:anywhere]">{item.contact || "—"}</div>
        </td>
      </tr>
      {open && (
        <tr className="border-t border-line bg-panel/60">
          <td colSpan={6} className="px-4 py-3">
            <ul className="space-y-1.5">
              {item.qa.map((a) => (
                <li key={a.id}>
                  <span className="text-soft">
                    {a.id === "orders" ? "" : `${a.id}. `}
                    {a.question}
                  </span>{" "}
                  <span className={a.bad ? "font-semibold text-red-700" : "font-semibold text-ink"}>{a.answer}</span>
                </li>
              ))}
            </ul>
            {item.improve && (
              <p className="mt-3 whitespace-pre-wrap [overflow-wrap:anywhere]">
                <span className="text-soft">Пожелание: </span>
                {item.improve}
              </p>
            )}
            <button type="button" className="btn-danger mt-3" disabled={busy} onClick={onDelete}>
              {busy ? "Удаляю..." : "Удалить"}
            </button>
          </td>
        </tr>
      )}
    </>
  );
}

export default function AnketaPage() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [data, setData] = useState(null);
  const [items, setItems] = useState([]);
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState("");
  const [reload, setReload] = useState(0);
  const [updatedAt, setUpdatedAt] = useState(""); // HH:MM of the last successful load

  useEffect(() => {
    let current = true; // a slower answer for old filters must not overwrite a newer one
    Promise.all([anketaApi.summary(filters), anketaApi.responses(filters)])
      .then(([summary, responses]) => {
        if (!current) return;
        setData(summary);
        setItems(responses.items);
        setUpdatedAt(new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }));
        setError("");
      })
      .catch((e) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [filters, reload]);

  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));

  const remove = (item) => {
    if (!window.confirm(`Удалить ответ от ${day(item.date)} (${item.cityName}, ${item.roleName})? Он пропадёт из итогов.`)) return;
    setBusy(item.id);
    anketaApi
      .remove(item.id)
      .then(() => setReload((n) => n + 1))
      .catch((e) => setError(e.message))
      .finally(() => setBusy(""));
  };

  const labels = data?.statusLabels || {};

  return (
    <div>
      <h1 className="text-2xl font-extrabold text-ink">Анкета</h1>
      <p className="mt-1 text-sm text-soft">Ответы клиентов с albatros.uz/anketa.</p>

      <div className="card mt-4 flex flex-wrap items-end gap-3 p-4">
        <label>
          <span className="label">С</span>
          <input type="date" className="field" value={filters.from} onChange={set("from")} />
        </label>
        <label>
          <span className="label">По</span>
          <input type="date" className="field" value={filters.to} onChange={set("to")} />
        </label>
        <label>
          <span className="label">Город</span>
          <select className="field" value={filters.city} onChange={set("city")}>
            <option value="">Все города</option>
            {(data?.cities || []).map((name, i) => (
              <option key={name} value={String(i)}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn-ghost" onClick={() => setFilters(EMPTY_FILTERS)}>
          Сбросить
        </button>
        <button type="button" className="btn-ghost" onClick={() => setReload((n) => n + 1)}>
          Обновить
        </button>
        {updatedAt && <span className="pb-2.5 text-xs text-soft">Обновлено в {updatedAt}</span>}
        <a className="btn-primary ml-auto" href={anketaApi.reportUrl(filters)} download>
          Скачать PDF
        </a>
        {/* Always takes its line, so the card does not jump when a date is picked. */}
        <p className="-mt-2 w-full text-xs text-soft">{filters.from || filters.to ? "\u00a0" : "За всё время"}</p>
      </div>

      {error && <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {!data ? (
        !error && <div className="mt-6 text-soft">Загрузка...</div>
      ) : (
        <>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <div className="card p-4" data-testid="card-total">
              <div className="label">Всего анкет</div>
              <div className="text-3xl font-extrabold text-ink">{data.total}</div>
              <div className="mt-1 text-xs text-soft">
                {data.byRole.filter((r) => r.count).map((r) => `${r.name}: ${r.count}`).join(" · ")}
              </div>
              {data.total > 0 && <div className="mt-1 text-xs text-soft">Клиент с несколькими ролями считается в каждой.</div>}
            </div>
            <div className="card p-4" data-testid="card-overall">
              <div className="label">Общая оценка</div>
              <div className={data.overall.status === "few" ? "text-lg font-bold text-soft" : "text-3xl font-extrabold text-ink"}>
                {data.overall.score === null ? "—" : data.overall.score}
              </div>
              <div className="mt-1">
                <Status status={data.overall.status} labels={labels} />
              </div>
            </div>
            <div className="card p-4" data-testid="card-again">
              <div className="label">Выбрали бы снова</div>
              <div className="text-3xl font-extrabold text-ink">{data.again.pct === null ? "—" : `${data.again.pct}%`}</div>
              <div className="mt-1 text-xs text-soft">ответили на вопрос: {data.again.n}</div>
            </div>
          </div>

          <Section title="Отделы">
            <Table head={["Отдел", "Оценка", "Ответили", "Статус"]}>
              {data.departments.map((d) => (
                <tr key={d.name} className="border-t border-line">
                  <td className="px-3 py-2 font-semibold">{d.name}</td>
                  <td className={"px-3 py-2 " + (d.status === "few" ? "text-xs text-soft" : "font-bold")}>{d.score ?? "—"}</td>
                  <td className="px-3 py-2">{d.n}</td>
                  <td className="px-3 py-2">
                    <Status status={d.status} labels={labels} />
                  </td>
                </tr>
              ))}
            </Table>
          </Section>

          <Section title="По городам" hint="оценка (сколько ответили)">
            <Table head={["Отдел", ...data.cityTable.cities]}>
              {data.cityTable.rows.map((row) => (
                <tr key={row.dept} className="border-t border-line">
                  <td className="px-3 py-2 font-semibold">{row.dept}</td>
                  {row.cells.map((c, i) => (
                    <td key={i} className={"px-3 py-2 " + (c.status ? TONE[c.status] : "text-soft")}>
                      {c.n ? `${c.score} (${c.n})` : "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </Table>
          </Section>

          <Section title="По вопросам">
            <div className="grid gap-3 md:grid-cols-2">
              {data.questions.map((q, n) => (
                <div key={n} className="card p-4">
                  <div className="text-sm font-semibold text-ink">
                    {q.id && `${q.id}. `}
                    {q.text}
                  </div>
                  <div className="mb-2 text-xs text-soft">
                    ответили: {q.answered}
                    {q.multi && " · можно было выбрать несколько"}
                  </div>
                  {q.answers.map((a) => (
                    <div key={a.text} className="mb-1.5">
                      <div className="flex justify-between gap-3 text-xs">
                        <span>{a.text}</span>
                        <span className="whitespace-nowrap text-soft">
                          {a.count} · {a.pct}%
                        </span>
                      </div>
                      <div className="mt-0.5 h-1.5 rounded bg-panel">
                        <div className="h-full rounded bg-clinical" style={{ width: `${a.pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </Section>

          <Section title="Кому позвонить" hint={data.callList.length}>
            {data.callList.length === 0 ? (
              <None text="Плохих ответов нет." />
            ) : (
              <Table head={["Дата", "Город", "Роль", "Контакт", "Плохие ответы", "Пожелание"]}>
                {data.callList.map((c) => (
                  <tr key={c.id} className="border-t border-line align-top">
                    <td className="whitespace-nowrap px-3 py-2">{day(c.date)}</td>
                    <td className="px-3 py-2">{c.cityName}</td>
                    <td className="px-3 py-2">{c.roleName}</td>
                    <td className="px-3 py-2 font-semibold">
                      <div className="max-w-[200px] [overflow-wrap:anywhere]">{c.contact || "—"}</div>
                    </td>
                    <td className="px-3 py-2 text-red-700">{c.bad}</td>
                    <td className="px-3 py-2">
                      <div className="max-w-[280px] whitespace-pre-wrap [overflow-wrap:anywhere]">{c.improve || "—"}</div>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Section>

          <Section title="Пожелания" hint={data.wishes.length}>
            {data.wishes.length === 0 ? (
              <None text="Пожеланий пока нет." />
            ) : (
              <div className="card divide-y divide-line">
                {data.wishes.map((w) => (
                  <div key={w.id} className="p-3 text-sm">
                    <div className="text-xs text-soft">
                      {day(w.date)} · {w.cityName} · {w.roleName}
                    </div>
                    <div className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{w.improve}</div>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Все ответы" hint={items.length}>
            {items.length === 0 ? (
              <None />
            ) : (
              <Table head={["Дата", "Город", "Роль", "Язык", "Оценки по отделам", "Контакт"]}>
                {items.map((item) => (
                  <Response
                    key={item.id}
                    item={item}
                    open={open === item.id}
                    onToggle={() => setOpen((id) => (id === item.id ? "" : item.id))}
                    onDelete={() => remove(item)}
                    busy={busy === item.id}
                  />
                ))}
              </Table>
            )}
          </Section>
        </>
      )}
    </div>
  );
}
