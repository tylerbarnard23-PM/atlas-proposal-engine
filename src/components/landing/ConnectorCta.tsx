"use client";

import { useConnectorStatus } from "@/components/connector/useConnector";

/** #123: the landing page's Use in Claude status, live from the server (rendered as not available until known). */
export function ConnectorBadge() {
  const status = useConnectorStatus();
  const on = !!status?.available;
  return (
    <span
      className={`ml-auto whitespace-nowrap rounded-full px-2.5 py-0.5 text-2xs font-semibold uppercase tracking-wider ring-1 ring-inset ${on ? "bg-positive-50 text-positive-600 ring-positive-500/30" : "bg-gold-50 text-gold-700 ring-gold-200"}`}
      data-testid="connector-status"
    >
      {on ? "Available" : "Not available yet"}
    </span>
  );
}
