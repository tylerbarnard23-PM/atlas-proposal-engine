import { notFound, redirect } from "next/navigation";
import { STAGE_SECTIONS, sectionHref, type Stage } from "@/lib/legacyRoutes";
import { StageSection } from "@/components/engagement/StageSection";

// Task 3: a stage opens on its first section. The query is kept (a link may carry one). Task 7: a stage that is one
// screen (Proposal: its first section has no id) renders here instead of redirecting.
export default async function StagePage({ params, searchParams }: { params: Promise<{ stage: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { stage } = await params;
  if (!(stage in STAGE_SECTIONS)) notFound();
  const first = STAGE_SECTIONS[stage as Stage][0].id;
  if (!first) return <StageSection id={`${stage}/`} />;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) for (const one of Array.isArray(v) ? v : v === undefined ? [] : [v]) q.append(k, one);
  const query = q.toString();
  redirect(query ? `${sectionHref(stage as Stage)}?${query}` : sectionHref(stage as Stage));
}
