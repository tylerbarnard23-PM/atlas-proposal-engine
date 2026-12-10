"use client";

import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { DISCLOSURE_LIBRARY } from "@/domain/disclosureLibrary";
import { useProto } from "@/prototype/store";
import { Loading, useMounted, Wordmark } from "./Shell";

/** Supporting navigation: firm configuration lives outside the engagement stages. */
export default function Firm() {
  const mounted = useMounted();
  const s = useProto();
  if (!mounted) return <Loading />;
  const required = DISCLOSURE_LIBRARY.filter((d) => d.required);
  return (
    <>
      <header className="border-b" style={{ background: "var(--paper)", borderColor: "var(--rule)" }}>
        <div className="mx-auto flex h-14 max-w-[960px] items-center gap-4 px-4 sm:px-6">
          <Wordmark />
        </div>
      </header>
      <main className="mx-auto max-w-[960px] px-4 pb-24 pt-8 sm:px-6">
        <Link href={s.lastPath ?? "/prototype"} className="inline-flex items-center gap-1 text-[14px] no-underline muted">
          <ChevronLeft size={16} aria-hidden />
          Back
        </Link>
        <h1 className="display mt-3 text-[34px]">Firm settings</h1>
        <p className="mt-1 muted">Shared by every engagement. Set once.</p>
        <div className="mt-6 flex flex-col gap-5">
          {[
            { t: "Advisor and firm", rows: [["Advisor", s.ws.advisor.name], ["Firm", s.ws.advisor.firmName], ["Email", s.ws.advisor.email]] },
            { t: "Branding", rows: [["Logo", "Northfield mark"], ["Accent", "Navy"]] },
            { t: "Disclosures", rows: required.map((d) => [d.title, "Included in every proposal"]) },
            { t: "Market data and exchange rates", rows: [["Prices", "From statements"], ["Rates", "Daily reference rates"]] },
          ].map((sec) => (
            <section key={sec.t} className="panel">
              <h2 className="px-6 pt-5 font-semibold">{sec.t}</h2>
              <dl className="px-6 pb-4 pt-2">
                {sec.rows.map(([k, v]) => (
                  <div key={k} className="rule-b grid grid-cols-[200px_1fr] gap-4 py-2.5 text-[14px] last:border-b-0">
                    <dt className="muted">{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </main>
    </>
  );
}
