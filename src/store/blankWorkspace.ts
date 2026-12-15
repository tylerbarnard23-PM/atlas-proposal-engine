// A blank client's workspace, with no side effects (the store module binds a tab and saves when it loads, so the client
// list builds new engagements from here). Used by the store's Start a new client and by New engagement.

import type { AtlasState } from "./useStore";
import { SEED_FX_RATES } from "@/data/seedFxRates";
import { DISCLOSURE_LIBRARY } from "@/domain/disclosureLibrary";
import { DEFAULT_PROPOSAL_SECTIONS } from "@/engines/proposalEngine";
import { newWorkingDraft } from "@/engines/allocationDesk";

/** The saved workspace's version (src/store/useStore.ts persists with it). */
export const STORE_VERSION = 13;
/**
 * The oldest saved version whose data the current store reads as is (its migration adds and rewrites nothing). PR 1:
 * v12 only allowed new discovery fields and states, so the client list summarises a v11 workspace without opening it.
 * PR 3: v13 adds an empty classification list, which the client list never reads, so a v11 or v12 workspace is still
 * summarised as is.
 */
export const STORE_READS_AS_IS_SINCE = 11;

export const blankWorkspace = (): AtlasState => {
  const now = new Date().toISOString();
  const clientId = `cli_${Math.random().toString(36).slice(2, 10)}`;
  const advisorId = `adv_${Math.random().toString(36).slice(2, 10)}`;
  return {
    client: {
      id: clientId,
      fullName: "",
      countryOfResidence: "US",
      taxResidency: "US",
      reportingCountry: "US",
      baseCurrency: "USD",
      proposalOutputCurrency: "USD",
      locale: "en-US",
      riskTolerance: "moderate",
      investmentObjective: "",
      timeHorizonYears: 10,
      liquidityNeeds: "moderate",
      incomeNeeds: "modest",
      taxSensitivity: "moderate",
    },
    advisor: { id: advisorId, name: "", email: "", firmName: "" },
    accounts: [],
    holdings: [],
    fxRates: SEED_FX_RATES, // reference rates remain useful on a blank slate
    recommendations: [],
    insights: [],
    dismissedInsights: [],
    sourceDocuments: [],
    marketDataByIdentifier: {},
    proposalSections: DEFAULT_PROPOSAL_SECTIONS,
    proposal: {
      id: `prop_${Math.random().toString(36).slice(2, 10)}`,
      clientId,
      advisorId,
      title: "Wealth Proposal",
      createdAt: now,
      updatedAt: now,
      approvalStatus: "draft",
      sections: DEFAULT_PROPOSAL_SECTIONS,
      recommendationIds: [],
      assumptionIds: [],
      disclosureIds: DISCLOSURE_LIBRARY.filter((d) => d.required).map((d) => d.id),
    },
    disclosures: DISCLOSURE_LIBRARY,
    pdfHistory: [],
    fxRefresh: null,
    fxConfirmation: null,
    workingDraft: newWorkingDraft(now),
    alternatives: [],
    strategies: [],
    models: [],
    approvedList: [],
    snapshots: [],
    classifications: [],
    // PR 5a: a new engagement's shares start private (explicit, so starting a client never keeps the last one's choice).
    shareSettings: undefined,
    hasHydrated: true,
  };
};
