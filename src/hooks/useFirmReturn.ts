"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { ENGAGEMENT_BINDING } from "@/store/binding";
import { bindingToken, withReturn } from "@/lib/returnLink";

/** This tab's binding as the Firm page's `for` value (decided once, when the tab loads). */
export const RETURN_BINDING = bindingToken(ENGAGEMENT_BINDING);

/**
 * Final usability task 6: links into the Firm page carry this screen (`return`) and this tab's engagement (`for`), so
 * the Firm page can offer "Back to <step>". Other links are unchanged. Applied only after mount, so the server's markup
 * and the first client render agree.
 */
export function useFirmReturn(): (href: string) => string {
  const pathname = usePathname() ?? "";
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  return React.useCallback((href: string) => (mounted ? withReturn(href, pathname, RETURN_BINDING) : href), [mounted, pathname]);
}
