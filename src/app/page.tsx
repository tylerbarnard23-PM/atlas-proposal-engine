import * as React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BadgeCheck, Bot, ClipboardList, FileText, Globe, KeyRound, Layers, MessageSquare, ShieldCheck } from "lucide-react";
import { LandingActions } from "@/components/landing/LandingActions";
import { DEMO_DISCLAIMER } from "@/domain/legal";
import { PUBLIC_DESCRIPTION, PUBLIC_TITLE } from "@/domain/publicSite";

// #123: the public introduction at the site's starting address. Server-rendered and indexable; it holds only public
// product information and clearly labelled fictional figures. A visitor's engagement stays in their browser: the only
// part of this page that reads it is LandingActions, after load, to offer Resume.

export const metadata: Metadata = {
  title: PUBLIC_TITLE,
  description: PUBLIC_DESCRIPTION,
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  openGraph: { type: "website", url: "/", siteName: "Stratovell", title: PUBLIC_TITLE, description: PUBLIC_DESCRIPTION },
  twitter: { card: "summary_large_image", title: PUBLIC_TITLE, description: PUBLIC_DESCRIPTION },
};

/** The illustrative example on this page: fictional, fixed and labelled as such. */
const EXAMPLE = {
  household: "a fictional household",
  goals: [
    ["Primary objective", "Preserve wealth"],
    ["Liquidity", "USD 50,000 withdrawal within a year"],
    ["Willingness to accept losses", "Moderate"],
    ["Time horizon", "10 years"],
  ],
  holdings: [
    ["Equity fund", "USD 350,000", "70%"],
    ["Core bond fund", "USD 125,000", "25%"],
    ["Cash", "USD 25,000", "5%"],
  ],
  mix: [
    ["Equity", "70%", "60%"],
    ["Fixed income", "25%", "30%"],
    ["Cash", "5%", "10%"],
  ],
};

const STEPS = [
  { icon: ClipboardList, title: "Review the client's goals and holdings", body: "Record the client's objectives, liquidity needs and risk, and review them. Import statements or enter holdings; every value keeps its source and date." },
  { icon: Bot, title: "Consider Claude's proposed allocation", body: "Claude proposes a mix from the reviewed goals, or explains why the current mix should stay, or asks the question that decides it. Stratovell's engines check every figure and every trade." },
  { icon: BadgeCheck, title: "Approve what the client should see", body: "Nothing is added or approved for you. You choose the trades, approve them, and freeze an approved version with its own fingerprint." },
  { icon: FileText, title: "Issue the proposal", body: "The final PDF is issued from the approved version, after the same readiness checks, so what you present is exactly what you approved." },
];

