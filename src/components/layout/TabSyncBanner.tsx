"use client";

import * as React from "react";
import { AlertTriangle, RefreshCw, X } from "lucide-react";
import { tabSync } from "@/store/useStore";
import type { TabSyncNotice } from "@/store/tabSync";
import { useTabSyncNotice } from "./useTabSync";

/**
 * #127: shown when this tab follows a save made in another Stratovell tab. A refused change and a newer version are
 * alerts that stay in view (under the top bar) until dismissed or reloaded; a routine update is a status the advisor can
 * dismiss.
 */
export function TabSyncBanner() {
  const notice = useTabSyncNotice();
  return notice ? <TabSyncBannerView notice={notice} /> : null;
}

/**
 * Final usability task 8b, review fix round 1: an alert sticks under the top bar at every width. The top bar is 56px
 * from 640px up and two rows (or more, when the name wraps) on a phone, so it publishes its measured height as
 * `--topbar-h` (src/components/layout/Topbar.tsx); 3.5rem until it has.
 */
export function TabSyncBannerView({ notice }: { notice: TabSyncNotice }) {
  const alert = notice.kind !== "updated";
  const text =
    notice.kind === "updated"
      ? "This tab now shows changes saved in another Stratovell tab. If you had something open for editing here, check it before saving."
      : notice.kind === "refused"
        ? "Another Stratovell tab saved changes first, so your last change in this tab wasn't saved. This tab now shows the latest saved work: make that change again if you still need it."
        : notice.kind === "deleted"
          ? "This client's engagement was deleted in this browser, or isn't in it. Nothing in this tab is saved."
          : "A newer version of Stratovell saved this workspace in another tab. Changes made in this tab aren't saved. Reload this tab to keep working.";
  return (
    <div
      role={alert ? "alert" : "status"}
      className={
        alert
          ? "sticky top-[var(--topbar-h,3.5rem)] z-30 border-b border-warning-500/40 bg-warning-50 px-6 lg:px-10 py-2.5 text-[13px] text-ink-800"
          : "border-b border-navy-100 bg-navy-50 px-6 lg:px-10 py-2.5 text-[13px] text-ink-800"
      }
      data-testid="tab-sync-notice"
      data-kind={notice.kind}
    >
      <div className="max-w-[1500px] mx-auto flex items-start gap-2">
        {alert ? <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-warning-600" aria-hidden /> : <RefreshCw className="h-4 w-4 mt-0.5 shrink-0 text-navy-700" aria-hidden />}
        <p className="flex-1">{text}</p>
        {notice.kind === "deleted" ? (
          <a href="/clients" className="font-medium text-navy-700 underline underline-offset-2" data-testid="tab-sync-clients">
            Open your clients
          </a>
        ) : notice.kind === "newer" ? (
          <button type="button" className="font-medium text-navy-700 underline underline-offset-2" onClick={() => window.location.reload()} data-testid="tab-sync-reload">
            Reload this tab
          </button>
        ) : (
          <button type="button" className="text-ink-600 hover:text-ink-900" onClick={() => tabSync.dismiss()} aria-label="Dismiss" data-testid="tab-sync-dismiss">
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
