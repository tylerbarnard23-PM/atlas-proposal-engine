"use client";

import * as React from "react";

import { useMemo } from "react";
import { useAtlasStore } from "@/store/useStore";
import { useNormalizedHoldings } from "@/hooks/useNormalizedHoldings";
import { useFxNow } from "@/hooks/useFxNow";
import { evaluateWorkspaceReadiness, readinessOk } from "@/engines/complianceEngine";
import { briefFactsOf, readinessTasks } from "@/engines/readinessTasks";

// Readiness for the whole workspace, shared by the top bar, sidebar, banners
// and pages so every surface shows the same status, at the shared FX clock.
// Task 2: `view` groups the same checks by stage (readinessTasks); its count is
// the failing checks. Optional and informational items come from the client
// brief and never gate anything.
export function useWorkspaceReadiness() {
  const client = useAtlasStore((s) => s.client);
  const advisor = useAtlasStore((s) => s.advisor);
  const accounts = useAtlasStore((s) => s.accounts);
  const recommendations = useAtlasStore((s) => s.recommendations);
  const disclosures = useAtlasStore((s) => s.disclosures);
  const fxRates = useAtlasStore((s) => s.fxRates);
  const sourceDocuments = useAtlasStore((s) => s.sourceDocuments);
  const fxConfirmation = useAtlasStore((s) => s.fxConfirmation);
  const workingDraft = useAtlasStore((s) => s.workingDraft);
  const alternatives = useAtlasStore((s) => s.alternatives);
  const classifications = useAtlasStore((s) => s.classifications);
  const snapshots = useAtlasStore((s) => s.snapshots);
  const drafts = React.useMemo(() => [workingDraft, ...alternatives], [workingDraft, alternatives]);
  const { holdings } = useNormalizedHoldings();
  const now = useFxNow();
  return useMemo(() => {
    const checks = evaluateWorkspaceReadiness({ drafts, client, advisor, accounts, holdings, recommendations, disclosures, fxRates, sourceDocuments, fxConfirmation, now, classifications, versions: snapshots });
    const failing = checks.filter((c) => !c.passed);
    const view = readinessTasks(checks, briefFactsOf(client, holdings, classifications));
    return { checks, failing, ready: readinessOk(checks), view };
  }, [client, advisor, accounts, holdings, recommendations, disclosures, fxRates, sourceDocuments, fxConfirmation, now, drafts, classifications, snapshots]);
}
