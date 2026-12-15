import * as React from "react";
import type { ConcentrationRow, LookThrough } from "@/engines/exposureEngine";
import { Card, CardBody } from "@/components/ui/Card";
import { formatCalendarDate, formatPercent } from "@/utils/formatting";

// PR 4 (spec 7.4): the largest positions, held directly and through funds, side by side and never added together.
// A fund's holdings list names its largest holdings only, so a through-fund figure is a floor whenever a held fund
// doesn't report the security; then it reads "at least" or "Not reported", never "none" (#161).

type Side = "current" | "proposed";

/** One through-fund figure for one side, worded for what is known. `empty` is the text for "held through no fund". */
export function throughFundText(c: ConcentrationRow, side: Side, empty: string): string {
  const t = c.throughFunds;
  const value = side === "current" ? t.current : t.proposed;
  const share = side === "current" ? t.currentPct : t.proposedPct;
  const unknown = t.unreported[side].length > 0;
  if (value > 0) return unknown ? `at least ${formatPercent(share)}` : formatPercent(share);
  return unknown ? "Not reported" : empty;
}

const directText = (c: ConcentrationRow, side: Side, empty: string) => {
  const value = side === "current" ? c.direct.current : c.direct.proposed;
  return value ? formatPercent(side === "current" ? c.direct.currentPct : c.direct.proposedPct) : empty;
};

const viaText = (c: ConcentrationRow) => c.throughFunds.via.map((v) => `${v.fund}, holdings as of ${formatCalendarDate(v.asOf)}`).join("; ");

const touched = (c: ConcentrationRow) => !!(c.direct.current || c.direct.proposed);
const throughTouched = (c: ConcentrationRow) =>
  !!(c.throughFunds.current || c.throughFunds.proposed || c.throughFunds.unreported.current.length || c.throughFunds.unreported.proposed.length);

/** What the through-fund figures can and can't see, in one sentence; nothing when no fund is held. */
export function lookThroughNote(lookThrough: LookThrough[]): string | null {
  if (!lookThrough.length) return null;
  const blind = lookThrough.filter((f) => f.holdings === "not_available").map((f) => f.fund);
  const listed = lookThrough.length - blind.length;
  const parts = [];
  if (listed) parts.push("Through-fund figures count only the largest holdings each fund reports, so they are a floor.");
  if (blind.length) parts.push(`No holdings are recorded for ${blind.join(", ")}, so what ${blind.length === 1 ? "it holds" : "they hold"} is not reported.`);
  return parts.join(" ");
}

export function Concentration({ rows, lookThrough, compare }: { rows: ConcentrationRow[]; lookThrough: LookThrough[]; compare: boolean }) {
  const note = lookThroughNote(lookThrough);
  // Launch: with no held fund's holdings recorded, the through-funds column would be empty in every row. It is left out;
  // the note below still says what isn't known.
  const through = lookThrough.some((f) => f.holdings !== "not_available");
  return (
    <Card>
      <CardBody>
        <h3 className="text-sm font-semibold text-ink-900">Largest positions</h3>
        <p className="mt-0.5 text-xs text-ink-500">{through ? "Held directly and held through funds, shown side by side and never added together." : "Held directly."}</p>
        <ul className="mt-2 divide-y divide-ink-100 sm:hidden" aria-label="Largest positions">
          {rows.map((c) => (
            <li key={c.key} className="py-2.5 text-sm" data-testid="concentration-item">
              <p className="text-ink-900">{c.name}</p>
              <dl className="mt-1 grid grid-cols-2 gap-x-3 text-xs text-ink-600">
                <div>
                  <dt className="inline">Held directly </dt>
                  <dd className="inline tabular-nums text-ink-900">
                    {directText(c, "current", "none")}
                    {compare && touched(c) ? `, draft ${formatPercent(c.direct.proposedPct)}` : ""}
                  </dd>
                </div>
                {through && <div>
                  <dt className="inline">Through funds </dt>
                  <dd className="inline tabular-nums text-ink-900">
                    {throughFundText(c, "current", "none")}
                    {compare && throughTouched(c) ? `, draft ${throughFundText(c, "proposed", "none")}` : ""}
                  </dd>
                </div>}
              </dl>
              {c.throughFunds.via.length > 0 && <p className="mt-0.5 text-xs text-ink-500">{viaText(c)}</p>}
            </li>
          ))}
        </ul>
        <div className="mt-2 hidden sm:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-500">
                <th className="py-2 pr-3 font-medium">Security</th>
                <th className="py-2 pr-3 text-right font-medium">{compare ? "Direct today" : "Held directly"}</th>
                {compare && <th className="py-2 pr-3 text-right font-medium">Direct, draft</th>}
                {through && <th className={compare ? "py-2 pr-3 text-right font-medium" : "py-2 text-right font-medium"}>{compare ? "Through funds today" : "Through funds"}</th>}
                {through && compare && <th className="py-2 text-right font-medium">Through funds, draft</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map((c) => (
                <tr key={c.key} data-testid="concentration-row">
                  <td className="py-2 pr-3 align-top text-ink-900">
                    {c.name}
                    {c.throughFunds.via.length > 0 && <span className="block text-xs text-ink-500">{viaText(c)}</span>}
                  </td>
                  <td className="py-2 pr-3 text-right align-top tabular-nums">{directText(c, "current", "—")}</td>
                  {compare && <td className="py-2 pr-3 text-right align-top tabular-nums">{touched(c) ? formatPercent(c.direct.proposedPct) : "—"}</td>}
                  {through && <td className={compare ? "py-2 pr-3 text-right align-top tabular-nums" : "py-2 text-right align-top tabular-nums"}>{throughFundText(c, "current", "—")}</td>}
                  {through && compare && <td className="py-2 text-right align-top tabular-nums">{throughFundText(c, "proposed", "—")}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {note && (
          <p className="mt-2 text-xs text-ink-500" data-testid="look-through-note">
            {note}
          </p>
        )}
      </CardBody>
    </Card>
  );
}
