// Portfolio › Exposure's presentation rules, kept out of the component so they are tested on their own.
// Launch configuration (docs/roadmap/LAUNCH_CONFIGURATION.md): no setup text, no source jargon, no empty chart.
import type { DimensionExposure, ExposureBucket, ExposureDimension, IndustryLevel } from "@/engines/exposureEngine";

export const DIMENSIONS: { id: ExposureDimension; label: string; note: string }[] = [
  { id: "asset_class", label: "Asset class", note: "As recorded on each holding; funds count whole, at fund level. Matches the allocation desk." },
  { id: "industry", label: "Industry", note: "Each company's industry code (SIC) as its source states it, or your own category. Funds aren't spread by industry." },
  { id: "geography", label: "Geography (issuer)", note: "The issuer's country as recorded, and funds' holdings by issuer country where they are recorded. Not economic exposure." },
  { id: "currency", label: "Currency", note: "Denomination for direct holdings; for funds, their underlying currencies where their holdings are recorded, otherwise the fund's denomination." },
];

export const LEVELS: { id: IndustryLevel; label: string }[] = [
  { id: "division", label: "Division" },
  { id: "major_group", label: "Major group" },
  { id: "industry", label: "Industry" },
];

/** The tabs to offer: asset class always; another dimension only where it applies to something held. */
export const dimensionTabs = (dimensions: Record<ExposureDimension, DimensionExposure>) =>
  DIMENSIONS.filter((d) => d.id === "asset_class" || dimensions[d.id].coverage.current != null || dimensions[d.id].coverage.proposed != null);

/** Whether a dimension has anything known to chart. With nothing known, the screen lists what to review instead. */
export const hasKnownData = (view: DimensionExposure) => view.dimension === "asset_class" || !!view.coverage.current || !!view.coverage.proposed;

/** SIC divisions and major groups mean something only when a SIC-coded industry is recorded. */
export const industryLevelsApply = (buckets: ExposureBucket[]) => buckets.some((b) => b.id.startsWith("sic"));
