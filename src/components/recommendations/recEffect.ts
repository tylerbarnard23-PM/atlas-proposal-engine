import type { Movement, RecommendationFunding, RecommendationPreview } from "@/engines/recommendationPreview";
import { formatCurrency } from "@/utils/formatting";

// Text for the editor's live preview and the saved recommendation cards, from
// one engine simulation (previewRecommendation), so they can't disagree with
// each other or with the proposal. Full currency precision throughout; cash
// lines are the ones the engine actually moved, never a negated position
// change.

export interface PreviewSummary {
  /** What the simulation is: applied, not applicable, advisory… */
  headline: string;
  tone: "neutral" | "positive" | "negative" | "warning";
  position: string | null;
  cash: string | null;
  combined: string | null;
}

const MINUS = "−";

/**
 * How a before-and-after pair is joined. The app's screens use the arrow; the issued PDF says it in words, because the
 * final-PDF renderer's font has no arrow glyph (docs/roadmap/PDF_WORDING_AND_IMPORT_NOTE.md). Same figures either way.
 */
export type DirectionStyle = "arrow" | "words";
const fromTo = (before: string, after: string, style: DirectionStyle) => (style === "words" ? `from ${before} to ${after}` : `${before} → ${after}`);

export function signedMoney(n: number, currency: string): string {
  const abs = formatCurrency(Math.abs(n), currency);
  if (Math.abs(n) < 0.005) return abs;
  return `${n < 0 ? MINUS : "+"}${abs}`;
}

export function signedPct(p: number | null): string {
  if (p == null) return "N/A";
  const abs = Math.abs(p);
  if (abs === 0) return "0.00%";
  const digits = abs >= 0.01 ? abs.toFixed(2) : abs.toPrecision(2);
  return `${p < 0 ? MINUS : "+"}${digits}%`;
}

const money = (n: number, currency: string) => (n < 0 ? `${MINUS}${formatCurrency(-n, currency)}` : formatCurrency(n, currency));

export function describeMovement(m: Movement, currency: string, withPct = true, style: DirectionStyle = "arrow"): string {
  const change = withPct ? `${signedMoney(m.change, currency)}, ${signedPct(m.pctChange)}` : signedMoney(m.change, currency);
  return `${m.name}: ${fromTo(money(m.before, currency), money(m.after, currency), style)} (${change})`;
}

function describeCash(cash: Movement[], currency: string, positionIsCash: boolean, style: DirectionStyle): string {
  if (cash.length === 0) return positionIsCash ? "No other cash moves: this is a cash position." : "No cash moves.";
  return `Cash: ${cash
    .map((c) =>
      c.synthetic
        ? `new cash line in ${c.accountName} ${money(c.after, currency)}`
        : `${c.name} (${c.accountName}) ${fromTo(money(c.before, currency), money(c.after, currency), style)} (${signedMoney(c.change, currency)})`
    )
    .join("; ")}`;
}

export function summarizePreview(p: RecommendationPreview, style: DirectionStyle = "arrow"): PreviewSummary {
  const cur = p.reportingCurrency;
  const empty = { position: null, cash: null, combined: null };
  switch (p.state) {
    case "advisory":
      return { headline: "Advisory only: appears in the proposal text and doesn't change any holding.", tone: "neutral", ...empty };
    case "linked":
      return { headline: "Part of a linked replacement or a new investment: applied together with its other actions, or not at all. See its effect on the Allocation desk.", tone: "neutral", ...empty };
    case "missing_holding":
      return { headline: "The linked holding no longer exists, so this can't be applied.", tone: "warning", ...empty };
    case "cannot_apply":
      return {
        headline: `Can't be applied: ${p.warnings.find((w) => w.kind === "missing_rate" || w.kind === "unvalued" || w.kind === "funding")?.message ?? "a rate is missing."}`,
        tone: "warning",
        ...empty,
      };
    default:
      break;
  }
  const s = p.standalone!;
  const positionIsCash = !!p.holding && p.holding.assetClass === "cash" && !p.holding.isLiability;
  const position = s.position ? describeMovement(s.position, cur, true, style) : null;
  const cash = describeCash(s.cash, cur, positionIsCash, style);
  let combined: string | null = null;
  if (p.combined) {
    const n = p.combined.others.length;
    const pos = p.combined.position ? describeMovement(p.combined.position, cur, true, style) : "";
    const short = p.combined.shortfalls.map((sf) => ` Shortfall: ${sf.accountName} short ${formatCurrency(sf.shortfall, cur)}.`).join("");
    combined = `With ${n} other approved recommendation${n === 1 ? "" : "s"} (in proposal order): ${pos}; adding this recommendation changes it by ${signedMoney(p.combined.thisChange, cur)}. ${describeCash(p.combined.cash, cur, positionIsCash, style)}${short}`;
  }
  if (p.state === "no_change") {
    return {
      headline: p.allocationNeutral
        ? "Allocation-neutral: same exposure, different vehicle or lot. No holding or cash value changes."
        : "No change yet: set an action amount, a percentage or a target value.",
      tone: p.allocationNeutral ? "neutral" : "warning",
      position,
      cash,
      combined,
    };
  }
  const change = s.position?.change ?? 0;
  return {
    headline: "This recommendation alone (simulated; nothing is saved or applied until you save and approve):",
    tone: change < 0 ? "negative" : "positive",
    position,
    cash,
    combined,
  };
}

