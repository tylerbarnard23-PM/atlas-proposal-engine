"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { focusAnchor } from "./StageNav";
import { InStage } from "@/components/ui/stageContext";

// Task 3: each section is the page it replaces, loaded on its own so a stage only fetches the section in view.
const SECTIONS: Record<string, React.ComponentType> = {
  "client/goals": dynamic(() => import("@/app/client-objectives/page")),
  "client/profile": dynamic(() => import("@/app/client-profile/page")),
  "portfolio/accounts": dynamic(() => import("@/app/accounts-assets/page")),
  "portfolio/statements": dynamic(() => import("@/app/import-center/page")),
  "portfolio/workbench": dynamic(() => import("@/app/statement-workbench/page")),
  "portfolio/exposure": dynamic(() => import("@/components/exposure/ExposureSection")),
  "proposal/": dynamic(() => import("@/components/proposal/ProposalStage")),
  "proposal/allocation": dynamic(() => import("@/app/allocation-desk/page")),
  "deliver/review": dynamic(() => import("@/app/review/page")),
  "deliver/documents": dynamic(() => import("@/app/pdf-preview/page")),
  "deliver/contents": dynamic(() => import("@/app/proposal-builder/page")),
};

export function StageSection({ id }: { id: string }) {
  const Section = SECTIONS[id];
  // A link's #anchor (kept through a legacy redirect) is reached once the section has rendered.
  React.useEffect(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (hash) focusAnchor(hash);
  }, [id]);
  return (
    <InStage.Provider value={true}>
      <Section />
    </InStage.Provider>
  );
}
