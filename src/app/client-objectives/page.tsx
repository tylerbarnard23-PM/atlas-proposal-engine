"use client";

import * as React from "react";
import Link from "next/link";
import { useAtlasStore } from "@/store/useStore";
import { Card, CardBody, CardHeader, CardSubtitle, CardTitle } from "@/components/ui/Card";
import { Label, Textarea } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/Section";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { activeShare } from "@/components/connector/useConnector";
import { DiscoveryQuestionnaire, useDiscoveryOverview } from "@/components/profile/DiscoveryQuestionnaire";
import { DiscoveryNextAction } from "@/components/profile/DiscoveryOutstanding";
import { useDiscoveryMode } from "@/components/profile/discoveryNavigation";
import { ClientBriefPanel } from "@/components/profile/ClientBriefPanel";

// #111: the client's objectives on their own page: the discovery
// questionnaire, the advisor's review, the full brief and the private
// discovery notes, reading and writing the same stored answers as before.
// Nothing here runs an analysis or creates a recommendation; "Continue to
// Stratovell AI" only navigates.

export default function ClientObjectivesPage() {
  return (
    <ClientOnly>
      {/* The questionnaire's view lives in the address (useSearchParams), which needs a Suspense boundary. */}
      <React.Suspense fallback={null}>
        <Inner />
      </React.Suspense>
    </ClientOnly>
  );
}

function Inner() {
  const client = useAtlasStore((s) => s.client);
  const setClient = useAtlasStore((s) => s.setClient);
  const discovery = useDiscoveryOverview();
  const { mode, go } = useDiscoveryMode();
  const [share, setShare] = React.useState<string | null>(null);
  React.useEffect(() => setShare(activeShare()), []);

  // A link to a section (#client-discovery, #client-brief) lands on it once the workspace has loaded; the jump is
  // repeated once the page's chrome has settled. A question (#dq-…) or questionnaire section (#discovery-…) is opened
  // and focused by the questionnaire itself, which first expands its section.
  React.useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id || /^(dq-|discovery-)/.test(id)) return;
    const jump = () => {
      const el = document.getElementById(id);
      (el?.closest("section[data-question]") ?? el)?.scrollIntoView({ block: "start" });
    };
    jump();
    const t = window.setTimeout(jump, 400);
    return () => window.clearTimeout(t);
  }, []);

  const ready = discovery.overview.ready;
  const proposalHref = share ? `/engagement/proposal?share=${encodeURIComponent(share)}&update=1` : "/engagement/proposal";
  const next = (finish: boolean) => (
    <DiscoveryNextAction
      finish={finish}
      ready={ready}
      mode={mode}
      onFinish={() => go("guided", discovery.guide.items[0]?.question)}
      proposalHref={proposalHref}
      proposalTestId={share ? "continue-to-share" : "continue-to-ai"}
      continueLabel="Continue to Proposal"
      draftLabel="Draft a preliminary proposal"
      linkAs={Link}
    />
  );

  return (
    <>
      <PageHeader
        eyebrow="Engagement"
        title="Client objectives"
        description="What the client told you, in five sections: household and finances, goals, risk, tax and holdings, and preferences. Record each answer, then review it. Stratovell AI relates its analysis to the reviewed brief. Nothing on this page runs an analysis or creates a recommendation."
      />

      <div className="max-w-4xl space-y-6">
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-paper ring-1 ring-inset ring-ink-100 px-4 py-3"
          data-testid="objectives-status"
          data-ready={ready}
        >
          <span className="text-[13px] text-ink-700">
            {ready ? "Required discovery is complete." : "Drafting can start now. Approval waits until required discovery is complete."}
          </span>
          {/* #123 (Codex re-review of #125, finding 3): answering a question from a Use in Claude share leads to sharing the
              updated brief through that share, with fresh consent, on the Proposal screen. */}
          {/* The next-step bar above already offers Finish required questions; this box adds only the draft route. */}
          {next(false)}
        </div>

        <DiscoveryQuestionnaire continueTo={{ href: proposalHref, label: "Continue to Proposal" }} />

        <ClientBriefPanel />

        <Card>
          <CardHeader>
            <CardTitle>Advisor discovery notes (private)</CardTitle>
          </CardHeader>
          <CardBody>
            <Textarea
              rows={3}
              aria-label="Advisor discovery notes (private)"
              value={client.advisorDiscoveryNotes ?? ""}
              onChange={(e) => setClient({ advisorDiscoveryNotes: e.target.value })}
            />
            <p className="mt-1 text-2xs text-ink-500">Private to you: never part of the client brief and never sent to Stratovell AI or Anthropic.</p>
          </CardBody>
        </Card>

        <EarlierProfile />

        <div className="flex justify-end">{next(true)}</div>
      </div>
    </>
  );
}

/**
 * The profile levels and notes from before discovery existed. Kept so older
 * proposals and saved workspaces stay as they were; never discovery answers,
 * never reviewed, never sent to Stratovell AI. The levels are read-only (no
 * second risk form); the two notes still print, labelled as earlier notes, so
 * they stay editable here.
 */
function EarlierProfile() {
  const client = useAtlasStore((s) => s.client);
  const setClient = useAtlasStore((s) => s.setClient);
  // F0: a workspace stores default levels it never asked about. They are shown only where a version approved before
  // discovery prints them (its client page has no frozen brief); otherwise no level was assessed.
  const printed = useAtlasStore((s) => s.snapshots.some((v) => !v.inputs?.clientBrief));
  // Launch: the earlier levels are shown only where a version approved before discovery prints them; a new client's
  // stored defaults were never asked about, so nothing is shown (F0).
  if (!printed) return null;
  return (
    <Card>
      <details data-testid="earlier-profile">
        <summary className="cursor-pointer list-none rounded-t-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300">
          <CardHeader>
            <CardTitle>Earlier profile fields</CardTitle>
            <CardSubtitle>Not discovery answers, not reviewed and not sent to Stratovell AI. Select to show.</CardSubtitle>
          </CardHeader>
        </summary>
        <CardBody className="space-y-3 text-[13px]">
          <p className="text-2xs text-ink-500">
            Proposals approved before discovery existed show these levels; new versions present the reviewed client brief instead. Use the questions above for what
            the client said.
          </p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
            <Level term="Risk level (earlier)" value={client.riskTolerance} />
            <Level term="Liquidity level (earlier)" value={client.liquidityNeeds} />
            <Level term="Income level (earlier)" value={client.incomeNeeds} />
          </dl>
          <div>
            <Label htmlFor="earlier-objective">Earlier objective note</Label>
            <Textarea id="earlier-objective" rows={2} value={client.investmentObjective} onChange={(e) => setClient({ investmentObjective: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="earlier-instructions">Earlier special instructions</Label>
            <Textarea id="earlier-instructions" rows={2} value={client.specialInstructions ?? ""} onChange={(e) => setClient({ specialInstructions: e.target.value })} />
          </div>
          <p className="text-2xs text-ink-500">The two notes print in the proposal under “Earlier profile notes (not part of the reviewed brief)”. Clear them to leave them out.</p>
        </CardBody>
      </details>
    </Card>
  );
}

function Level({ term, value }: { term: string; value: string }) {
  return (
    <div>
      <dt className="text-2xs text-ink-500">{term}</dt>
      <dd className={value === "Not assessed" ? "text-ink-500" : "capitalize text-ink-800"}>{value}</dd>
    </div>
  );
}
