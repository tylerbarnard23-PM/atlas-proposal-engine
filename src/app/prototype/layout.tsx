import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Newsreader, Public_Sans } from "next/font/google";
import "./proto.css";
import ControlsPanel from "@/components/prototype/ControlsPanel";

// Redesign prototype: never served by the production deployment, never indexed, and linked from no production page.
const display = Newsreader({ subsets: ["latin"], variable: "--font-display", weight: ["400", "500", "600"], display: "swap" });
const ui = Public_Sans({ subsets: ["latin"], variable: "--font-ui", display: "swap" });

export const metadata: Metadata = {
  title: "Stratovell prototype (fictional data)",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default function PrototypeLayout({ children }: { children: React.ReactNode }) {
  if (process.env.VERCEL_ENV === "production") notFound();
  return (
    <div className={`proto ${display.variable} ${ui.variable}`}>
      {children}
      <ControlsPanel />
    </div>
  );
}
