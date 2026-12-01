"use client";

import Link from "next/link";
import { useConnectorStatus } from "@/components/connector/useConnector";

/** #123: the landing page's Use in Claude status and action, live from the server (rendered as not available until known). */
export function ConnectorBadge() {
  const status = useConnectorStatus();
  const on = !!status?.available;
  return (
    <span
      className={`ml-auto rounded-full px-2.5 py-0.5 text-2xs font-semibold uppercase tracking-wider ring-1 ring-inset ${on ? "bg-positive-50 text-positive-600 ring-positive-500/30" : "bg-gold-50 text-gold-700 ring-gold-200"}`}
      data-testid="connector-status"
    >
      {on ? "Available" : "Not available yet"}
    </span>
  );
}

export function ConnectorAction() {
  const status = useConnectorStatus();
  if (status?.available)
    return (
      <Link href="/use-in-claude" className="inline-flex items-center gap-2 rounded-md bg-navy-900 px-4 h-9 text-[14px] font-medium text-white hover:bg-navy-800" data-testid="use-in-claude">
        Use in Claude
      </Link>
    );
  return (
    <button type="button" disabled className="inline-flex items-center gap-2 rounded-md bg-slatey-100 px-4 h-9 text-[14px] text-ink-500 cursor-not-allowed" data-testid="use-in-claude">
      Use in Claude (coming soon)
    </button>
  );
}
