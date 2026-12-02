"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Copy, ExternalLink, MessageSquare } from "lucide-react";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { PageHeader } from "@/components/ui/Section";
import { Card, CardBody } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { CONNECTOR_NEVER_SHARED } from "@/copilot/connectorInputs";
import { CLAUDE_CONNECTORS_URL, claudePrompt, stopSharing, useConnectorStatus, useShares } from "@/components/connector/useConnector";
import { peekPendingQuestion, savePendingQuestion } from "@/components/copilot/pendingQuestion";
import { useAtlasStore } from "@/store/useStore";
import { alternativeOf, localRef } from "@/copilot/connectorMask";

// #123: Use in Claude, the advisor's side. One action copies the connector's address and opens Claude's Connectors
// page; the steps say what to choose there (Stratovell registers Claude itself, so the advanced OAuth fields stay
// empty); the advisor's question is kept and offered as a prompt for the chat; and this browser's shares each open
// their own proposal. Nothing here uploads anything: sharing happens only on the consent page, after the advisor
// approves.

export default function UseInClaudePage() {
  return (
    <ClientOnly>
      {/* useSearchParams needs a Suspense boundary for the static build */}
      <React.Suspense fallback={null}>
        <Inner />
      </React.Suspense>
    </ClientOnly>
  );
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function Inner() {
  const status = useConnectorStatus();
  const { shares, refresh } = useShares(!!status?.available);
  const clientId = useAtlasStore((s) => s.client.id);
  const workingDraft = useAtlasStore((s) => s.workingDraft);
  const alternatives = useAtlasStore((s) => s.alternatives);
  const drafts = [workingDraft, ...alternatives];
  // The advisor's own question comes from this tab only (sessionStorage), never the URL; a public link's suggested
  // question (?q=) still works and is kept in this tab like a typed one.
  const linked = useSearchParams()?.get("q") ?? null;
  const [question] = React.useState(() => linked ?? peekPendingQuestion());
  React.useEffect(() => {
    if (linked) savePendingQuestion(linked);
  }, [linked]);
  const [addressCopy, setAddressCopy] = React.useState<"idle" | "copied" | "failed">("idle");
  const [promptCopied, setPromptCopied] = React.useState(false);
  const fallback = React.useRef<HTMLInputElement>(null);
  const prompt = claudePrompt(question);

  async function openClaude() {
    // Opened first, in the click itself, so no browser blocks it; the copy follows.
    window.open(CLAUDE_CONNECTORS_URL, "_blank", "noopener");
    const ok = await copy(status?.mcpUrl ?? "");
    setAddressCopy(ok ? "copied" : "failed");
    if (!ok) requestAnimationFrame(() => fallback.current?.select());
  }

  return (
    <>
      <PageHeader eyebrow="Advisory · Claude" title="Use in Claude" description="Work on a proposal in your Claude conversation, with your Claude plan: no GitHub account and no API key. The draft comes back here for your review, approval and the final PDF." />
      <div className="max-w-3xl space-y-4">
        {!status ? (
          <p className="text-[14px] text-ink-600">Checking Use in Claude…</p>
        ) : !status.available ? (
          <Card>
            <CardBody className="space-y-2" data-testid="use-in-claude-unavailable">
              <p className="text-[14px] text-ink-800">Use in Claude isn&apos;t available on this site yet.</p>
              <p className="text-[14px] text-ink-600">
                You can still <Link href="/copilot" className="underline">connect with an API key</Link> or <Link href="/" className="underline">try a sample proposal</Link>.
              </p>
            </CardBody>
          </Card>
        ) : (
          <>
            <Card>
              <CardBody className="space-y-4" data-testid="use-in-claude-steps">
                <div className="space-y-2">
                  <Button size="lg" iconLeft={<ExternalLink className="h-4 w-4" />} onClick={openClaude} data-testid="use-in-claude-open">
                    Copy the address and open Claude
                  </Button>
                  <p className="text-[13px] text-ink-600" data-testid="use-in-claude-copy-state" data-state={addressCopy}>
                    {addressCopy === "copied"
                      ? "Copied. In Claude, choose Add custom connector and paste it."
                      : addressCopy === "failed"
                        ? "Your browser didn't allow copying. Select the address below and copy it yourself."
                        : "Opens Claude's Connectors page in a new tab and copies Stratovell's address, ready to paste."}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fallback}
                      readOnly
                      value={status.mcpUrl ?? ""}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label="Stratovell's connector address"
                      className="min-w-0 flex-1 rounded bg-slatey-50 px-2 py-1.5 text-[13px] font-mono ring-1 ring-inset ring-ink-100"
                      data-testid="use-in-claude-url"
                    />
                    <Button size="sm" variant="secondary" iconLeft={<Copy className="h-3.5 w-3.5" />} onClick={() => copy(status.mcpUrl ?? "").then((ok) => setAddressCopy(ok ? "copied" : "failed"))}>
                      Copy
                    </Button>
                  </div>
                </div>
                <ol className="space-y-3 text-[14px] text-ink-800 list-decimal pl-5">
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
                      <em className="flex-1 min-w-0 rounded bg-slatey-50 px-2 py-1 text-[13px] not-italic" data-testid="use-in-claude-prompt">
                        {prompt}
                      </em>
                      <Button size="sm" variant="secondary" iconLeft={<Copy className="h-3.5 w-3.5" />} onClick={() => copy(prompt).then(setPromptCopied)} data-testid="use-in-claude-copy-prompt">
                        {promptCopied ? "Copied" : "Copy prompt"}
                      </Button>
                    </span>
                  </li>
                  <li>
                    Claude&apos;s reply includes a <strong>Review</strong> link for this proposal. Open it in this browser to review the draft, add what you choose, approve it and issue the PDF here.
                  </li>
                </ol>
                <div className="rounded-md bg-slatey-50 px-3 py-2 text-[13px] text-ink-700" data-testid="use-in-claude-data">
                  <strong>Shared only when you approve:</strong> the reviewed client brief and the accounts in the proposal&apos;s scope, with their holdings by asset class and amount, as &ldquo;Account 1&rdquo;, &ldquo;Account 2&rdquo;…. <strong>Never shared:</strong> {CONNECTOR_NEVER_SHARED.join("; ")}. A share lasts {status.grantHours ?? 24} hours. The conversation takes place in Claude, under your Claude account and plan.
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="space-y-3" data-testid="use-in-claude-shares">
                <h2 className="text-[15px] font-semibold text-ink-900">Shares from this browser</h2>
                {!shares ? (
                  <p className="text-[13px] text-ink-600">Loading…</p>
                ) : shares.length === 0 ? (
                  <p className="text-[13px] text-ink-600">Nothing is shared from this browser.</p>
                ) : (
                  <ul className="divide-y divide-ink-100">
                    {shares.map((s) => {
                      const here = s.engagement.clientId === localRef(s.engagement, { clientId, alternativeId: workingDraft.id }).clientId;
                      const altId = here ? alternativeOf(s.engagement, drafts.map((d) => d.id)) : null;
                      const alternative = altId ? drafts.find((d) => d.id === altId)?.name : undefined;
                      return (
                        <li key={s.id} className="py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]" data-testid="use-in-claude-share" data-share={s.id}>
                          <span className="font-medium text-ink-900">{s.claude ? "Claude" : `${s.clientName} (test client)`}</span>
                          <span className="text-ink-600">
                            {s.engagement.fromSample ? "the fictional sample" : here ? "this engagement" : "another engagement"}
                            {alternative ? ` · “${alternative}”` : ""} · until {new Date(s.expiresAt).toLocaleString()}
                          </span>
                          <span className={s.hasDraft ? "text-positive-600" : "text-ink-500"}>{s.hasDraft ? "Draft returned" : "No draft yet"}</span>
                          <span className="ml-auto flex gap-2">
                            {s.hasDraft && (
                              <Link href={`/copilot?share=${encodeURIComponent(s.id)}`} className="inline-flex items-center rounded-md bg-navy-900 px-3 h-8 text-white" data-testid="use-in-claude-review">
                                Review proposal
                              </Link>
                            )}
                            <Button size="sm" variant="secondary" onClick={() => stopSharing(s.id).then(refresh)} data-testid="use-in-claude-stop">
                              Stop sharing
                            </Button>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardBody>
            </Card>
          </>
        )}
        <p className="text-[13px] text-ink-600 inline-flex items-center gap-1.5">
          <MessageSquare className="h-4 w-4" aria-hidden />
          Prefer to work inside Stratovell? <Link href="/copilot" className="underline">Connect with an API key</Link> instead.
        </p>
      </div>
    </>
  );
}
