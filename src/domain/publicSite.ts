// #123: what search engines and link previews may say about Stratovell: public product information only, never
// anything from a workspace. The production address is the public starting point; a deployment may set its own.

export const PUBLIC_TITLE = "Stratovell: wealth proposals from a client's goals and holdings, approved by the advisor";
export const PUBLIC_DESCRIPTION =
  "Review a client's goals and holdings, consider the allocation Claude proposes, and issue a proposal only after you approve it. Try a sample proposal with a fictional household.";
export const PRODUCTION_ORIGIN = "https://atlas-proposal-engine.vercel.app";

/**
 * The site's public origin: the first address of STRATOVELL_PUBLIC_ORIGINS (the dual-domain migration's primary
 * address) when it is a valid https URL, else STRATOVELL_PUBLIC_ORIGIN when it is, else the production address.
 */
export function publicOrigin(env: Record<string, string | undefined> = process.env): URL {
  for (const candidate of [env.STRATOVELL_PUBLIC_ORIGINS?.split(",")[0]?.trim(), env.STRATOVELL_PUBLIC_ORIGIN]) {
    try {
      const u = new URL(candidate ?? "");
      if (u.protocol === "https:") return new URL(u.origin);
    } catch {
      /* not set or not a URL */
    }
  }
  return new URL(PRODUCTION_ORIGIN);
}
