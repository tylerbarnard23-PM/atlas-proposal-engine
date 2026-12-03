import "./globals.css";
import type { Metadata } from "next";
import AppShell from "@/components/layout/AppShell";
import { publicOrigin } from "@/domain/publicSite";

// #123: app pages show a workspace held in the visitor's browser, so they are not indexed. The public introduction
// (src/app/page.tsx) opts in with its own metadata.
export const metadata: Metadata = {
  metadataBase: publicOrigin(),
  title: "Stratovell Proposal System: Advisor Proposal Workspace",
  description:
    "Advisor-first global proposal platform for wealth advisors, RIAs, private banks, family offices, and institutional consultants.",
  robots: { index: false, follow: false },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
