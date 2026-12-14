import type { FundDimension, FundExposure } from "@/domain/classification";

// SEC Form N-PORT (PR 3): a fund's reported holdings, read from the filing's primary_doc.xml. Weights are summed from
// the long positions as the fund codes them (asset category, issuer category, country, currency); the share of net
// assets those positions cover is the coverage, and the rest stays "Not available". Short and leveraged positions
// are not modelled: a filing whose long positions exceed net assets is refused rather than reported.

export interface NportPosition {
  name: string;
  cusip?: string;
  isin?: string;
  pct: number;
  long: boolean;
  assetCat?: string;
  issuerCat?: string;
  country?: string;
  currency?: string;
}

export interface ParsedNport {
  seriesId: string;
  reportDate: string;
  netAssets: number;
  positions: NportPosition[];
  exposure: { ok: true; fund: FundExposure } | { ok: false; reason: string };
}

const CAVEAT = "As reported by the fund in its N-PORT filing. Filer-reported data, not reviewed by Stratovell.";
/** Rounding in a filing can put fully invested funds a little over 100%; beyond this it is leverage. */
const ROUNDING_ALLOWANCE = 0.5;
const TOP_HOLDINGS = 10;

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();
const tag = (xml: string, name: string): string | undefined => {
  const m = new RegExp(`<(?:[\\w-]+:)?${name}>([^<]*)</(?:[\\w-]+:)?${name}>`).exec(xml);
  return m ? decode(m[1]) : undefined;
};
const attr = (xml: string, element: string, name: string): string | undefined => {
  const m = new RegExp(`<(?:[\\w-]+:)?${element}\\b[^>]*\\b${name}="([^"]*)"`).exec(xml);
  return m ? decode(m[1]) : undefined;
};
const round = (x: number) => Math.round(x * 10_000) / 10_000;

export function parseNport(xml: string): ParsedNport | null {
  const genInfo = /<(?:[\w-]+:)?genInfo>([\s\S]*?)<\/(?:[\w-]+:)?genInfo>/.exec(xml)?.[1];
  const fundInfo = /<(?:[\w-]+:)?fundInfo>([\s\S]*?)<\/(?:[\w-]+:)?fundInfo>/.exec(xml)?.[1];
  if (!genInfo || !fundInfo) return null;
  const seriesId = tag(genInfo, "seriesId");
  const reportDate = tag(genInfo, "repPdDate");
  const netAssets = Number(tag(fundInfo, "netAssets"));
  if (!seriesId || !reportDate || !/^\d{4}-\d{2}-\d{2}$/.test(reportDate) || !Number.isFinite(netAssets) || netAssets <= 0) return null;

  const positions: NportPosition[] = [];
  for (const m of xml.matchAll(/<(?:[\w-]+:)?invstOrSec>([\s\S]*?)<\/(?:[\w-]+:)?invstOrSec>/g)) {
    const p = m[1];
    const pct = Number(tag(p, "pctVal"));
    if (!Number.isFinite(pct)) return null;
    positions.push({
      name: tag(p, "name") ?? tag(p, "title") ?? "Unnamed holding",
      cusip: tag(p, "cusip")?.replace(/^N\/A$/i, "") || undefined,
      isin: attr(p, "isin", "value"),
      pct,
      long: tag(p, "payoffProfile") === "Long" && pct > 0,
      assetCat: tag(p, "assetCat") ?? attr(p, "assetConditional", "assetCat"),
      issuerCat: tag(p, "issuerCat") ?? attr(p, "issuerConditional", "issuerCat"),
      country: tag(p, "invCountry"),
      currency: tag(p, "curCd") ?? attr(p, "currencyConditional", "curCd"),
    });
  }
  return { seriesId, reportDate, netAssets, positions, exposure: exposureOf(reportDate, positions) };
}

function exposureOf(reportDate: string, positions: NportPosition[]): ParsedNport["exposure"] {
  const longs = positions.filter((p) => p.long);
  const total = longs.reduce((a, p) => a + p.pct, 0);
  if (total > 100 + ROUNDING_ALLOWANCE) return { ok: false, reason: `Long positions total ${Math.round(total)}% of net assets; leveraged funds are not modelled.` };
  // Within the rounding allowance, scale back to 100 so no dimension exceeds the coverage.
  const scale = total > 100 ? 100 / total : 1;
  const coveragePct = round(total * scale);
  const weights: FundExposure["weights"] = [];
  const dims: [FundDimension, (p: NportPosition) => string | undefined][] = [
    ["asset_class", (p) => p.assetCat],
    ["issuer_type", (p) => p.issuerCat],
    ["country", (p) => p.country],
    ["currency", (p) => p.currency],
  ];
  for (const [dimension, of] of dims) {
    const sums = new Map<string, number>();
    for (const p of longs) {
      const bucket = of(p);
      if (bucket) sums.set(bucket, (sums.get(bucket) ?? 0) + p.pct * scale);
    }
    for (const [bucket, pct] of [...sums].sort((a, b) => b[1] - a[1])) weights.push({ dimension, bucket, pct: round(pct) });
  }
  const topHoldings = [...longs]
    .sort((a, b) => b.pct - a.pct)
    .slice(0, TOP_HOLDINGS)
    .map((p) => ({ key: p.cusip ? `cusip:${p.cusip}` : p.isin ? `isin:${p.isin}` : `name:${p.name}`, name: p.name, pct: round(p.pct * scale) }));
  return { ok: true, fund: { asOf: reportDate, source: `SEC N-PORT, period ${reportDate}`, method: "holdings", coveragePct, weights, topHoldings, caveat: CAVEAT } };
}
