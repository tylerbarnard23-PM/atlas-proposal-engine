"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { ENGAGEMENT_BINDING } from "@/store/binding";
import { bindingToken, returnHere, withReturn } from "@/lib/returnLink";

/** This tab's binding as the Firm page's `for` value (decided once, when the tab loads). */
export const RETURN_BINDING = bindingToken(ENGAGEMENT_BINDING);

/**
 * Final usability task 6: links into the Firm page carry this screen (`return`: its path and view keys, so Back lands
 * on the same step) and this tab's engagement (`for`), so the Firm page can offer "Back to <step>". Other links are
 * unchanged. Applied only after mount, so the server's markup and the first client render agree.
 *
 * The query is read from the address after each render (the router updates the address while it commits, after this
 * component has rendered), rather than with useSearchParams, which would need a Suspense boundary around every screen
 * that shows a readiness link.
 */
export function useFirmReturn(): (href: string) => string {
  const pathname = usePathname() ?? "";
  const [search, setSearch] = React.useState<string | null>(null);
  React.useEffect(() => {
    const now = window.location.search;
    if (now !== search) setSearch(now);
  });
  React.useEffect(() => {
    const onPop = () => setSearch(window.location.search);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return React.useCallback((href: string) => (search === null ? href : withReturn(href, returnHere(pathname, search), RETURN_BINDING)), [search, pathname]);
}
