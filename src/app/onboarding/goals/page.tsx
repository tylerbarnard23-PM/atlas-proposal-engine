"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { PageHeader } from "@/components/ui/Section";
import { Card, CardBody, CardHeader, CardSubtitle, CardTitle } from "@/components/ui/Card";
import { DiscoveryQuestionnaire } from "@/components/profile/DiscoveryQuestionnaire";
import { HouseholdAccounts, householdNameOf } from "@/components/onboarding/HouseholdAccounts";
import { clientBrief } from "@/engines/clientDiscovery";

// Statement-first onboarding, step 2: what the statements supplied, carried forward read-only, then what they can't:
// the client's goals, liquidity needs and restrictions, recorded and reviewed in the existing discovery questionnaire.
// Prepare proposal with Claude only navigates to Stratovell AI, where sharing still needs the advisor's consent.

export default function OnboardingGoalsPage() {
  return (
    <ClientOnly>
      <Inner />
    </ClientOnly>
  );
}

const primaryLink =
  "inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-4 h-10 text-[14px] font-medium text-white hover:bg-navy-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300";

function Inner() {
  const client = useAtlasStore((s) => s.client);
  const accounts = useAtlasStore((s) => s.accounts);
  const b = clientBrief(client);
  const household = householdNameOf(client) ?? "this household";
  const next = (
    <div className="flex flex-wrap items-center gap-3">
      <Link href="/engagement/proposal" className={primaryLink} data-testid="prepare-with-claude">
        Prepare proposal with Claude <ArrowRight className="h-4 w-4" />
      </Link>
      <span className="text-2xs text-ink-500">Opens the Proposal screen. Nothing is shared with Claude until you consent there.</span>
    </div>
  );

  return (
    <>
      <PageHeader
        eyebrow="New engagement"
        title="Client goals"
        description={`The statements supplied ${household}'s accounts, holdings and values. Record what they can't: the client's goals, time horizon, liquidity needs, income, attitude to losses, tax sensitivity and restrictions. Then record your review.`}
      />
      <div className="max-w-4xl space-y-5">
        <Card data-testid="carried-forward">
          <CardHeader>
            <CardTitle>From the statements</CardTitle>
            <CardSubtitle>
              Carried forward as reviewed on import. Values are unconfirmed until you confirm them in{" "}
              <Link href="/engagement/portfolio/accounts" className="underline">
                Accounts &amp; Assets
              </Link>
              .
            </CardSubtitle>
          </CardHeader>
          <CardBody>
            {accounts.length ? (
              <HouseholdAccounts />
            ) : (
              <p className="text-[13px] text-ink-700">
                No accounts yet. <Link href="/onboarding" className="underline">Upload client statements</Link> first, or enter holdings manually.
              </p>
            )}
            <p className="mt-3">
              <Link href="/onboarding" className="inline-flex items-center gap-1 text-[13px] text-ink-600 underline" data-testid="back-to-statements">
                <ArrowLeft className="h-3.5 w-3.5" /> Add or update statements
              </Link>
            </p>
          </CardBody>
        </Card>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-paper ring-1 ring-inset ring-ink-100 px-4 py-3" data-testid="goals-status">
          <span className="text-[13px] text-ink-700">
            {b.counts.answered} of {b.counts.total} answered · {b.counts.reviewed} reviewed
            {b.counts.stale ? ` · ${b.counts.stale} changed since review` : ""}
          </span>
          {next}
        </div>

        <DiscoveryQuestionnaire />

        <div className="flex justify-end">{next}</div>
      </div>
    </>
  );
}
