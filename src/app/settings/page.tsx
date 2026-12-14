"use client";

import Link from "next/link";
import { useAtlasStore } from "@/store/useStore";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { PageHeader, SectionDivider } from "@/components/ui/Section";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { WorkspaceBackupPanel } from "@/components/settings/WorkspaceBackupPanel";
import { AiConnectionPanel } from "@/components/settings/AiConnectionPanel";

export default function SettingsPage() {
  return (
    <ClientOnly>
      <Inner />
    </ClientOnly>
  );
}

function Inner() {

  return (
    <>
      <PageHeader
        eyebrow="Workspace"
        title="Settings"
        description="The AI connection, local persistence, backups and the exchange-rate source. Environment configuration is managed at the deployment level."
      />

      <SectionDivider>AI connection</SectionDivider>
      <AiConnectionPanel />

      <SectionDivider>Persistence</SectionDivider>
      <Card className="mb-5">
        <CardBody className="space-y-3">
          <p className="text-sm text-ink-700">
            All advisor-entered data is saved in this browser via <code className="text-2xs bg-slatey-100 rounded px-1 py-0.5">localStorage</code>, each client as its own engagement, kept apart from the others. Start, archive or delete clients from your client list; firm &amp; branding are saved with each client.
          </p>
          <Link href="/clients" className="inline-flex h-9 items-center rounded-md bg-white px-4 text-sm font-medium text-ink-900 border border-ink-200 hover:bg-slatey-50" data-testid="settings-clients">
            Open your clients
          </Link>
        </CardBody>
      </Card>

      <SectionDivider>Backup &amp; restore</SectionDivider>
      <WorkspaceBackupPanel />

      <SectionDivider>Exchange rates</SectionDivider>
      <Card>
        <CardHeader><CardTitle>Exchange-rate source</CardTitle></CardHeader>
        <CardBody className="space-y-2">
          <p className="text-sm text-ink-700">
            Exchange rates come from Frankfurter (ECB reference rates) when you refresh them on the{" "}
            <Link href="/market-data" className="font-medium text-navy-700 hover:underline">Exchange rates</Link> page, or from rates you add there by hand. No key or account is needed.
          </p>
          <p className="text-2xs text-ink-500 leading-relaxed">
            Proposals don&apos;t need a security-price feed: holding values come from statements, advisor entry and approved values, each with its own date.
          </p>
        </CardBody>
      </Card>
    </>
  );
}
