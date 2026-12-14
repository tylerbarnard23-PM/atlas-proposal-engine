"use client";

import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import { scopeAccountIds } from "@/engines/allocationDesk";
import { PRIVATE_SHARE, type ShareMode } from "@/copilot/connectorInputs";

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

export function ShareModeChooser() {
  const settings = useAtlasStore((s) => s.shareSettings) ?? PRIVATE_SHARE;
  const setShareSettings = useAtlasStore((s) => s.setShareSettings);
  const accounts = useAtlasStore((s) => s.accounts);
  const allHoldings = useAtlasStore((s) => s.holdings);
  const draft = useAtlasStore((s) => s.workingDraft);
  const id = React.useId();
  // The holdings in scope, in the order the share labels them (connectorShare).
  const holdings = React.useMemo(() => {
    const scope = new Set(scopeAccountIds(accounts, draft));
    return allHoldings.filter((h) => scope.has(h.accountId)).map((h, i) => ({ h, label: `Holding ${i + 1}` }));
  }, [accounts, allHoldings, draft]);
  const named = new Set(settings.named);
  const namedCount = holdings.filter(({ h }) => named.has(h.id)).length;
  const toggle = (holdingId: string, on: boolean) =>
    setShareSettings({ mode: "security_specific", named: on ? [...settings.named, holdingId] : settings.named.filter((x) => x !== holdingId) });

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
          <ul className="max-h-64 overflow-y-auto rounded-md ring-1 ring-inset ring-ink-100 bg-white divide-y divide-ink-100" aria-label="Holdings in this proposal's scope">
            {holdings.map(({ h, label }) => {
              const ticker = h.identifier?.type === "ticker" ? h.identifier.value : null;
              return (
                <li key={h.id}>
                  <label className="flex min-h-11 items-center gap-3 px-3 py-2 cursor-pointer hover:bg-slatey-50">
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-navy-800"
                      checked={named.has(h.id)}
                      onChange={(e) => toggle(h.id, e.target.checked)}
                      data-testid={`share-name-${label.replace(" ", "-").toLowerCase()}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] text-ink-900">{h.assetName}</span>
                      <span className="block text-[12px] text-ink-600">
                        {ticker ? `${ticker}, ` : ""}otherwise shared as {label}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </fieldset>
  );
}
