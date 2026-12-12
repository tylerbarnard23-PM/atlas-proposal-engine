/**
 * The share revision Stratovell reports at the end of a get_portfolio_overview or get_scope_overview result, read the
 * way Claude reads it. Since Codex's review of 260fbd0 (finding 1) every propose_allocation through the connector names it.
 */
export function shareRevisionIn(text: string): number {
  const m = /Stratovell share revision: (\d+)\./.exec(text);
  if (!m) throw new Error("The read result reports no share revision.");
  return Number(m[1]);
}
