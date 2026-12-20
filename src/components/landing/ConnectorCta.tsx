"use client";

import { useConnectorStatus, type ConnectorStatus } from "@/components/connector/useConnector";

/** Whether Use in Claude is available here: only when the server says so (not while checking, not after a failure). */
export const connectorOn = (status: ConnectorStatus | null): boolean => !!status?.available;

/** #123: the landing page's Use in Claude status, live from the server (rendered as not available until known). */
export function ConnectorBadge() {
  const on = connectorOn(useConnectorStatus());
  return (
    <span
      className={`ml-auto whitespace-nowrap rounded-full px-2.5 py-0.5 text-2xs font-semibold uppercase tracking-wider ring-1 ring-inset ${on ? "bg-positive-50 text-positive-600 ring-positive-500/30" : "bg-gold-50 text-gold-700 ring-gold-200"}`}
      data-testid="connector-status"
    >
      {on ? "Available" : "Not available yet"}
    </span>
  );
}
