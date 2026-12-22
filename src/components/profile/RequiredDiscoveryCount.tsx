"use client";

import { useDiscoveryOverview } from "@/components/profile/DiscoveryQuestionnaire";
import { discoveryCountText } from "@/components/profile/discoveryGuidance";

/** Final polish P2: the questionnaire's own required count, wherever discovery progress is shown outside it. */
export function RequiredDiscoveryCount() {
  const { guide } = useDiscoveryOverview();
  return <span data-testid="discovery-count">{discoveryCountText(guide)}</span>;
}
