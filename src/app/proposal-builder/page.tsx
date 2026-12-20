"use client";

import * as React from "react";
import Link from "next/link";
import { useAtlasStore } from "@/store/useStore";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { PageHeader, SectionDivider } from "@/components/ui/Section";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input, Label, Textarea } from "@/components/ui/Input";
import { useNormalizedHoldings } from "@/hooks/useNormalizedHoldings";
import { useFxNow } from "@/hooks/useFxNow";
import { applyRecommendationsToProposed, sectionLabel } from "@/engines/proposalEngine";
import { clientTopicFindings, contentsInclusion } from "@/engines/pdfDocuments";
import { ReadinessLine } from "@/components/proposal/ReadinessPanel";
import { ChevronRight } from "lucide-react";

export default function ProposalBuilderPage() {
  return (
    <ClientOnly>
      <Inner />
    </ClientOnly>
  );
}

function Inner() {
  const client = useAtlasStore((s) => s.client);
  const advisor = useAtlasStore((s) => s.advisor);
  const recs = useAtlasStore((s) => s.recommendations);
  const proposal = useAtlasStore((s) => s.proposal);
  const sections = useAtlasStore((s) => s.proposalSections);
  const toggleSection = useAtlasStore((s) => s.toggleSection);
  const setProposalNotes = useAtlasStore((s) => s.setProposalNotes);
  const accounts = useAtlasStore((s) => s.accounts);
  const fxRates = useAtlasStore((s) => s.fxRates);
  const classifications = useAtlasStore((s) => s.classifications);
  const { holdings } = useNormalizedHoldings();
  const now = useFxNow();
  // Final usability task 8a (controller ruling 3): what a version approved now prints, from the findings the client PDF
  // itself reads, over the evaluator's proposed holdings for the approved actions.
  const inclusion = React.useMemo(() => {
    const approved = recs.filter((r) => r.approvedByAdvisor);
    const fx = { reportingCurrency: client.proposalOutputCurrency, rates: fxRates, now };
    const proposedHoldings = applyRecommendationsToProposed(holdings, approved, accounts, fx).holdings;
    return contentsInclusion(sections, clientTopicFindings({ client, accounts, holdings, proposedHoldings, approved, classifications }));
  }, [recs, client, fxRates, now, holdings, accounts, sections, classifications]);

  return (
    <>
      <PageHeader
        eyebrow="Proposal Builder"
        title={proposal.title}
        description="Choose the sections that appear in the client deliverable, write the engagement note, and confirm advisor approval before generating the PDF."
        actions={
          <>
            <Link href="/engagement/deliver/documents">
              <Button variant="secondary" iconRight={<ChevronRight className="h-4 w-4" />}>Preview PDF</Button>
            </Link>
          </>
        }
      />

      <ReadinessLine className="mb-5" />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          <Card>
            <CardHeader><CardTitle>Sections</CardTitle></CardHeader>
            <CardBody className="p-0!">
              <ul className="divide-y divide-ink-100">
                {sections.map((s) => (
                  <li key={s.key} className="px-5 py-3 flex items-center justify-between">
                    <div>
                      <div className="text-[14px] text-ink-900 font-medium">{sectionLabel(s)}</div>
                      <div className="text-2xs text-ink-500 mt-0.5">{s.required ? "Required" : "Optional"}</div>
                      {inclusion.sections.find((r) => r.key === s.key)?.reason && (
                        <div className="text-2xs text-ink-700 mt-0.5" data-inclusion={s.key}>{inclusion.sections.find((r) => r.key === s.key)!.reason}</div>
                      )}
                    </div>
                    <label className="flex items-center gap-2 text-[12px] text-ink-700">
                      <input
                        type="checkbox"
                        checked={s.enabled}
                        onChange={() => toggleSection(s.key)}
                        disabled={s.required}
                      />
                      Include
                    </label>
                  </li>
                ))}
              </ul>
              <div className="px-5 py-3 border-t border-ink-100">
                <div className="text-[13px] text-ink-900 font-medium">Lines inside sections</div>
                <div className="text-2xs text-ink-500 mt-0.5">What a version approved now prints. A topic is left out only when the records show it doesn&apos;t apply; its caveats and disclosures still print.</div>
                <ul className="mt-2 space-y-1">
                  {inclusion.topics.map((t) => (
                    <li key={t.key} className="text-[12px]" data-topic={t.key}>
                      <span className="text-ink-900">{t.label}</span>
                      <span className="text-ink-500">: {t.reason}.</span>
                      {!t.included && <span className="text-ink-500"> {t.stillPrints}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader><CardTitle>Engagement Note (visible at the top of the executive summary)</CardTitle></CardHeader>
            <CardBody>
              <Label>Advisor note</Label>
              <Textarea
                rows={6}
                value={proposal.notes ?? ""}
                onChange={(e) => setProposalNotes(e.target.value)}
                placeholder="Frame the engagement, the client's stated priorities, and the spirit of the recommendations..."
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader><CardTitle>Approved Recommendations in PDF</CardTitle></CardHeader>
            <CardBody>
              <ul className="space-y-2">
                {recs.filter((r) => r.includeInPdf && r.approvedByAdvisor).map((r) => (
                  <li key={r.id} className="flex items-center justify-between text-[13px]">
                    <span className="text-ink-900">{r.title}</span>
                    <Badge tone="positive">Approved</Badge>
                  </li>
                ))}
                {recs.filter((r) => r.includeInPdf && r.approvedByAdvisor).length === 0 && (
                  <li className="text-sm text-ink-500">No approved recommendations marked for inclusion. Visit Recommendations to approve.</li>
                )}
              </ul>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader><CardTitle>Output</CardTitle></CardHeader>
            <CardBody className="space-y-2 text-[13px]">
              <div className="flex justify-between"><span className="text-ink-500">Currency</span><span>{client.proposalOutputCurrency}</span></div>
              <div className="flex justify-between"><span className="text-ink-500">Country</span><span>{client.reportingCountry}</span></div>
              <div className="flex justify-between"><span className="text-ink-500">Status</span><span className="capitalize">{proposal.approvalStatus.replace("_", " ")}</span></div>
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
