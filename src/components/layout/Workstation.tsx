"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Topbar } from "./Topbar";
import { SampleBanner } from "./SampleBanner";
import { TabSyncBanner } from "./TabSyncBanner";
import { DEMO_DISCLAIMER } from "@/domain/legal";
import { NextStep, SectionTabs, StageRail } from "@/components/engagement/StageNav";
import { ENGAGEMENT_OVERVIEW, stageOfPath } from "@/lib/legacyRoutes";
import { ProposalShareProvider } from "@/components/proposal/ProposalShare";
import { cn } from "@/utils/cn";
import { ENGAGEMENT_BINDING } from "@/store/binding";
import { recordOpened } from "@/engines/engagements";

/**
 * The app's workstation chrome around a page (loaded by AppShell only where it is shown). Task 3: the top bar holds
 * Home and Firm; under it, the four engagement stages; each engagement screen leads with its one next step.
 * Statement-first onboarding keeps its own guided step, and the firm's pages are supporting, with no next step.
 */
export default function Workstation({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const showNext = pathname === ENGAGEMENT_OVERVIEW || (pathname.startsWith("/engagement/") && !!stageOfPath(pathname));
  // The client list's "Last opened": recorded when an engagement's screens open (informational; never decides anything).
  React.useEffect(() => {
    const b = ENGAGEMENT_BINDING;
    if (b.kind !== "engagement" || (b.status !== "live" && b.status !== "archived")) return;
    try {
      recordOpened(window.localStorage, b.engagementId, new Date());
    } catch {
      /* not recorded */
    }
  }, []);
  return (
    <ProposalShareProvider>
    <div className="flex min-h-screen flex-col bg-canvas text-ink-900">
      <Topbar />
      <StageRail />
      <SampleBanner />
      <TabSyncBanner />
      <main className={cn("mx-auto w-full max-w-[1500px] flex-1 px-4 py-5 lg:px-10 lg:py-8", showNext && "pb-28 lg:pb-8")}>
        {showNext && (
          // NextStep reads the address (useSearchParams), so it renders inside its own Suspense boundary.
          <React.Suspense fallback={null}>
            <NextStep />
          </React.Suspense>
        )}
        <SectionTabs />
        {children}
      </main>
      <footer role="contentinfo" className={cn("border-t border-ink-100 bg-paper px-4 py-3 text-2xs leading-relaxed text-ink-500 lg:px-10", showNext && "pb-24 lg:pb-3")}>
        <p className="mx-auto max-w-[1500px]">{DEMO_DISCLAIMER}</p>
      </footer>
    </div>
    </ProposalShareProvider>
  );
}
