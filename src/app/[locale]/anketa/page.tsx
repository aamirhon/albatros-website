import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { pageMetadata } from "@/lib/seo";
import { anketa, type AnketaLang } from "@/lib/anketa";
import { AnketaForm } from "./AnketaForm";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const lang: AnketaLang = locale === "uz" ? "uz" : "ru";
  return {
    ...pageMetadata({
      locale: lang,
      path: "/anketa",
      title: anketa.ui[lang].h1,
      description: anketa.ui[lang].intro,
    }),
    robots: { index: false, follow: false },
  };
}

export default async function AnketaPage({ params }: Props) {
  const { locale } = await params;
  // The survey exists in Russian and Uzbek only.
  if (locale === "en") redirect("/anketa");
  return <AnketaForm lang={locale === "uz" ? "uz" : "ru"} />;
}
