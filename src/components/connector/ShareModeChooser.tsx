"use client";

import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import { scopeAccountIds } from "@/engines/allocationDesk";
import { PRIVATE_SHARE, type ShareMode, type ShareSettings } from "@/copilot/connectorInputs";

// PR 5a (docs/roadmap/MCP_EVIDENCE.md): the advisor's choice of how holdings are named in this engagement's share.
// Unnamed is the default; naming is per holding, ticked here, and recorded with the share (the server re-applies it).
// Changing it changes the copy, so any consent already given to the previous copy no longer covers it.

const OPTIONS: { mode: ShareMode; title: string; body: string }[] = [
  {
    mode: "private",
    title: "Keep every holding unnamed",
    body: "Claude sees Holding 1, Holding 2… with how each is classified, never a name, ticker or issuer.",
  },
  {
    mode: "security_specific",
    title: "Name the securities I choose",
    body: "Claude sees the name, ticker and issuer of each holding you tick, so it can research that security. Nothing else changes.",
  },
];

type ChoiceRow = { id: string; name: string; detail: string | null; label: string };

/** The store-bound chooser: the holdings in scope and the advisor's approved list, in the order the share labels them. */
export function ShareModeChooser() {
  const settings = useAtlasStore((s) => s.shareSettings) ?? PRIVATE_SHARE;
  const setShareSettings = useAtlasStore((s) => s.setShareSettings);
  const accounts = useAtlasStore((s) => s.accounts);
  const allHoldings = useAtlasStore((s) => s.holdings);
  const draft = useAtlasStore((s) => s.workingDraft);
  const list = useAtlasStore((s) => s.approvedList);
  // The holdings in scope, in the order the share labels them (connectorShare).
  const holdings = React.useMemo(() => {
    const scope = new Set(scopeAccountIds(accounts, draft));
    return allHoldings
      .filter((h) => scope.has(h.accountId))
      .map((h, i) => ({ id: h.id, assetName: h.assetName, ticker: h.identifier?.type === "ticker" ? h.identifier.value : null, label: `Holding ${i + 1}` }));
  }, [accounts, allHoldings, draft]);
  // PR 6c-3: the approved list, labelled as the share labels it.
  const approved = React.useMemo(() => (list ?? []).slice(0, 100).map((e, i) => ({ id: e.id, name: e.name, identifier: e.identifier.value, label: `Approved security ${i + 1}` })), [list]);
  return <ShareModeChooserView settings={settings} holdings={holdings} approved={approved} onChange={setShareSettings} />;
}

export function ShareModeChooserView({
  settings,
  holdings: holdingRows,
  approved: approvedRows = [],
  onChange: setShareSettings,
}: {
  settings: ShareSettings;
  holdings: { id: string; assetName: string; ticker: string | null; label: string }[];
  approved?: { id: string; name: string; identifier: string; label: string }[];
  onChange: (next: ShareSettings) => void;
}) {
  const id = React.useId();
  const holdings: ChoiceRow[] = holdingRows.map((h) => ({ id: h.id, name: h.assetName, detail: h.ticker, label: h.label }));
  const approved: ChoiceRow[] = approvedRows.map((e) => ({ id: e.id, name: e.name, detail: e.identifier, label: e.label }));
  const named = new Set(settings.named);
  const namedCount = holdings.filter((h) => named.has(h.id)).length;
  const namedApproved = approved.filter((e) => named.has(e.id)).length;
  const toggle = (rowId: string, on: boolean) =>
    setShareSettings({ mode: "security_specific", named: on ? [...settings.named, rowId] : settings.named.filter((x) => x !== rowId) });
  const rows = (list: ChoiceRow[], ariaLabel: string) => (
    <ul className="max-h-64 overflow-y-auto rounded-md ring-1 ring-inset ring-ink-100 bg-white divide-y divide-ink-100" aria-label={ariaLabel}>
      {list.map((r) => (
        <li key={r.id}>
          <label className="flex min-h-11 items-center gap-3 px-3 py-2 cursor-pointer hover:bg-slatey-50">
            <input
              type="checkbox"
              className="h-4 w-4 shrink-0 accent-navy-800"
              checked={named.has(r.id)}
              onChange={(e) => toggle(r.id, e.target.checked)}
              data-testid={`share-name-${r.label.replace(/ /g, "-").toLowerCase()}`}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] text-ink-900">{r.name}</span>
              <span className="block text-[12px] text-ink-600">
                {r.detail ? `${r.detail}, ` : ""}otherwise shared as {r.label}
              </span>
            </span>
          </label>
        </li>
      ))}
    </ul>
  );

  return (
    <fieldset className="min-w-0 space-y-2" data-testid="share-mode">
      <legend className="text-[14px] font-semibold text-ink-900">How holdings are named</legend>
      <div className="space-y-2">
        {OPTIONS.map((o) => {
          const checked = settings.mode === o.mode;
          return (
            <label
              key={o.mode}
              className={`flex items-start gap-3 rounded-md px-3 py-2.5 ring-1 ring-inset cursor-pointer ${checked ? "ring-navy-700 bg-white" : "ring-ink-100 bg-white hover:ring-ink-200"}`}
            >
              <input
                type="radio"
                name={`${id}-mode`}
                className="mt-1 h-4 w-4 accent-navy-800"
                checked={checked}
                onChange={() => setShareSettings({ mode: o.mode, named: o.mode === "security_specific" ? settings.named : [] })}
                data-testid={`share-mode-${o.mode}`}
              />
              <span className="space-y-0.5">
                <span className="block text-[14px] font-medium text-ink-900">{o.title}</span>
                <span className="block text-[13px] text-ink-600">{o.body}</span>
              </span>
            </label>
          );
        })}
      </div>
      {settings.mode === "security_specific" && (
        <div className="space-y-1.5 pl-1" data-testid="share-mode-holdings">
          <p className="text-[13px] text-ink-700" aria-live="polite" data-testid="share-mode-count">
            {namedCount === 0
              ? "Tick the holdings to name. Until you do, the share keeps every holding unnamed."
              : `${namedCount} of ${holdings.length} holding${holdings.length === 1 ? "" : "s"} named.`}
          </p>
          {rows(holdings, "Holdings in this proposal's scope")}
        </div>
      )}
      {settings.mode === "security_specific" && approved.length > 0 && (
        <div className="space-y-1.5 pl-1 pt-1" data-testid="share-mode-approved">
          <p className="text-[13px] text-ink-700" aria-live="polite" data-testid="share-mode-approved-count">
            {namedApproved === 0
              ? "Your approved list is shared as Approved security 1, 2… Tick an entry to name it."
              : `${namedApproved} of ${approved.length} approved ${approved.length === 1 ? "security" : "securities"} named.`}
          </p>
          {rows(approved, "Your approved list")}
        </div>
      )}
    </fieldset>
  );
}
