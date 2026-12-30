"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { anketa, findRole, questionsFor, sectionsFor, type AnketaLang } from "@/lib/anketa";

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    ym?: (...args: unknown[]) => void;
  }
}

const YM_ID = Number(process.env.NEXT_PUBLIC_YM_ID || "110885927");
const STORAGE_KEY = "albatros-anketa-v1";

type State = {
  city?: number;
  role?: string;
  answers: Record<string, number>;
  improve: string;
  contact: string;
  sent: boolean;
};

const EMPTY: State = { answers: {}, improve: "", contact: "", sent: false };

// Texts that need a number or are not part of anketa.json.
const TEXT = {
  ru: {
    brand: "Альбатрос",
    count: (done: number, total: number) => `Отвечено ${done} из ${total}`,
    missing: (n: number) => {
      const one = n % 10 === 1 && n % 100 !== 11;
      const few = [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100);
      return `Ответьте, пожалуйста, ещё на ${n} ${one ? "вопрос" : few ? "вопроса" : "вопросов"}.`;
    },
    sending: "Отправляем…",
    failed: "Не удалось отправить. Проверьте интернет и попробуйте ещё раз.",
  },
  uz: {
    brand: "Albatros",
    count: (done: number, total: number) => `${total} ta savoldan ${done} tasiga javob berildi`,
    missing: (n: number) => `Iltimos, yana ${n} ta savolga javob bering.`,
    sending: "Yuborilmoqda…",
    failed: "Yuborib bólmadi. Internetni tekşirib, qayta urinib kóring.",
  },
};

// Sizes are divided by the site-wide html zoom (0.9) so that the rendered page
// matches the approved preview.
const card = "rounded-2xl border bg-bg-card px-[18px] py-5 shadow-[0_1px_2px_rgba(16,40,90,0.04)]";
const heading = "mt-6 font-display text-[14.5px] font-bold uppercase tracking-wide text-text-primary";
const field =
  "w-full rounded-xl border-[1.5px] border-bg-border bg-white p-3 text-[18px] text-text-primary focus:border-brand-red focus:outline-none";

