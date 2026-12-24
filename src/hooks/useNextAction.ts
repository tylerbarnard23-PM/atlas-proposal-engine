"use client";

import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import { useWorkspaceReadiness } from "@/hooks/useWorkspaceReadiness";
import { hasPortfolioEvidence, nextAction } from "@/engines/nextAction";
import { useLatestVersion } from "@/hooks/useLatestVersion";
import { proposalFactsOf, proposalStatus } from "@/engines/proposalStatus";
import { copilotRequest } from "@/copilot/request";
import { takenUpOnly } from "@/copilot/context";
import { useProposalShare } from "@/components/proposal/ProposalShare";
import { useFirmReturn } from "@/hooks/useFirmReturn";

// Task 3: the one next action, from the shared readiness view and the latest approved version (the same status
// Review shows for it, at the shared FX clock). Task 7: with the proposal's facts (the share's confirmed state, this
// tab's waiting update and the recommendations), and the one proposal status every surface shows.
const RE_REVIEW = new Set(["allocation_current", "allocation_eligible"]);

export function useNextAction() {
  const state = useAtlasStore();
  const { view } = useWorkspaceReadiness();
  const share = useProposalShare();
  const firmReturn = useFirmReturn();
  // Task 7b: the latest version from the typed PDF history; the advisor record never issues it.
  const latest = useLatestVersion();
  return React.useMemo(() => {
    const s = share?.current ?? null;
    const req = s ? copilotRequest(state, "") : null;
    const proposal = proposalFactsOf({
      share: s,
      // Only needed against a share: the same fingerprint the share control compares (it hashes the workspace).
      inputRevision: req?.context.inputRevision ?? "",
      // Codex review of #188: whether the change since the share is only the taking-up of Claude's returned proposal.
      takenUpOnly: req && share?.returnedDraft ? takenUpOnly(req.snapshot, share.returnedDraft, s!.engagement.inputRevision) : null,
      waitingCopy: !!share?.waitingCopy,
      recommendations: state.recommendations,
      memberIds: state.workingDraft.memberIds,
      returnedIds: share?.returnedIds ?? null,
      approvedNeedsReview: view.byStage.proposal.some((i) => RE_REVIEW.has(i.code)),
      latest,
    });
    const action = nextAction({ holdings: state.holdings.length, view, latest, proposal });
    return {
      // Task 6: the firm-details step opens the Firm page with a way back here.
      action: { ...action, href: firmReturn(action.href) },
      view,
      latest,
      holdings: state.holdings.length,
      // Final usability task 7: any account or holding, however entered (the pill's "Start by adding a statement").
      evidence: hasPortfolioEvidence({ accounts: state.accounts.length, holdings: state.holdings.length }),
      proposal,
      status: proposalStatus(proposal),
    };
  }, [state, view, latest, share, firmReturn]);
}
