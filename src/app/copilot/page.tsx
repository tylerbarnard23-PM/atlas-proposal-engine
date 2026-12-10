"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { PageHeader } from "@/components/ui/Section";
import { Card, CardBody } from "@/components/ui/Card";
import { ConnectorBadge, CopilotWorkspace, ModeBadge, useCopilotMode } from "@/components/copilot/CopilotWorkspace";
import { hostedReady } from "@/components/copilot/HostedConnection";
import { ClientBriefPanel } from "@/components/profile/ClientBriefPanel";
import { PortfolioChecks, findingQuestion } from "@/components/insights/PortfolioChecks";
import { cn } from "@/utils/cn";
import type { Insight } from "@/domain/types";
import { takePendingQuestion } from "@/components/copilot/pendingQuestion";
import { useConnectorStatus, useShares } from "@/components/connector/useConnector";

export default function CopilotPage() {
  return (
    <ClientOnly>
      {/* useSearchParams needs a Suspense boundary for the static build */}
      <React.Suspense fallback={null}>
        <Inner />
      </React.Suspense>
    </ClientOnly>
  );
}

type View = "analysis" | "checks";
const VIEWS: { id: View; label: string }[] = [
  { id: "analysis", label: "AI analysis" },
  { id: "checks", label: "Portfolio checks" },
];

function Inner() {
  const mode = useCopilotMode();
  // The tab follows the URL (links, the /insights redirect, back and forward). Both views stay mounted, so
  // switching never unmounts the conversation: its answer, preview selections and any request in flight survive.
  const params = useSearchParams();
  const view: View = params?.get("view") === "checks" ? "checks" : "analysis";
  // A contextual entry point (?q=) prefills the question once; it never runs by itself. #123: a question kept through
  // sign-in (this tab only) comes back the same way; a link's own ?q= wins.
  const [initialQuestion] = React.useState(() => {
    const kept = takePendingQuestion();
    return params?.get("q") ?? kept ?? "";
  });
  // #123: Use in Claude lives here too (connection, shares and Stop sharing). Wherever Claude can be used from this
  // page (Use in Claude, or the hosted API-key path) it leads with one card; the brief and details sit inside it.
  const connector = useConnectorStatus();
  const hosted = mode?.mode === "hosted" || !!connector?.available;
  // Advisor UX phase 1: this browser's shares, read once for the page's badge and the workspace below.
  const shares = useShares(!!connector?.available);
  // The badge describes the path in use: the API-key path once it is ready, else Use in Claude where it is available.
  const apiKeyPath = mode?.mode === "live" || (mode?.mode === "hosted" && hostedReady(mode.hosted));
  // A finding replaces only the question in the box; the earlier answer stays, tied to its own question.
  const [prefill, setPrefill] = React.useState<{ text: string; seq: number } | null>(null);

  function show(v: View) {
    if (v === view) return;
    const url = new URL(window.location.href);
    if (v === "checks") url.searchParams.set("view", "checks");
    else url.searchParams.delete("view");
    window.history.pushState(null, "", url.pathname + url.search + url.hash);
  }

  // A finding goes to the analysis view as a question; nothing runs until the advisor runs it.
  function analyze(i: Insight) {
    setPrefill((p) => ({ text: findingQuestion(i), seq: (p?.seq ?? 0) + 1 }));
    show("analysis");
  }

  return (
    <>
      <PageHeader
        eyebrow="Advisory · AI-assisted"
        title="Stratovell AI"
        description={
          hosted
            ? "Connect Claude, share the engagement and review Claude's draft here. Nothing is shared without your consent, and nothing reaches a proposal until you approve it."
            : "The advisor records the client's objectives. Stratovell checks the portfolio data and calculates possible changes. Claude analyzes that information and prepares recommendations for your review and approval: drafts are a preview until you add them, and adding never approves anything."
        }
        actions={mode && (connector?.available && !apiKeyPath ? <ConnectorBadge shares={shares.shares} /> : <ModeBadge mode={mode.mode} model={mode.model} live={mode.live} hosted={mode.hosted} />)}
      />
      <div role="tablist" aria-label="Stratovell AI views" className="mb-4 flex gap-1 border-b border-ink-100 max-w-4xl">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            role="tab"
            id={`tab-${v.id}`}
            aria-selected={view === v.id}
            aria-controls={`panel-${v.id}`}
            onClick={() => show(v.id)}
            data-testid={`view-${v.id}`}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-[14px] font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300 rounded-t",
              view === v.id ? "border-navy-700 text-navy-800" : "border-transparent text-ink-500 hover:text-ink-800"
            )}
          >
            {v.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="panel-analysis" aria-labelledby="tab-analysis" hidden={view !== "analysis"}>
        {!hosted && (
          <div className="max-w-4xl mb-4">
            <ClientBriefPanel variant="compact" />
          </div>
        )}
        <Card className="max-w-4xl">
          <CardBody>
            <CopilotWorkspace initialQuestion={initialQuestion} prefill={prefill} shareId={params?.get("share") ?? null} update={params?.get("update") === "1"} connector={connector} shares={shares} />
          </CardBody>
        </Card>
      </div>
      <div role="tabpanel" id="panel-checks" aria-labelledby="tab-checks" className="max-w-4xl" hidden={view !== "checks"}>
        <PortfolioChecks onAnalyze={analyze} />
      </div>
    </>
  );
}
