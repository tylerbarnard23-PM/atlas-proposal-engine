import { notFound } from "next/navigation";
import { STAGE_SECTIONS, type Stage } from "@/lib/legacyRoutes";
import { StageSection } from "@/components/engagement/StageSection";

// Task 3: one section of an engagement stage. It renders the page it replaces, unchanged.
export default async function SectionPage({ params }: { params: Promise<{ stage: string; section: string }> }) {
  const { stage, section } = await params;
  if (!(stage in STAGE_SECTIONS) || !STAGE_SECTIONS[stage as Stage].some((s) => s.id === section)) notFound();
  return <StageSection id={`${stage}/${section}`} />;
}
