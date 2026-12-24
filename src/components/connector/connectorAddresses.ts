import { PRODUCTION_ORIGIN } from "@/domain/publicSite";

// UI polish PR 6, 8p (docs/roadmap/UI_POLISH_PR6_SHARING.md): the two production connector addresses during the
// migration (DUAL_DOMAIN_CONNECTOR.md). The original address keeps the existing connectors and plugins 0.1.0 and 0.1.1;
// plugin 0.1.2 uses the Stratovell address. Display only: which address a request is for is decided by the server.

export const CONNECTOR_ADDRESSES = {
  /** The original connector address: plugins 0.1.0 and 0.1.1, and custom connectors added before the migration. */
  legacy: `${PRODUCTION_ORIGIN}/api/mcp`,
  /** Stratovell's primary address: plugin 0.1.2. */
  primary: "https://stratovell.vercel.app/api/mcp",
} as const;

/** The other production entry Claude may also list, when this page's connector address is one of the two; else null. */
export function otherConnectorEntry(address: string): string | null {
  if (address === CONNECTOR_ADDRESSES.primary) return CONNECTOR_ADDRESSES.legacy;
  if (address === CONNECTOR_ADDRESSES.legacy) return CONNECTOR_ADDRESSES.primary;
  return null;
}
