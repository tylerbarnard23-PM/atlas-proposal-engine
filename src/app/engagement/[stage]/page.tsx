import { notFound, redirect } from "next/navigation";
import { STAGE_SECTIONS, sectionHref, type Stage } from "@/lib/legacyRoutes";

// Task 3: a stage opens on its first section. The query is kept (a link may carry one).
export default async function StagePage({ params, searchParams }: { params: Promise<{ stage: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { stage } = await params;
  if (!(stage in STAGE_SECTIONS)) notFound();
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) for (const one of Array.isArray(v) ? v : v === undefined ? [] : [v]) q.append(k, one);
  const query = q.toString();
  redirect(query ? `${sectionHref(stage as Stage)}?${query}` : sectionHref(stage as Stage));
}
