"use client";

import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { ReadinessPill } from "./ReadinessPill";
import { Settings2 } from "lucide-react";
import { HOME } from "@/lib/legacyRoutes";
import { useFirmReturn } from "@/hooks/useFirmReturn";

export function Topbar() {
  const client = useAtlasStore((s) => s.client);
  const advisor = useAtlasStore((s) => s.advisor);
  const accounts = useAtlasStore((s) => s.accounts);
  const holdings = useAtlasStore((s) => s.holdings);
  const hydrated = useAtlasStore((s) => s.hasHydrated);
  // Task 6: the Firm page offers a way back to this screen.
  const firm = useFirmReturn()("/firm-branding");
  // Review fix round 1: the bar's height varies on a phone (two rows, more when the name wraps), so it is published as
  // --topbar-h for what sticks under it (the tab-sync alert), and kept current as the bar resizes.
  const bar = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    const el = bar.current;
    const root = document.documentElement;
    if (!el || typeof ResizeObserver === "undefined") return;
    const publish = () => root.style.setProperty("--topbar-h", `${el.getBoundingClientRect().height}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--topbar-h");
    };
  }, []);

  return (
    // Final usability task 8b: on a phone (under 640px) the bar has two rows: the wordmark, the household name (wrapping,
    // never cut) and Firm, then the readiness pill on a row of its own, also wrapping. 44px targets on a phone.
    <header ref={bar} className="sticky top-0 z-40 min-h-14 bg-paper/95 backdrop-blur-sm border-b border-ink-100 flex items-center px-4 lg:px-10 gap-3 lg:gap-4 max-sm:flex-wrap max-sm:gap-x-2 max-sm:gap-y-1 max-sm:py-1.5">
      {/* Task 3: Home (the engagement dashboard) sits behind the wordmark, outside the four stages. */}
      <Link href={HOME} className="flex shrink-0 items-center justify-center gap-2.5 rounded-md max-sm:min-h-11 max-sm:min-w-11" aria-label="Home" data-testid="home-link">
        <span className="h-8 w-8 rounded-md bg-navy-900 text-gold-300 flex items-center justify-center font-serif text-base shadow-card" aria-hidden>
          S
        </span>
        <span className="hidden sm:block text-[15px] font-serif text-ink-900 leading-none">Stratovell</span>
      </Link>
      <span className="hidden sm:block h-5 w-px bg-ink-100" aria-hidden />
      <div className="flex items-center gap-3 min-w-0 max-sm:flex-1">
        <div className="hidden md:block text-[13px] text-ink-500">Engagement</div>
        {/* Task 9: the name was cut to two letters on a phone; Task 7 gave it up to 55% of the screen beside the pill. Task
            8b: with the pill on its own row the name takes the first row's free width and wraps, so it is never cut on a
            phone; from 640px up it keeps one line, shortened with its full text in the tooltip. */}
        {/* The launch review: names nothing until the saved workspace has loaded, so a failed load never shows the sample. */}
        {hydrated && (
          <>
            <div className="min-w-0 font-medium text-ink-900 text-sm leading-snug break-words sm:truncate" data-testid="topbar-client" title={client.householdName ?? client.fullName}>{client.householdName ?? client.fullName}</div>
            <Badge tone="navy" className="hidden md:inline-flex">{client.reportingCountry} · {client.proposalOutputCurrency}</Badge>
          </>
        )}
      </div>
      {/* The pill is rendered after the saved workspace loads, so it never flashes the seed state. On a phone, its own
          row (hidden while empty); from 640px up the row is what pushes the rest of the bar to the right. */}
      <div className="flex min-w-0 items-center sm:ml-auto max-sm:order-last max-sm:basis-full max-sm:empty:hidden" data-testid="topbar-pill-row">
        {hydrated && <ReadinessPill />}
      </div>
      <div className="flex min-w-0 max-sm:shrink-0 items-center gap-2 sm:gap-4 text-xs text-ink-500 max-sm:ml-auto">
        {hydrated && (
          <div className="hidden lg:flex gap-4">
            <span><span className="text-ink-700 font-medium tabular">{accounts.length}</span> account{accounts.length === 1 ? "" : "s"}</span>
            <span><span className="text-ink-700 font-medium tabular">{holdings.length}</span> holding{holdings.length === 1 ? "" : "s"}</span>
          </div>
        )}
        <Link href={firm} className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-2 text-ink-600 hover:bg-slatey-50 hover:text-ink-900 max-sm:h-11 max-sm:w-11 max-sm:px-0" aria-label="Firm settings" title="Firm settings" data-testid="firm-link">
          <Settings2 className="h-4 w-4" aria-hidden />
          <span className="hidden xl:inline text-[13px]">Firm</span>
        </Link>
        {hydrated && (
        <div className="hidden md:flex flex-col items-end leading-tight">
          <span className="text-ink-900 text-[13px] font-medium">{advisor.name}</span>
          <span className="text-2xs">{advisor.firmName}</span>
        </div>
        )}
        {/* The firm's logo when it has one (white-label); initials otherwise. */}
        {!hydrated ? null : advisor.logoDataUrl ? (
          <Link href={firm} title="Firm & Branding" className="hidden sm:flex h-8 max-w-24 shrink-0 items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={advisor.logoDataUrl} alt={`${advisor.firmName} logo`} className="max-h-8 max-w-24 object-contain" />
          </Link>
        ) : (
        <div className="hidden sm:flex h-8 w-8 shrink-0 rounded-full bg-navy-700 text-white text-[12px] font-medium items-center justify-center">
          {advisor.name
            .split(" ")
            .filter(Boolean)
            .slice(0, 2)
            .map((s) => s[0])
            .join("")}
        </div>
        )}
      </div>
    </header>
  );
}
