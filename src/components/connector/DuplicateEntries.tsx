import * as React from "react";
import { CONNECTOR_ADDRESSES, otherConnectorEntry } from "./connectorAddresses";
import { CLAUDE_CONNECTORS_URL } from "./useConnector";

// UI polish PR 6, 8p: during the migration Claude can list two Stratovell entries. A connection belongs to the address
// it was made at, and each address keeps its own saved work in this browser, so the entry to keep is the one at this
// page's address. Shown only on the two production addresses; text only, nothing about connections changes.

export const CLAUDE_PLUGINS_URL = "https://claude.ai/customize/plugins";

const link = "text-navy-700 underline underline-offset-2";

export function DuplicateEntries({ address }: { address: string }) {
  const other = otherConnectorEntry(address);
  if (!other) return null;
  const which = (a: string) => (a === CONNECTOR_ADDRESSES.primary ? "plugin 0.1.2" : "plugin 0.1.1 or the connector added before the move");
  return (
    <div className="rounded-md bg-slatey-50 px-3 py-2 text-[12px] text-ink-700 space-y-1" data-testid="use-in-claude-duplicates">
      <p className="font-medium text-ink-800">If Claude lists two Stratovell entries</p>
      <p>
        While Stratovell moves to its new address, Claude can show both: {which(address)} at <span className="font-mono break-all">{address}</span>, and {which(other)} at{" "}
        <span className="font-mono break-all">{other}</span>. Keep the one at {address}: it is this page&apos;s address, where this browser keeps your work.
      </p>
      <p>
        Remove the other in Claude: a custom connector under{" "}
        <a href={CLAUDE_CONNECTORS_URL} target="_blank" rel="noopener" className={link}>
          Customize › Connectors
        </a>
        , a plugin under{" "}
        <a href={CLAUDE_PLUGINS_URL} target="_blank" rel="noopener" className={link}>
          Customize › Plugins
        </a>
        . Shares made through it stay until they expire or you stop them at its own address.
      </p>
    </div>
  );
}
