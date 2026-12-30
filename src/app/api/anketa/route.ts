import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { anketa, findRole, questionsFor } from "@/lib/anketa";
import { appendAnswer } from "@/lib/anketaStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 20_000;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 20; // a whole clinic may share one IP
const hits = new Map<string, number[]>();

function overLimit(ip: string): boolean {
  const now = Date.now();
  if (hits.size > 5000) {
    hits.forEach((times, key) => {
      if (times.every((t) => now - t >= WINDOW_MS)) hits.delete(key);
    });
  }
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  return false;
}

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

const isIndex = (v: unknown, length: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v < length;

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return fail("too_large", 400);
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail("bad_request", 400);
  } catch {
    return fail("bad_request", 400);
  }

  // Honeypot: people never see this field. Pretend it worked, save nothing.
  if (typeof body.website === "string" && body.website !== "") return NextResponse.json({ ok: true });

  const { lang, city, role, answers, improve = "", contact = "" } = body;
  if (lang !== "ru" && lang !== "uz") return fail("bad_lang", 400);
  if (!isIndex(city, anketa.cities.length)) return fail("bad_city", 400);
  if (!findRole(role)) return fail("bad_role", 400);
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return fail("bad_answers", 400);
  if (typeof improve !== "string" || typeof contact !== "string") return fail("bad_text", 400);

  // Exactly the questions this role and branch are shown, each with a real option.
  const given = answers as Record<string, unknown>;
  const questions = questionsFor(role as string, given.orders as number | undefined);
  if (Object.keys(given).length !== questions.length) return fail("bad_answers", 400);
  const clean: Record<string, number> = {};
  for (const q of questions) {
    const value = Object.prototype.hasOwnProperty.call(given, q.id) ? given[q.id] : undefined;
    if (!isIndex(value, q.answers.length)) return fail("bad_answers", 400);
    clean[q.id] = value;
  }

  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0].trim();
  if (overLimit(forwarded || request.headers.get("x-real-ip") || "unknown")) return fail("too_many", 429);

  const line = JSON.stringify({
    id: randomUUID(),
    ts: new Date().toISOString(),
    lang,
    city,
    role,
    answers: clean,
    improve: improve.trim().slice(0, 1000),
    contact: contact.trim().slice(0, 300),
  });
  try {
    await appendAnswer(line);
  } catch (e) {
    // Keep the answer recoverable from the server log.
    // eslint-disable-next-line no-console
    console.error("[anketa] answer NOT saved:", line, e instanceof Error ? e.message : "unknown");
    return fail("not_saved", 500);
  }
  return NextResponse.json({ ok: true });
}
