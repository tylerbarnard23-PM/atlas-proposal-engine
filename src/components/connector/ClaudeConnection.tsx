"use client";

import * as React from "react";
import Link from "next/link";
import { Copy, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/utils/cn";
import { CONNECTOR_NEVER_SHARED } from "@/copilot/connectorInputs";
import { alternativeOf, localRef } from "@/copilot/connectorMask";
import type { ShareView } from "@/server/connector/connector";
import { CLAUDE_CONNECTORS_URL, copyText, stopSharing, type ConnectorStatus } from "./useConnector";
import { shareStatus } from "@/components/connector/shareStatus";

// #123: Use in Claude, folded into Stratovell AI. How to connect Claude (one action copies the connector's address and
// opens Claude's Connectors page; the steps say what to choose there), and this browser's live shares, each with its
// own Review link and a Stop sharing button that stays visible while the share is active. Nothing here uploads
// anything: sharing happens only on the consent page, after the advisor approves.

export type AddressCopy = "idle" | "copied" | "failed";
/** What Copy the address and open Claude did: whether the address was copied, and whether Claude's tab opened. */
export interface ConnectOutcome {
  copy: Exclude<AddressCopy, "idle">;
  opened: boolean;
}

/** The read-only address field in the connection steps: the manual fallback when copying isn't allowed. */
export const ADDRESS_FIELD_ID = "use-in-claude-address";

/**
 * Copies the connector's address, then opens Claude's Connectors page. The live Claude web test (3 Dec 2026) found
 * the reverse order fails in Chrome: the new tab takes focus first and Chrome refuses the clipboard write. Copying
 * first keeps this page focused; the tab still opens within the click's user activation. When copying isn't allowed,
 * the address is selected in its field for Ctrl+C (Cmd+C on a Mac); when the tab is blocked, a plain link is offered.
 */
export async function openClaudeConnectors(address: string, deps: { copy?: (t: string) => Promise<boolean>; open?: (url: string) => Window | null } = {}): Promise<ConnectOutcome> {
  const copied = await (deps.copy ?? copyText)(address);
  const tab = (deps.open ?? ((url: string) => window.open(url, "_blank")))(CLAUDE_CONNECTORS_URL);
  // Opened without "noopener" so a blocked tab can be told apart (it returns null); the link back is cut at once.
  if (tab) {
    try {
      tab.opener = null;
    } catch {
      // Nothing to cut.
    }
  }
  if (!copied) selectAddressField();
  return { copy: copied ? "copied" : "failed", opened: !!tab };
}

/** Selects the address in its field, ready for Ctrl+C, without scrolling the page. */
export function selectAddressField(): void {
  if (typeof document === "undefined") return;
  const field = document.getElementById(ADDRESS_FIELD_ID) as HTMLInputElement | null;
  if (!field) return;
  field.focus({ preventScroll: true });
  field.select();
}

export function addressCopyText(state: AddressCopy, opened = true): string {
  const blocked = opened ? "" : " Your browser blocked the new tab: use Open Claude's Connectors page below.";
  return state === "copied"
    ? `Copied. In Claude, choose Add custom connector and paste it.${blocked}`
    : state === "failed"
      ? `Your browser didn't allow copying. The address is selected in the box below: press Ctrl+C (Cmd+C on a Mac), then paste it in Claude.${blocked}`
      : "Opens Claude's Connectors page in a new tab and copies Stratovell's address, ready to paste.";
}

/** A share's status as the server confirmed it (no local edits are known for another share). */
const serverHeadline = (s: ShareView) => shareStatus({ view: s, known: true, ended: false, unchecked: false, sending: null, pending: null, failure: null, inputRevision: s.engagement.inputRevision, seenRevision: 0 }).headline;

export interface ClaudeConnectionProps {
  status: ConnectorStatus;
  /** This browser's shares (null while loading). */
  shares: ShareView[] | null;
  /** The latest status request failed (the list shown, if any, is the last confirmed one). */
  failed?: boolean;
  refresh: () => void;
  here: { clientId: string; alternativeId: string; sampleMode: boolean; drafts: { id: string; name: string }[] };
  /** What to ask Claude. */
  prompt: string;
  /** Whether the connection steps are shown (they open by themselves when nothing is shared). */
  setupOpen: boolean;
  onSetupToggle: (open: boolean) => void;
  /** The share whose review link is open on this page, marked "Currently viewing". */
  viewing?: string | null;
  /** Called once the server confirms a share was stopped. */
  onStopped?: (id: string) => void;
  /** Task 5: the share the one share control above shows; its row adds no second status or action. */
  controlled?: string | null;
}

export function ClaudeConnection(p: ClaudeConnectionProps) {
  const now = Date.now();
  const active = (p.shares ?? []).filter((s) => new Date(s.expiresAt).getTime() > now);
  const [promptCopied, setPromptCopied] = React.useState(false);
  const [addressCopy, setAddressCopy] = React.useState<AddressCopy>("idle");
  const [tabOpened, setTabOpened] = React.useState(true);
  const [stopping, setStopping] = React.useState<string | null>(null);
  const [stopError, setStopError] = React.useState<string | null>(null);
  const userToggle = React.useRef(false);
  const address = p.status.mcpUrl ?? "";

  async function stop(id: string) {
    setStopping(id);
    setStopError(null);
    const ok = await stopSharing(id);
    setStopping(null);
    if (!ok) setStopError("Stratovell couldn't stop that share. Try again.");
    else p.onStopped?.(id);
    p.refresh();
  }

  return (
    <section className="rounded-md ring-1 ring-inset ring-ink-100 px-3 py-3 space-y-3" aria-labelledby="claude-connection-h" data-testid="claude-connection">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="claude-connection-h" className="text-[14px] font-semibold text-ink-900">
          Claude connection
        </h3>
        <span className="text-[12px] text-ink-600" data-testid="claude-connection-state">
          {p.shares === null ? (p.failed ? "Unable to check the shares from this browser" : "Checking…") : active.length ? `${active.length} active share${active.length === 1 ? "" : "s"} from this browser` : "Nothing shared from this browser"}
        </span>
      </div>

      {active.length > 0 && (
        <ul className="divide-y divide-ink-100 text-[13px]" data-testid="use-in-claude-shares">
          {active.map((s) => {
            const ref = localRef(s.engagement, p.here);
            const here = !!s.engagement.fromSample === p.here.sampleMode && s.engagement.clientId === ref.clientId;
            const altId = here ? alternativeOf(s.engagement, p.here.drafts.map((d) => d.id)) : null;
            const alternative = altId ? p.here.drafts.find((d) => d.id === altId)?.name : undefined;
            const viewing = s.id === p.viewing;
            return (
              <li key={s.id} className={cn("py-2 flex flex-wrap items-center gap-x-3 gap-y-1", viewing && "-mx-2 px-2 rounded-md bg-navy-50")} data-testid="use-in-claude-share" data-share={s.id} data-viewing={viewing || undefined} aria-current={viewing ? "true" : undefined}>
                <span className="font-medium text-ink-900">{s.claude ? "Claude" : `${s.clientName} (test client)`}</span>
                {viewing && (
                  <span className="rounded-full bg-navy-100 px-2 py-0.5 text-[11px] font-medium text-navy-800" data-testid="use-in-claude-viewing">
                    Currently viewing
                  </span>
                )}
                <span className="text-ink-600">
                  {s.engagement.fromSample ? "the fictional sample" : here ? "this engagement" : "another engagement"}
                  {alternative ? ` · “${alternative}”` : ""} · until {new Date(s.expiresAt).toLocaleString()}
                </span>
                {s.id === p.controlled ? (
                  <span className="text-ink-500">Shown above</span>
                ) : (
                  <span className={s.hasDraft ? "text-positive-600" : "text-ink-600"} data-testid="use-in-claude-row-status">
                    {serverHeadline(s)}
                  </span>
                )}
                <span className="ml-auto flex gap-2">
                  {s.hasDraft && s.id !== p.controlled && (
                    <Link href={`/copilot?share=${encodeURIComponent(s.id)}`} className="inline-flex items-center rounded-md ring-1 ring-inset ring-ink-200 px-3 h-8 text-ink-900 hover:bg-slatey-50" data-testid="use-in-claude-review">
                      Review
                    </Link>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => stop(s.id)} loading={stopping === s.id} disabled={stopping === s.id} data-testid="use-in-claude-stop">
                    Stop sharing
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {stopError && (
        <p role="alert" className="text-[13px] text-negative-600">
          {stopError}
        </p>
      )}

      <details
        className="text-[13px]"
        open={p.setupOpen}
        onToggle={(e) => {
          // Only the advisor's own click is remembered: the toggle that follows a change of the open prop (the steps
          // open while the share list is still empty) must not pin them open once a share is listed.
          if (!userToggle.current) return;
          userToggle.current = false;
          p.onSetupToggle((e.currentTarget as HTMLDetailsElement).open);
        }}
        data-testid="use-in-claude-steps"
      >
        <summary className="cursor-pointer font-medium text-ink-800" onClick={() => (userToggle.current = true)}>{active.length ? "How to connect Claude again" : "How to connect Claude"}</summary>
        <div className="mt-3 space-y-3">
          <div className="space-y-2">
            <Button
              size="sm"
              iconLeft={<ExternalLink className="h-3.5 w-3.5" />}
              onClick={() =>
                openClaudeConnectors(address).then((r) => {
                  setAddressCopy(r.copy);
                  setTabOpened(r.opened);
                })
              }
              data-testid="use-in-claude-open"
            >
              Copy the address and open Claude
            </Button>
            <p className="text-ink-600" role={addressCopy === "failed" ? "alert" : undefined} data-testid="use-in-claude-copy-state" data-state={addressCopy}>
              {addressCopyText(addressCopy, tabOpened)}
            </p>
            {!tabOpened && (
              <a href={CLAUDE_CONNECTORS_URL} target="_blank" rel="noopener" className="text-navy-700 underline underline-offset-2" data-testid="use-in-claude-open-link">
                Open Claude&apos;s Connectors page
              </a>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <input
                id={ADDRESS_FIELD_ID}
                readOnly
                value={address}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Stratovell's connector address"
                className="min-w-0 flex-1 rounded bg-slatey-50 px-2 py-1.5 text-[13px] font-mono ring-1 ring-inset ring-ink-100"
                data-testid="use-in-claude-url"
              />
              <Button size="sm" variant="secondary" iconLeft={<Copy className="h-3.5 w-3.5" />} onClick={() =>
                  copyText(address).then((ok) => {
                    setAddressCopy(ok ? "copied" : "failed");
                    if (!ok) selectAddressField();
                  })
                }
                data-testid="use-in-claude-copy-address"
              >
                Copy
              </Button>
            </div>
          </div>
          <ol className="space-y-2 text-ink-800 list-decimal pl-5">
            <li>
              In Claude&apos;s Connectors page, choose <strong>Add custom connector</strong>. Name it Stratovell and paste the address. If Claude asks how to set up the OAuth client, choose <strong>Register automatically</strong>, and leave <strong>Advanced settings</strong> (OAuth Client ID and Secret) empty: Stratovell registers Claude itself.
              <span className="block text-[12px] text-ink-500 mt-1">On a Claude Team or Enterprise plan, an owner may need to add it for your organization first.</span>
            </li>
            <li>
              Choose <strong>Connect</strong>. Claude opens Stratovell in this browser: check the engagement and what will be shared, and choose <strong>Share with Claude</strong>. Signing in to Claude alone shares nothing.
            </li>
            <li data-testid="use-in-claude-prompt-step">
              In a Claude conversation, turn on Stratovell and ask:
              <span className="mt-1 flex flex-wrap items-start gap-2">
                <em className="flex-1 min-w-0 rounded bg-slatey-50 px-2 py-1 not-italic" data-testid="use-in-claude-prompt">
                  {p.prompt}
                </em>
                <Button size="sm" variant="secondary" iconLeft={<Copy className="h-3.5 w-3.5" />} onClick={() => copyText(p.prompt).then(setPromptCopied)} data-testid="use-in-claude-copy-prompt">
                  {promptCopied ? "Copied" : "Copy prompt"}
                </Button>
              </span>
            </li>
            <li>Claude&apos;s reply includes a Review link for this proposal. It opens here, in this browser: review the draft, add what you choose, approve it and issue the PDF.</li>
          </ol>
        </div>
      </details>

      {/* Codex's review of 58c81df: the privacy summary is one line; the full list is there on demand. */}
      <div className="rounded-md bg-slatey-50 px-3 py-2 text-[12px] text-ink-700" data-testid="use-in-claude-data">
        <details>
          <summary className="cursor-pointer">Nothing is shared until you approve it, and names stay in Stratovell.</summary>
          <p className="mt-1.5">
            <strong>Shared only when you approve:</strong> the reviewed client brief and the accounts in the proposal&apos;s scope, with their holdings by asset class and amount, as &ldquo;Account 1&rdquo;, &ldquo;Account 2&rdquo;…. <strong>Never shared:</strong> {CONNECTOR_NEVER_SHARED.join("; ")}. A share lasts {p.status.grantHours ?? 24} hours. The conversation takes place in Claude, under your Claude account and plan.
          </p>
        </details>
      </div>
    </section>
  );
}
