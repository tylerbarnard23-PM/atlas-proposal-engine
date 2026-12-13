"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  UserSquare,
  ClipboardList,
  Inbox,
  FileSearch,
  ListTree,
  Activity,
  Wand2,
  FileText,
  Eye,
  ScrollText,
  Settings,
  Bot,
  Building2,
  PieChart,
  BadgeCheck,
} from "lucide-react";
import { cn } from "@/utils/cn";
import { useAtlasStore } from "@/store/useStore";
import { useWorkspaceReadiness } from "@/hooks/useWorkspaceReadiness";
import { useReadinessNudge } from "@/components/proposal/readinessNudge";

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  group?: string;
}

/** The primary navigation. Portfolio checks (formerly Insights) live inside Stratovell AI. */
export const NAV: NavItem[] = [
  // Set up once, before any client work, so it leads the menu.
  { label: "Firm & Branding", href: "/firm-branding", icon: <Building2 className="h-4 w-4" />, group: "Your Firm" },
  { label: "Dashboard", href: "/dashboard", icon: <LayoutDashboard className="h-4 w-4" />, group: "Overview" },
  { label: "Client Profile", href: "/client-profile", icon: <UserSquare className="h-4 w-4" />, group: "Overview" },
  // #111: the client's objectives (discovery, review and the brief) have their own page, right after the profile.
  { label: "Client objectives", href: "/client-objectives", icon: <ClipboardList className="h-4 w-4" />, group: "Overview" },
  { label: "Import Center", href: "/import-center", icon: <Inbox className="h-4 w-4" />, group: "Data" },
  { label: "Statement Workbench", href: "/statement-workbench", icon: <FileSearch className="h-4 w-4" />, group: "Data" },
  { label: "Accounts & Assets", href: "/accounts-assets", icon: <ListTree className="h-4 w-4" />, group: "Data" },
  { label: "Exchange rates", href: "/market-data", icon: <Activity className="h-4 w-4" />, group: "Data" },
  { label: "Allocation desk", href: "/allocation-desk", icon: <PieChart className="h-4 w-4" />, group: "Advisory" },
  { label: "Recommendations", href: "/recommendations", icon: <Wand2 className="h-4 w-4" />, group: "Advisory" },
  { label: "Stratovell AI", href: "/copilot", icon: <Bot className="h-4 w-4" />, group: "Advisory" },
  { label: "Proposal Builder", href: "/proposal-builder", icon: <FileText className="h-4 w-4" />, group: "Proposal" },
  { label: "PDF Preview", href: "/pdf-preview", icon: <Eye className="h-4 w-4" />, group: "Proposal" },
  { label: "Review & present", href: "/review", icon: <BadgeCheck className="h-4 w-4" />, group: "Proposal" },
  { label: "Assumptions & Disclosures", href: "/assumptions-disclosures", icon: <ScrollText className="h-4 w-4" />, group: "Proposal" },
  { label: "Settings", href: "/settings", icon: <Settings className="h-4 w-4" />, group: "Workspace" },
];

export function Sidebar() {
  const pathname = usePathname();
  const groups = Array.from(new Set(NAV.map((n) => n.group ?? "")));
  const hydrated = useAtlasStore((s) => s.hasHydrated);
  const { view } = useWorkspaceReadiness();
  const nudged = useReadinessNudge();
  // Task 2: the count lives in the top bar and the readiness panel only. The menu shows no numbers of its own; when a
  // locked action is tried, the pages that hold required items are highlighted ("Show me").
  const holdsItems = new Set(view.required.map((i) => i.href.split(/[?#]/)[0]));

  return (
    <aside className="hidden md:flex w-[260px] shrink-0 flex-col border-r border-ink-100 bg-paper">
      <div className="px-5 pt-5 pb-4 border-b border-ink-100">
        <Link href="/dashboard" className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-md bg-navy-900 text-gold-300 flex items-center justify-center font-serif text-base shadow-card">
            S
          </div>
          <div>
            <div className="text-[15px] font-serif text-ink-900 leading-none">Stratovell</div>
            <div className="text-2xs uppercase tracking-widest text-ink-500 mt-1">Proposal System</div>
          </div>
        </Link>
      </div>
      <nav className="flex-1 overflow-y-auto py-3">
        {groups.map((g) => (
          <div key={g} className="px-3 pb-3">
            {g && (
              <div className="text-2xs uppercase tracking-widest text-ink-400 font-semibold px-2 pt-3 pb-1.5">{g}</div>
            )}
            <ul className="space-y-0.5">
              {NAV.filter((n) => (n.group ?? "") === g).map((item) => {
                const active = pathname?.startsWith(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={cn(
                        "flex items-center gap-2.5 rounded-md px-2 h-8 text-[13px] transition-colors",
                        active
                          ? "bg-navy-50 text-navy-800 font-medium"
                          : "text-ink-600 hover:bg-slatey-50 hover:text-ink-900",
                        // Pages with open readiness items light up when the advisor
                        // tries a locked action, pointing them to where the work is.
                        hydrated && nudged && holdsItems.has(item.href) &&
                          "bg-warning-50 ring-2 ring-warning-500 text-ink-900 font-medium animate-pulse"
                      )}
                    >
                      <span
                        className={cn(
                          "shrink-0",
                          active ? "text-navy-700" : "text-ink-400"
                        )}
                      >
                        {item.icon}
                      </span>
                      <span className="flex-1">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="px-5 py-3 border-t border-ink-100 text-2xs text-ink-500 leading-relaxed">
        Advisor-led platform · AI drafts, advisor decides · Advisor approval required.
      </div>
    </aside>
  );
}
