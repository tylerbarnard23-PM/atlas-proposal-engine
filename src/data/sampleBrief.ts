import type { ClientProfile } from "@/domain/types";
import { recordAnswer, recordReview, setClarification } from "@/engines/clientDiscovery";
import { SEED_CLIENT } from "./seedClient";

/**
 * #123: the fictional sample's client brief. A visitor who opens the sample sees a proposal prepared on the first visit,
 * so every discovery question is answered and reviewed, with no conflict or missing detail. They're recorded through
 * the same discovery engine an advisor uses, so each review's hash matches its answer. Only a newly opened sample gets
 * this; the advisor's own workspace seed and anything already saved are untouched.
 */
export function sampleClient(now: string): ClientProfile {
  let c: ClientProfile = SEED_CLIENT;
  c = recordAnswer(c, "objectives", { primary: "preserve_wealth", secondary: ["generate_income"] }, now);
  c = recordAnswer(c, "timeHorizon", { years: 25 }, now);
  c = recordAnswer(c, "liquidity", { need: "planned", amount: 150_000, currency: "USD", timing: "within_1_year" }, now);
  c = recordAnswer(c, "income", { need: "needed", amount: 120_000, currency: "USD", frequency: "annually" }, now);
  c = recordAnswer(c, "lossWillingness", { level: "moderate" }, now);
  c = recordAnswer(c, "lossAbility", { level: "moderate" }, now);
  c = recordAnswer(c, "taxSensitivity", { level: "high" }, now);
  c = recordAnswer(c, "securitiesToRetain", { securities: [] }, now);
  c = recordAnswer(c, "restrictedInvestments", { securities: ["BAYN.DE"] }, now);
  c = recordAnswer(c, "otherConstraints", { text: "" }, now);
  // PR 2 (docs/roadmap/DISCOVERY_SCREENS.md): the required items added with the discovery screens. The rationales and
  // the overall assessment are the fictional advisor's own; nothing here is derived or scored.
  c = setClarification(c, "lossWillingness", "Held through the 2020 and 2022 declines; would wait rather than sell after a fall of about a fifth.", now);
  c = setClarification(c, "lossAbility", "Long horizon and income from the family business, set against a planned withdrawal within a year and illiquid private holdings.", now);
  c = recordAnswer(c, "behaviour", { declineResponse: "wait", feeling: "balance", tolerableFall: "10_20", pastDecline: "held", pastDeclineWhen: "2020 and 2022" }, now);
  c = recordAnswer(c, "riskAssessment", { level: "moderate", rationale: "Willingness and capacity are both moderate, consistent with the clients' own answers about a decline." }, now);
  // The two positions at or above the concentration review level in the sample's holdings (tested against the facts).
  c = recordAnswer(
    c,
    "concentrations",
    {
      positions: [
        { key: "Blackwell Biotech Advisors LLC — 60% Equity", label: "Blackwell Biotech Advisors LLC — 60% Equity", intent: "undecided", reasons: ["attachment", "other"], constraints: "Family business; any sale follows the succession plan." },
        { key: "CGP-IV-019", label: "Cambridge Growth Partners IV — LP Interest", intent: "undecided", reasons: ["lock_up"], constraints: "Capital calls through 2029; no secondary sale planned." },
      ],
    },
    now
  );
  return recordReview(c, now);
}
