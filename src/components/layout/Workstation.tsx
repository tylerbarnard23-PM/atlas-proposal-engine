"use client";

import * as React from "react";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { SampleBanner } from "./SampleBanner";
import { TabSyncBanner } from "./TabSyncBanner";
import { DEMO_DISCLAIMER } from "@/domain/legal";

/** The app's workstation chrome around a page (loaded by AppShell only where it is shown). */
export default function Workstation({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-canvas text-ink-900">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <Topbar />
        <SampleBanner />
        <TabSyncBanner />
        <main className="flex-1 px-6 py-6 lg:px-10 lg:py-8 max-w-[1500px] w-full mx-auto">{children}</main>
        <footer
          role="contentinfo"
          className="border-t border-ink-100 bg-paper px-6 lg:px-10 py-3 text-2xs leading-relaxed text-ink-500"
        >
          <p className="max-w-[1500px] mx-auto">{DEMO_DISCLAIMER}</p>
        </footer>
      </div>
    </div>
  );
}
