"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

// #123: the workstation chrome (sidebar, top bar, sample banner) reads the workspace store, and loading the store
// saves a workspace in the browser. It is loaded only on pages that show it, so the public introduction and the
// sample's own pages never create or rewrite anyone's workspace.
const Workstation = dynamic(() => import("./Workstation"));

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // PDF preview / print routes bypass the workstation chrome so Puppeteer and the
  // iframe preview see only the proposal document; so does the D3 meeting view.
  if (pathname?.startsWith("/proposal-pdf") || pathname?.startsWith("/proposal-print") || pathname?.startsWith("/meeting/")) {
    return <>{children}</>;
  }
  // #123: the public introduction and the page that leaves the sample have their own layout.
  // #123 part 2: so does Use in Claude's consent page.
  if (pathname === "/" || pathname?.startsWith("/sample/") || pathname?.startsWith("/oauth/")) return <>{children}</>;
  // The redesign prototype has its own shell and its own fictional state; it never loads the workspace store.
  if (pathname === "/prototype" || pathname?.startsWith("/prototype/")) return <>{children}</>;
  return <Workstation>{children}</Workstation>;
}
