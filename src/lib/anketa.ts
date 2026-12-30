import data from "@/data/anketa.json";

export type AnketaLang = "ru" | "uz";
export type AnketaOption = { ru: string; uz: string; points?: number | null; exclusive?: boolean };
export type AnketaQuestion = { id: string; dept?: string | null; multi?: boolean; ru: string; uz: string; answers: AnketaOption[] };
export type AnketaRole = { id: string; ru: string; uz: string; questions: AnketaQuestion[] };

type AnketaData = {
  cities: { ru: string; uz: string }[];
  roles: AnketaRole[];
  ordersQuestion: AnketaQuestion;
  labOrderQuestionIds: string[];
  common: AnketaQuestion[];
  ui: Record<AnketaLang, Record<string, string>>;
};

export const anketa = data as AnketaData;

/** An option index, or a list of them for a `multi` question. */
export type AnketaAnswer = number | number[];
export type AnketaAnswers = Record<string, AnketaAnswer>;

export type AnketaSection = { key: string; kind: "role" | "orders" | "common"; role?: AnketaRole; questions: AnketaQuestion[] };

export function findRole(roleId: unknown): AnketaRole | undefined {
  return anketa.roles.find((r) => r.id === roleId);
}

/** Known roles only, each once, in survey order. */
export function sortRoles(roleIds: readonly unknown[]): string[] {
  return anketa.roles.filter((r) => roleIds.includes(r.id)).map((r) => r.id);
}

/**
 * Which questions a respondent sees, in order, for their roles and (for a lab
 * head who is not also the pharmacist) the answer to "do you order reagents
 * yourself" (0 = yes). Used by both the form and the API so they cannot
 * disagree.
 */
export function sectionsFor(roleIds: readonly string[], ordersAnswer: unknown): AnketaSection[] {
  const roles = anketa.roles.filter((r) => roleIds.includes(r.id));
  if (!roles.length) return [];
  const sections: AnketaSection[] = [];
  for (const role of roles) {
    // With the pharmacist role their whole block is shown, so there is nothing to ask.
    const asksOrders = role.id === "lab" && !roleIds.includes("orders");
    sections.push({
      key: role.id,
      kind: "role",
      role,
      questions: asksOrders ? [...role.questions, anketa.ordersQuestion] : role.questions,
    });
    if (asksOrders && ordersAnswer === 0) {
      const all = anketa.roles.flatMap((r) => r.questions);
      sections.push({
        key: "lab-orders",
        kind: "orders",
        questions: anketa.labOrderQuestionIds.map((id) => all.find((q) => q.id === id)!),
      });
    }
  }
  sections.push({ key: "common", kind: "common", questions: anketa.common });
  return sections;
}

export function questionsFor(roleIds: readonly string[], ordersAnswer?: unknown): AnketaQuestion[] {
  return sectionsFor(roleIds, ordersAnswer).flatMap((s) => s.questions);
}

/** Ticks or unticks a role. Unticking drops the answers to the questions that left with it. */
export function toggleRole(roleIds: readonly string[], roleId: string, answers: AnketaAnswers) {
  const ticked = roleIds.includes(roleId);
  const roles = sortRoles(ticked ? roleIds.filter((r) => r !== roleId) : [...roleIds, roleId]);
  if (!ticked) return { roles, answers };
  const keep = new Set([...questionsFor(roles, answers.orders), ...anketa.common].map((q) => q.id));
  // Remembered while the pharmacist role hides the question.
  if (roles.includes("lab")) keep.add(anketa.ordersQuestion.id);
  return { roles, answers: Object.fromEntries(Object.entries(answers).filter(([id]) => keep.has(id))) as AnketaAnswers };
}

/** Ticks or unticks an option of a `multi` question; an `exclusive` option stands alone. */
export function toggleOption(question: AnketaQuestion, current: AnketaAnswer | undefined, index: number): number[] {
  const chosen = Array.isArray(current) ? current : [];
  if (chosen.includes(index)) return chosen.filter((i) => i !== index);
  if (question.answers[index]?.exclusive) return [index];
  return [...chosen.filter((i) => !question.answers[i]?.exclusive), index].sort((a, b) => a - b);
}

export function isAnswered(answer: AnketaAnswer | undefined): boolean {
  return Array.isArray(answer) ? answer.length > 0 : answer !== undefined;
}

const isIndex = (v: unknown, length: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v < length;

/** The roles of a submitted answer in survey order, or null unless it is a non-empty list of distinct known roles. */
export function cleanRoles(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.length) return null;
  const roles = sortRoles(value);
  return roles.length === value.length ? roles : null;
}

/** Exactly the questions these roles are shown, each with real options, or null. */
export function cleanAnswers(roleIds: readonly string[], given: Record<string, unknown>): AnketaAnswers | null {
  const questions = questionsFor(roleIds, given[anketa.ordersQuestion.id]);
  if (Object.keys(given).length !== questions.length) return null;
  const clean: AnketaAnswers = {};
  for (const q of questions) {
    const value = Object.prototype.hasOwnProperty.call(given, q.id) ? given[q.id] : undefined;
    const size = q.answers.length;
    if (!q.multi) {
      if (!isIndex(value, size)) return null;
      clean[q.id] = value;
      continue;
    }
    if (!Array.isArray(value) || !value.length || !value.every((i): i is number => isIndex(i, size))) return null;
    if (new Set(value).size !== value.length) return null;
    if (value.length > 1 && value.some((i) => q.answers[i].exclusive)) return null;
    clean[q.id] = [...value].sort((a, b) => a - b);
  }
  return clean;
}