/** The funding account, short: the cell beside the action and the PDF's figures. */
export function fundingAccount(f: RecommendationFunding): string {
  const names = f.accounts.map((a) => a.name).join(", ");
  switch (f.status) {
    case "funded":
      return names;
    case "proceeds":
      return `Proceeds to ${names}`;
    case "underfunded":
      return names;
    default:
      return "No cash moves";
  }
}

/** The funding detail: the cash lines before and after, or the shortfall and what it blocks. */
export function fundingDetail(f: RecommendationFunding, currency: string, style: DirectionStyle = "arrow"): string {
  const several = new Set(f.lines.map((l) => l.accountId)).size > 1;
  const line = (l: Movement) => `${l.name}${several ? ` (${l.accountName})` : ""} ${fromTo(money(l.before, currency), money(l.after, currency), style)}`;
  const others = f.withOthers ? " with the other approved recommendations" : "";
  switch (f.status) {
    case "funded":
      return `${f.lines.filter((l) => l.change < 0).map(line).join("; ")}${others}`;
    case "proceeds":
      return `${f.lines.filter((l) => l.change > 0).map(line).join("; ")}${others}`;
    case "underfunded":
      return `${f.shortfalls.map((s) => `short ${shortBy(s, currency)}`).join("; ")}${others}. Blocks the final PDF until it's funded.`;
    default:
      return "";
  }
}

// The account's shortfall, and what it was without this recommendation when it only deepens it.
const shortBy = (s: { shortfall: number; before: number }, currency: string) =>
  `${formatCurrency(s.shortfall, currency)}${s.before >= 0.005 ? ` (${formatCurrency(s.before, currency)} without it)` : ""}`;

// A shortage it would leave alone that the other approved recommendations fund: information, never a blocker.
const aloneNote = (f: RecommendationFunding, currency: string) =>
  f.fundedByOthers.length > 0 ? ` On its own it would leave ${f.fundedByOthers.map((s) => `${s.accountName} short ${formatCurrency(s.shortfall, currency)}`).join("; ")}.` : "";

/** One sentence: the saved card and the PDF. */
export function describeFunding(f: RecommendationFunding, currency: string, style: DirectionStyle = "arrow"): string {
  const detail = fundingDetail(f, currency, style);
  switch (f.status) {
    case "funded":
      return `Funded from ${fundingAccount(f)}: ${detail}${f.withOthers ? "." : ""}${aloneNote(f, currency)}`;
    case "proceeds":
      return `${fundingAccount(f)}: ${detail}${f.withOthers ? "." : ""}${aloneNote(f, currency)}`;
    case "underfunded":
      return `Underfunded: ${f.shortfalls.map((s) => `${s.accountName} short ${shortBy(s, currency)}`).join("; ")}${f.withOthers ? " with the other approved recommendations" : ""}. Blocks the final PDF until it's funded.`;
    default:
      return "Funding: no cash moves.";
  }
}

/**
 * UI polish PR 3: the funding sentence a client document prints (a version approved with `clientWording`). It is the
 * editor's and the card's own sentence (describeFunding), so they keep saying the same; only "no cash moves", which
 * doesn't apply to the client, is left out.
 */
export function describeClientFunding(f: RecommendationFunding, currency: string, style: DirectionStyle = "arrow"): string | null {
  return f.status === "none" ? null : describeFunding(f, currency, style);
}