function Question({
  id,
  title,
  options,
  value,
  onPick,
  missing,
  columns,
}: {
  id: string;
  title: string;
  options: string[];
  value: number | undefined;
  onPick: (i: number) => void;
  missing: boolean;
  columns?: 2;
}) {
  return (
    <div id={`q-${id}`} data-missing={missing || undefined} className={cn(card, missing ? "border-brand-red ring-[3px] ring-[#FDECEC]" : "border-bg-border")}>
      <p id={`t-${id}`} className="mb-3 text-[18px] font-semibold leading-snug text-text-primary">
        {title}
      </p>
      <div role="radiogroup" aria-labelledby={`t-${id}`} aria-invalid={missing} className={cn("grid gap-2", columns === 2 && "grid-cols-2")}>
        {options.map((option, i) => {
          const on = value === i;
          return (
            <label
              key={i}
              className={cn(
                "flex min-h-[52px] min-w-0 cursor-pointer items-center gap-3 rounded-xl border-[1.5px] px-3.5 py-2.5 text-[16.5px] leading-snug text-text-primary",
                "has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#8FB4F0]",
                on ? "border-brand-red bg-[#FDECEC] font-semibold" : "border-bg-border bg-white",
              )}
            >
              <input type="radio" name={id} value={i} checked={on} onChange={() => onPick(i)} className="sr-only" />
              <span
                aria-hidden="true"
                className={cn(
                  "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2",
                  on ? "border-brand-red bg-brand-red" : "border-[#C3CDDD] bg-white",
                )}
              >
                {on && <Check className="h-3 w-3 text-white" strokeWidth={4} />}
              </span>
              <span className="min-w-0 break-words">{option}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

function restore(): State {
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "null");
    if (!raw || typeof raw !== "object") return EMPTY;
    return {
      city: Number.isInteger(raw.city) ? raw.city : undefined,
      role: findRole(raw.role) ? raw.role : undefined,
      answers: raw.answers && typeof raw.answers === "object" ? raw.answers : {},
      improve: typeof raw.improve === "string" ? raw.improve : "",
      contact: typeof raw.contact === "string" ? raw.contact : "",
      sent: raw.sent === true,
    };
  } catch {
    return EMPTY;
  }
}

export function AnketaForm({ lang }: { lang: AnketaLang }) {
  const ui = anketa.ui[lang];
  const text = TEXT[lang];

  const [state, setState] = useState<State>(EMPTY);
  const [restored, setRestored] = useState(false);
  const [asked, setAsked] = useState<string[]>([]); // ids that were empty at the last submit
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [website, setWebsite] = useState(""); // honeypot

  // The language switcher reloads the page, so answers live in sessionStorage.
  useEffect(() => {
    setState(restore());
    setRestored(true);
  }, []);
  useEffect(() => {
    if (!restored) return;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  }, [state, restored]);

  const { city, role, answers } = state;
  const sections = role ? sectionsFor(role, answers.orders) : [];
  const questions = role ? questionsFor(role, answers.orders) : [];
  const required = ["city", "role", ...questions.map((q) => q.id)];
  const answered = (id: string) =>
    id === "city" ? city !== undefined : id === "role" ? role !== undefined : answers[id] !== undefined;
  const done = required.filter(answered).length;
  const stillMissing = asked.filter((id) => required.includes(id) && !answered(id));
  const progress = state.sent ? 100 : role ? (done / required.length) * 100 : 0;

  const pickCity = (i: number) => setState((s) => ({ ...s, city: i }));
  const pickRole = (i: number) => {
    const next = anketa.roles[i].id;
    setState((s) => (s.role === next ? s : { ...s, role: next, answers: {} }));
  };
  const pick = (id: string, i: number) => setState((s) => ({ ...s, answers: { ...s.answers, [id]: i } }));

  async function submit() {
    if (sending) return;
    const empty = required.filter((id) => !answered(id));
    setAsked(empty);
    if (empty.length) {
      document.getElementById(`q-${empty[0]}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setSending(true);
    setFailed(false);
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 20000);
    try {
      const res = await fetch("/api/anketa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: abort.signal,
        body: JSON.stringify({
          lang,
          city,
          role,
          // only the questions this respondent actually sees
          answers: Object.fromEntries(questions.map((q) => [q.id, answers[q.id]])),
          improve: state.improve,
          contact: state.contact,
          website,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) throw new Error("not saved");
      setState({ ...EMPTY, sent: true });
      window.scrollTo({ top: 0 });
      try {
        window.gtag?.("event", "anketa_submit", {
          role: findRole(role)?.ru,
          city: anketa.cities[city!]?.ru,
          page_locale: lang,
        });
        window.ym?.(YM_ID, "reachGoal", "anketa_submit");
      } catch {}
    } catch {
      setFailed(true);
    } finally {
      clearTimeout(timer);
      setSending(false);
    }
  }

  const [before, after] = ui.h1.split(text.brand);

  return (
    <div className="pb-12 pt-[calc(4rem+28px)] md:pt-[calc(5rem+28px)]">
      {/* 1px below the header height: the header has a bottom border */}
      <div aria-hidden="true" className="fixed inset-x-0 top-[65px] z-40 h-[3px] bg-bg-border md:top-[81px]">
        <div className="h-full bg-brand-red transition-[width] duration-300" style={{ width: `${progress}%` }} />
      </div>

      <div className="mx-auto w-full max-w-[712px] px-4">
        <h1 className="mb-4 font-display text-[clamp(31px,8.9vw,49px)] font-extrabold leading-[1.12] text-text-primary">
          {before}
          <span className="grad-text inline-block">{text.brand}</span>
          {after}
        </h1>
        <p className="max-w-[34em] text-[18px] leading-normal text-text-secondary">{ui.intro}</p>
        <p aria-live="polite" className="mt-5 min-h-[20px] font-display text-[13.5px] font-bold uppercase tracking-wide text-brand-blue">
          {!state.sent && role ? text.count(done, required.length) : ""}
        </p>

        {state.sent ? (
          <div className="py-16 text-center">
            <div className="mx-auto mb-5 grid h-[72px] w-[72px] place-items-center rounded-full bg-[#FDECEC]">
              <Check className="h-8 w-8 text-brand-red" strokeWidth={2.5} />
            </div>
            <h2 className="font-display text-[29px] font-extrabold text-text-primary">{ui.thanks}</h2>
            <p className="mt-2 text-[18px] text-text-secondary">{ui.got}</p>
          </div>
        ) : (
          <form
            noValidate
            className="mt-2 flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <Question
              id="city"
              title={ui.cityQ}
              options={anketa.cities.map((c) => c[lang])}
              value={city}
              onPick={pickCity}
              missing={stillMissing.includes("city")}
              columns={2}
            />
            <Question
              id="role"
              title={ui.roleQ}
              options={anketa.roles.map((r) => r[lang])}
              value={role === undefined ? undefined : anketa.roles.findIndex((r) => r.id === role)}
              onPick={pickRole}
              missing={stillMissing.includes("role")}
            />

            {sections.map((section) => (
              <div key={section.key} className="contents">
                <h2 className={heading}>
                  {section.key === "role" ? findRole(role)![lang] : section.key === "orders" ? ui.orderSec : ui.common}
                </h2>
                {section.questions.map((q) => (
                  <Question
                    key={q.id}
                    id={q.id}
                    title={q[lang]}
                    options={q.answers.map((a) => a[lang])}
                    value={answers[q.id]}
                    onPick={(i) => pick(q.id, i)}
                    missing={stillMissing.includes(q.id)}
                  />
                ))}
              </div>
            ))}

            {role && (
              <>
                <h2 className={heading}>{ui.opt}</h2>
                <div className={cn(card, "border-bg-border")}>
                  <label htmlFor="improve" className="mb-2.5 block text-[18px] font-semibold leading-snug text-text-primary">
                    {ui.improve} <small className="text-[15px] font-normal text-text-muted">{ui.optSmall}</small>
                  </label>
                  <textarea
                    id="improve"
                    rows={3}
                    maxLength={1000}
                    value={state.improve}
                    onChange={(e) => setState((s) => ({ ...s, improve: e.target.value }))}
                    className={field}
                  />
                </div>
                <div className={cn(card, "border-bg-border")}>
                  <label htmlFor="contact" className="mb-2.5 block text-[18px] font-semibold leading-snug text-text-primary">
                    {ui.contact} <small className="text-[15px] font-normal text-text-muted">{ui.optSmall}</small>
                  </label>
                  <input
                    id="contact"
                    maxLength={300}
                    autoComplete="off"
                    value={state.contact}
                    onChange={(e) => setState((s) => ({ ...s, contact: e.target.value }))}
                    className={cn(field, "min-h-[52px]")}
                  />
                </div>

                <div aria-hidden="true" className="absolute left-[-9999px] top-0">
                  <label htmlFor="website">Website</label>
                  <input
                    id="website"
                    name="website"
                    tabIndex={-1}
                    autoComplete="off"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                  />
                </div>

                <p role="alert" className="min-h-[22px] text-[15.5px] font-semibold text-brand-red">
                  {stillMissing.length ? text.missing(stillMissing.length) : failed ? text.failed : ""}
                </p>
                <button
                  type="submit"
                  disabled={sending}
                  className="min-h-[60px] rounded-xl bg-gradient-to-br from-[#B5141B] to-[#ED1C24] text-[18px] font-semibold text-white transition-opacity disabled:opacity-60"
                >
                  {sending ? text.sending : ui.send}
                </button>
                <p className="text-center text-[14.5px] text-text-muted">{ui.legal}</p>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
