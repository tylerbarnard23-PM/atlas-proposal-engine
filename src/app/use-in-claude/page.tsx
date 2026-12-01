"use client";

import * as React from "react";
import Link from "next/link";
import { Copy, MessageSquare } from "lucide-react";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { PageHeader } from "@/components/ui/Section";
import { Card, CardBody } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { CONNECTOR_NEVER_SHARED } from "@/copilot/connectorInputs";
import { stopSharing, useConnectorStatus, useShares } from "@/components/connector/useConnector";
import { useAtlasStore } from "@/store/useStore";

// #123: Use in Claude, the advisor's side. How to add Stratovell to Claude, what a share holds, and this browser's
// shares (review a returned draft, or stop sharing). Nothing here uploads anything: sharing happens only on the
// consent page Claude opens, after the advisor approves.

export default function UseInClaudePage() {
  return (
    <ClientOnly>
      <Inner />
    </ClientOnly>
  );
}

function Inner() {
  const status = useConnectorStatus();
  const { shares, refresh } = useShares(!!status?.available);
  const clientId = useAtlasStore((s) => s.client.id);
  const [copied, setCopied] = React.useState(false);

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
                <ol className="space-y-3 text-[14px] text-ink-800 list-decimal pl-5">
                  <li>
                    In Claude on the web, open <strong>Settings → Connectors</strong> and choose <strong>Add custom connector</strong>. Name it Stratovell and paste this address:
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <code className="rounded bg-slatey-50 px-2 py-1 text-[13px]" data-testid="use-in-claude-url">
                        {status.mcpUrl}
                      </code>
                      <Button
                        size="sm"
                        variant="secondary"
                        iconLeft={<Copy className="h-3.5 w-3.5" />}
                        onClick={() => {
                          navigator.clipboard?.writeText(status.mcpUrl ?? "").then(() => setCopied(true), () => setCopied(false));
                        }}
                      >
                        {copied ? "Copied" : "Copy"}
                      </Button>
                    </div>
                    <span className="block text-[12px] text-ink-500 mt-1">On a Claude Team or Enterprise plan, an owner may need to add it for your organization first.</span>
                  </li>
                  <li>
                    Choose <strong>Connect</strong>. Claude opens Stratovell in this browser: choose the engagement, check what will be shared, and choose <strong>Share with Claude</strong>. Signing in to Claude alone shares nothing.
                  </li>
                  <li>
                    In a Claude conversation, turn on Stratovell and ask: <em>&ldquo;Prepare an allocation proposal with Stratovell.&rdquo;</em>
                  </li>
                  <li>
                    Come back to <Link href="/copilot" className="underline">Stratovell AI</Link>: <strong>Review proposal</strong> shows Claude&apos;s draft. Add what you choose, approve it, and issue the PDF here.
                  </li>
                </ol>
                <div className="rounded-md bg-slatey-50 px-3 py-2 text-[13px] text-ink-700" data-testid="use-in-claude-data">
                  <strong>Shared only when you approve:</strong> the reviewed client brief and the holdings in scope, by asset class and amount, with accounts as &ldquo;Account 1&rdquo;, &ldquo;Account 2&rdquo;…. <strong>Never shared:</strong> {CONNECTOR_NEVER_SHARED.join("; ")}. A share lasts {status.grantHours ?? 24} hours. The conversation takes place in Claude, under your Claude account and plan.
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
                    {shares.map((s) => (
                      <li key={s.id} className="py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]" data-testid="use-in-claude-share">
                        <span className="font-medium text-ink-900">{s.claude ? "Claude" : `${s.clientName} (test client)`}</span>
                        <span className="text-ink-600">
                          {s.engagement.clientId === clientId ? "this engagement" : "another engagement"} · &ldquo;{s.engagement.alternativeName}&rdquo; · until {new Date(s.expiresAt).toLocaleString()}
                        </span>
                        <span className={s.hasDraft ? "text-positive-600" : "text-ink-500"}>{s.hasDraft ? "Draft returned" : "No draft yet"}</span>
                        <span className="ml-auto flex gap-2">
                          {s.hasDraft && s.engagement.clientId === clientId && (
                            <Link href="/copilot" className="inline-flex items-center rounded-md bg-navy-900 px-3 h-8 text-white" data-testid="use-in-claude-review">
                              Review proposal
                            </Link>
                          )}
                          <Button size="sm" variant="secondary" onClick={() => stopSharing(s.id).then(refresh)} data-testid="use-in-claude-stop">
                            Stop sharing
                          </Button>
                        </span>
                      </li>
                    ))}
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
