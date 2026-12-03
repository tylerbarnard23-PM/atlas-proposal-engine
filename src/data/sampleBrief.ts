import type { ClientProfile } from "@/domain/types";
import { recordAnswer, recordReview } from "@/engines/clientDiscovery";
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
  return recordReview(c, now);
}
