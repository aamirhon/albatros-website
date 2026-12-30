"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { getPathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import {
  anketa,
  findRole,
  isAnswered,
  questionsFor,
  sectionsFor,
  sortRoles,
  toggleOption,
  toggleRole,
  type AnketaAnswer,
  type AnketaAnswers,
  type AnketaLang,
  type AnketaQuestion,
} from "@/lib/anketa";

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    ym?: (...args: unknown[]) => void;
  }
}

const YM_ID = Number(process.env.NEXT_PUBLIC_YM_ID || "110885927");
const STORAGE_KEY = "albatros-anketa-v2";

type State = {
  picked?: AnketaLang; // chosen on the first screen
  city?: number;
  roles: string[];
  answers: AnketaAnswers;
  improve: string;
  contact: string;
  sent: boolean;
};

const EMPTY: State = { roles: [], answers: {}, improve: "", contact: "", sent: false };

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
    several: "Можно выбрать несколько",
    sending: "Отправляем…",
    failed: "Не удалось отправить. Проверьте интернет и попробуйте ещё раз.",
  },
  uz: {
    brand: "Albatros",
    count: (done: number, total: number) => `${total} ta savoldan ${done} tasiga javob berildi`,
    missing: (n: number) => `Iltimos, yana ${n} ta savolga javob bering.`,
    several: "Bir neçtasini tanlaş mumkin",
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
  several,
}: {
  id: string;
  title: string;
  options: string[];
  value: AnketaAnswer | undefined;
  onPick: (i: number) => void;
  missing: boolean;
  columns?: 2;
  several?: string; // hint text; its presence makes the question multi-choice
}) {
  return (
    <div id={`q-${id}`} data-missing={missing || undefined} className={cn(card, missing ? "border-brand-red ring-[3px] ring-[#FDECEC]" : "border-bg-border")}>
      <p id={`t-${id}`} className={cn("text-[18px] font-semibold leading-snug text-text-primary", several ? "mb-1" : "mb-3")}>
        {title}
      </p>
      {several && (
        <p id={`h-${id}`} className="mb-3 text-[15px] text-text-muted">
          {several}
        </p>
      )}
      <div
        role={several ? "group" : "radiogroup"}
        aria-labelledby={`t-${id}`}
        aria-describedby={several ? `h-${id}` : undefined}
        aria-invalid={missing}
        className={cn("grid gap-2", columns === 2 && "grid-cols-2")}
      >
        {options.map((option, i) => {
          const on = Array.isArray(value) ? value.includes(i) : value === i;
          return (
            <label
              key={i}
              className={cn(
                "flex min-h-[52px] min-w-0 cursor-pointer items-center gap-3 rounded-xl border-[1.5px] px-3.5 py-2.5 text-[16.5px] leading-snug text-text-primary",
                "has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#8FB4F0]",
                on ? "border-brand-red bg-[#FDECEC] font-semibold" : "border-bg-border bg-white",
              )}
            >
              <input type={several ? "checkbox" : "radio"} name={id} value={i} checked={on} onChange={() => onPick(i)} className="sr-only" />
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
      picked: raw.picked === "ru" || raw.picked === "uz" ? raw.picked : undefined,
      city: Number.isInteger(raw.city) ? raw.city : undefined,
      roles: Array.isArray(raw.roles) ? sortRoles(raw.roles) : [],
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
  // After the thank-you screen has replaced the form (not before: the long page
  // is still there then). Instant, as html has scroll-behavior: smooth.
  useEffect(() => {
    if (state.sent) window.scrollTo({ top: 0, behavior: "instant" });
  }, [state.sent]);

  const { city, roles, answers } = state;
  const hasRole = roles.length > 0;
  const sections = sectionsFor(roles, answers.orders);
  const questions = questionsFor(roles, answers.orders);
  const required = ["city", "role", ...questions.map((q) => q.id)];
  const answered = (id: string) =>
    id === "city" ? city !== undefined : id === "role" ? hasRole : isAnswered(answers[id]);
  const done = required.filter(answered).length;
  const stillMissing = asked.filter((id) => required.includes(id) && !answered(id));
  const progress = hasRole ? (done / required.length) * 100 : 0;

  const pickCity = (i: number) => setState((s) => ({ ...s, city: i }));
  const pickRole = (i: number) => setState((s) => ({ ...s, ...toggleRole(s.roles, anketa.roles[i].id, s.answers) }));
  const pick = (q: AnketaQuestion, i: number) =>
    setState((s) => ({ ...s, answers: { ...s.answers, [q.id]: q.multi ? toggleOption(q, s.answers[q.id], i) : i } }));

  function chooseLanguage(picked: AnketaLang) {
    // From storage, not from this page's state: the visitor may have come back
    // here with the browser's Back button after answering in the other language.
    const next = { ...restore(), picked };
    if (picked === lang) {
      setState(next);
      return;
    }
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {}
    // As the header switcher does; the other language's header and footer come with the page.
    document.cookie = `NEXT_LOCALE=${picked}; path=/; max-age=31536000; SameSite=Lax`;
    window.location.replace(getPathname({ href: "/anketa", locale: picked }) + window.location.search);
  }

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
          roles,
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
      try {
        window.gtag?.("event", "anketa_submit", {
          role: roles.map((id) => findRole(id)?.ru).join(", "),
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

  // Nothing until sessionStorage is read: which screen to show depends on it.
  if (!restored) return <div className="min-h-[calc(100dvh/0.9)]" />;

  if (state.sent) {
    // Exactly one screen high (viewport units are not compensated for the html
    // zoom), so the text is centred on the screen and the footer is below it.
    return (
      <div className="flex min-h-[calc(100dvh/0.9)] flex-col items-center justify-center px-4 text-center">
        <h2 className="font-display text-[29px] font-extrabold text-text-primary">{ui.thanks}</h2>
        <p className="mt-2 text-[18px] text-text-secondary">{ui.got}</p>
      </div>
    );
  }

  const [before, after] = ui.h1.split(text.brand);
  const title = (
    <>
      {before}
      <span className="grad-text inline-block">{text.brand}</span>
      {after}
    </>
  );
  const titleStyle = "font-display text-[clamp(31px,8.9vw,49px)] font-extrabold leading-[1.12] text-text-primary";

  // The first screen, also when this address is not in the chosen language.
  if (state.picked !== lang) {
    return (
      <div className="flex min-h-[calc(100dvh/0.9)] flex-col items-center justify-center px-4 pt-16 text-center md:pt-20">
        <h1 className={cn(titleStyle, "max-w-[712px]")}>{title}</h1>
        <p className="mt-5 text-[18px] text-text-secondary">
          <span lang="ru">Выберите язык</span> / <span lang="uz">Tilni tanlang</span>
        </p>
        <div className="mt-6 flex w-full max-w-[360px] flex-col gap-3">
          {(["ru", "uz"] as const).map((l) => (
            <button
              key={l}
              type="button"
              lang={l}
              onClick={() => chooseLanguage(l)}
              className="min-h-[64px] rounded-xl bg-gradient-to-br from-[#B5141B] to-[#ED1C24] text-[20px] font-semibold text-white"
            >
              {l === "ru" ? "Русский" : "Ózbekça"}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="pb-12 pt-[calc(4rem+28px)] md:pt-[calc(5rem+28px)]">
      {/* 1px below the header height: the header has a bottom border */}
      <div aria-hidden="true" className="fixed inset-x-0 top-[65px] z-40 h-[3px] bg-bg-border md:top-[81px]">
        <div className="h-full bg-brand-red transition-[width] duration-300" style={{ width: `${progress}%` }} />
      </div>

      <div className="mx-auto w-full max-w-[712px] px-4">
        <h1 className={cn(titleStyle, "mb-4")}>{title}</h1>
        <p className="max-w-[34em] text-[18px] leading-normal text-text-secondary">{ui.intro}</p>
        <p aria-live="polite" className="mt-5 min-h-[20px] font-display text-[13.5px] font-bold uppercase tracking-wide text-brand-blue">
          {hasRole ? text.count(done, required.length) : ""}
        </p>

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
            value={anketa.roles.flatMap((r, i) => (roles.includes(r.id) ? [i] : []))}
            several={text.several}
            onPick={pickRole}
            missing={stillMissing.includes("role")}
          />

          {sections.map((section) => (
            <div key={section.key} className="contents">
              <h2 className={heading}>
                {section.kind === "role" ? section.role![lang] : section.kind === "orders" ? ui.orderSec : ui.common}
              </h2>
              {section.questions.map((q) => (
                <Question
                  key={q.id}
                  id={q.id}
                  title={q[lang]}
                  options={q.answers.map((a) => a[lang])}
                  value={answers[q.id]}
                  several={q.multi ? text.several : undefined}
                  onPick={(i) => pick(q, i)}
                  missing={stillMissing.includes(q.id)}
                />
              ))}
            </div>
          ))}

          {hasRole && (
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
      </div>
    </div>
  );
}
