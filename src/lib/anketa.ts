import data from "@/data/anketa.json";

export type AnketaLang = "ru" | "uz";
export type AnketaOption = { ru: string; uz: string; points?: number | null };
export type AnketaQuestion = { id: string; dept?: string | null; ru: string; uz: string; answers: AnketaOption[] };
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

export type AnketaSection = { key: "role" | "orders" | "common"; questions: AnketaQuestion[] };

export function findRole(roleId: unknown): AnketaRole | undefined {
  return anketa.roles.find((r) => r.id === roleId);
}

/**
 * Which questions a respondent sees, in order, for a role and (for the lab
 * head) the answer to "do you order reagents yourself" (0 = yes). Used by both
 * the form and the API so they cannot disagree.
 */
export function sectionsFor(roleId: string, ordersAnswer: number | undefined): AnketaSection[] {
  const role = findRole(roleId);
  if (!role) return [];
  const isLab = role.id === "lab";
  const sections: AnketaSection[] = [
    { key: "role", questions: isLab ? [...role.questions, anketa.ordersQuestion] : role.questions },
  ];
  if (isLab && ordersAnswer === 0) {
    const all = anketa.roles.flatMap((r) => r.questions);
    sections.push({
      key: "orders",
      questions: anketa.labOrderQuestionIds.map((id) => all.find((q) => q.id === id)!),
    });
  }
  sections.push({ key: "common", questions: anketa.common });
  return sections;
}

export function questionsFor(roleId: string, ordersAnswer: number | undefined): AnketaQuestion[] {
  return sectionsFor(roleId, ordersAnswer).flatMap((s) => s.questions);
}