const card = "rounded-lg bg-paper ring-1 ring-ink-100 shadow-card";

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-canvas text-ink-900">
      <header className="bg-navy-950 text-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-md bg-navy-800 text-gold-300 flex items-center justify-center font-serif text-base">S</div>
            <span className="font-serif text-lg">Stratovell</span>
          </div>
          <nav aria-label="Site" className="flex items-center gap-5 text-[14px] text-white/80">
            <a href="#how-it-works" className="hover:text-white">How it works</a>
            <a href="#claude" className="hover:text-white">Claude</a>
          </nav>
        </div>
        <section className="mx-auto max-w-6xl px-4 sm:px-6 pt-10 pb-16 grid gap-10 lg:grid-cols-[1.15fr_1fr] items-start">
          <div className="space-y-6">
            <p className="text-2xs uppercase tracking-widest text-gold-300 font-semibold">Wealth proposals for advisors</p>
            <h1 className="font-serif text-4xl sm:text-5xl leading-[1.1]">From a client&apos;s goals and holdings to a proposal you approve.</h1>
            <p className="text-[17px] leading-relaxed text-white/85 max-w-xl">
              Stratovell helps an advisor review a client&apos;s objectives and holdings, consider an allocation Claude proposes, and issue a proposal only after the advisor has approved it.
            </p>
            <LandingActions />
          </div>
          <figure className="rounded-lg bg-white text-ink-900 p-5 shadow-card space-y-4" aria-labelledby="example-caption">
            <figcaption id="example-caption" className="text-2xs uppercase tracking-widest text-ink-500 font-semibold">
              Illustrative example · fictional figures · not advice
            </figcaption>
            <div>
              <h2 className="text-[13px] font-semibold text-ink-700 mb-1.5">Proposed mix for {EXAMPLE.household}</h2>
              <table className="w-full text-[14px] tabular" data-testid="landing-example-mix">
                <thead>
                  <tr className="text-left text-ink-500 text-[12px]">
                    <th className="font-medium py-1">Asset class</th>
                    <th className="font-medium py-1">Today</th>
                    <th className="font-medium py-1">Proposed</th>
                  </tr>
                </thead>
                <tbody>
                  {EXAMPLE.mix.map(([c, now, next]) => (
                    <tr key={c} className="border-t border-ink-100">
                      <td className="py-1.5">{c}</td>
                      <td className="py-1.5">{now}</td>
                      <td className="py-1.5 font-semibold">{next}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[13px] text-ink-600">
              Why: the withdrawal is due within a year, so its amount moves to cash now; a moderate willingness to accept losses fits less equity. The advisor reviews this, chooses the trades and approves them before any proposal is issued.
            </p>
          </figure>
        </section>
      </header>

      <main>
        <section id="how-it-works" className="mx-auto max-w-6xl px-4 sm:px-6 py-14 space-y-8">
          <div className="max-w-2xl space-y-2">
            <h2 className="font-serif text-3xl">How a proposal comes together</h2>
            <p className="text-ink-600">The same four steps the sample walks through, with a fictional client.</p>
          </div>
          <ol className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className={`${card} p-5 space-y-2`}>
                <div className="flex items-center gap-2 text-navy-700">
                  <s.icon className="h-5 w-5" aria-hidden />
                  <span className="text-2xs uppercase tracking-widest font-semibold">Step {i + 1}</span>
                </div>
                <h3 className="font-semibold text-[15px]">{s.title}</h3>
                <p className="text-[14px] text-ink-600 leading-relaxed">{s.body}</p>
              </li>
            ))}
          </ol>
          <div className="grid gap-4 md:grid-cols-2">
            <div className={`${card} p-5`}>
              <h3 className="font-semibold text-[15px] mb-2">The fictional client&apos;s goals</h3>
              <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-[14px]">
                {EXAMPLE.goals.map(([k, v]) => (
                  <React.Fragment key={k}>
                    <dt className="text-ink-500">{k}</dt>
                    <dd>{v}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </div>
            <div className={`${card} p-5`}>
              <h3 className="font-semibold text-[15px] mb-2">Their holdings</h3>
              <table className="w-full text-[14px] tabular">
                <tbody>
                  {EXAMPLE.holdings.map(([n, v, p]) => (
                    <tr key={n} className="border-t border-ink-100 first:border-0">
                      <td className="py-1.5">{n}</td>
                      <td className="py-1.5 text-right">{v}</td>
                      <td className="py-1.5 text-right text-ink-500">{p}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section id="claude" className="bg-paper border-y border-ink-100">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 py-14 space-y-8">
            <div className="max-w-2xl space-y-2">
              <h2 className="font-serif text-3xl">Two ways to work with Claude</h2>
              <p className="text-ink-600">Either way, Claude&apos;s proposal is a draft. It reaches a client only after you review and approve it in Stratovell.</p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <article className={`${card} p-6 space-y-3`} data-testid="claude-in-site">
                <div className="flex items-center gap-2 text-navy-700">
                  <KeyRound className="h-5 w-5" aria-hidden />
                  <h3 className="font-semibold text-[16px] text-ink-900">In Stratovell, with your Claude Console API key</h3>
                </div>
                <p className="text-[14px] text-ink-600 leading-relaxed">
                  Available now. Sign in with GitHub, connect your own Anthropic API key from the Claude Console, and start a session with your own spending limit. The analysis runs inside Stratovell and is billed to your Console account.
                </p>
                <Link href="/copilot" className="inline-flex items-center gap-1.5 text-[14px] font-medium text-navy-700 hover:text-navy-900">
                  Open Stratovell AI <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
              </article>
              <article className={`${card} p-6 space-y-3`} data-testid="claude-connector">
                <div className="flex items-center gap-2 text-navy-700">
                  <MessageSquare className="h-5 w-5" aria-hidden />
                  <h3 className="font-semibold text-[16px] text-ink-900">Use in Claude, with your Claude plan</h3>
                  <span className="ml-auto rounded-full bg-gold-50 px-2.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-gold-700 ring-1 ring-inset ring-gold-200" data-testid="connector-status">
                    Not available yet
                  </span>
                </div>
                <p className="text-[14px] text-ink-600 leading-relaxed">
                  For advisors who already use Claude: add Stratovell as a connector in Claude and work in your Claude conversation, with no GitHub account or API key. You choose the engagement, see exactly what will be shared and approve it first. Claude&apos;s draft comes back to Stratovell for your review, approval and the final PDF.
                </p>
                <ul className="text-[13px] text-ink-600 space-y-1 list-disc pl-5">
                  <li>Shared only with your approval: the reviewed objectives and the holdings in scope, by asset class and amount.</li>
                  <li>Never shared: your private discovery notes, original statements, or names and account numbers.</li>
                  <li>The conversation takes place in Claude, under your Claude account.</li>
                </ul>
                <button type="button" disabled className="inline-flex items-center gap-2 rounded-md bg-slatey-100 px-4 h-9 text-[14px] text-ink-500 cursor-not-allowed" data-testid="use-in-claude">
                  Use in Claude (coming soon)
                </button>
              </article>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 sm:px-6 py-14 grid gap-4 md:grid-cols-3">
          {[
            { icon: ShieldCheck, title: "You approve, not the software", body: "Drafts stay drafts until you add and approve them. Approved versions are frozen and fingerprinted." },
            { icon: Layers, title: "Checked by Stratovell's engines", body: "Trades are funded from holdings already owned. A sale larger than a position is refused, in the app and at issuance." },
            { icon: Globe, title: "Multi-currency by design", body: "Values keep their own currency, source and date; exchange rates are explicit and dated." },
          ].map((f) => (
            <div key={f.title} className="space-y-2">
              <f.icon className="h-5 w-5 text-navy-700" aria-hidden />
              <h3 className="font-semibold text-[15px]">{f.title}</h3>
              <p className="text-[14px] text-ink-600 leading-relaxed">{f.body}</p>
            </div>
          ))}
        </section>
      </main>

      <footer className="border-t border-ink-100 bg-paper">
        <p className="mx-auto max-w-6xl px-4 sm:px-6 py-6 text-2xs leading-relaxed text-ink-500">{DEMO_DISCLAIMER}</p>
      </footer>
    </div>
  );
}
