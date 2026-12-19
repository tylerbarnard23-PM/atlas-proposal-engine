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

  return (
    <header className="sticky top-0 z-40 h-14 bg-paper/95 backdrop-blur-sm border-b border-ink-100 flex items-center px-4 lg:px-10 gap-3 lg:gap-4">
      {/* Task 3: Home (the engagement dashboard) sits behind the wordmark, outside the four stages. */}
      <Link href={HOME} className="flex shrink-0 items-center gap-2.5" aria-label="Home" data-testid="home-link">
        <span className="h-8 w-8 rounded-md bg-navy-900 text-gold-300 flex items-center justify-center font-serif text-base shadow-card" aria-hidden>
          S
        </span>
        <span className="hidden sm:block text-[15px] font-serif text-ink-900 leading-none">Stratovell</span>
      </Link>
      <span className="hidden sm:block h-5 w-px bg-ink-100" aria-hidden />
      <div className="flex items-center gap-3 min-w-0 max-sm:max-w-[55vw]">
        <div className="hidden md:block text-[13px] text-ink-500">Engagement</div>
        {/* Task 9: on a phone the name takes up to 55% of the screen (it was cut to two letters). Final usability task 7: the
            readiness pill keeps its words (up to 9rem, on two lines), so a long name shortens beside it instead. */}
        {/* The launch review: names nothing until the saved workspace has loaded, so a failed load never shows the sample. */}
        {hydrated && (
          <>
            <div className="font-medium text-ink-900 text-sm truncate" data-testid="topbar-client" title={client.householdName ?? client.fullName}>{client.householdName ?? client.fullName}</div>
            <Badge tone="navy" className="hidden md:inline-flex">{client.reportingCountry} · {client.proposalOutputCurrency}</Badge>
          </>
        )}
      </div>
      <div className="ml-auto flex min-w-0 max-sm:shrink-0 items-center gap-2 sm:gap-4 text-xs text-ink-500">
        {/* Rendered after the saved workspace loads, so it never flashes the seed state. */}
        {hydrated && <ReadinessPill />}
        {hydrated && (
          <div className="hidden lg:flex gap-4">
            <span><span className="text-ink-700 font-medium tabular">{accounts.length}</span> account{accounts.length === 1 ? "" : "s"}</span>
            <span><span className="text-ink-700 font-medium tabular">{holdings.length}</span> holding{holdings.length === 1 ? "" : "s"}</span>
          </div>
        )}
        <Link href={firm} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-ink-600 hover:bg-slatey-50 hover:text-ink-900" aria-label="Firm settings" title="Firm settings" data-testid="firm-link">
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
