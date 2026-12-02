"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Copy } from "lucide-react";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { PageHeader } from "@/components/ui/Section";
import { Card, CardBody } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { SharePreview, useShareBuild } from "@/components/connector/SharePreview";
import { CONTINUE_PROMPT, openShare, rememberActiveShare, updateShare, useConnectorStatus, type OpenedShare } from "@/components/connector/useConnector";
import { localRef } from "@/copilot/connectorMask";
import { SAMPLE_MODE, useAtlasStore } from "@/store/useStore";

// #123 (Codex's re-review of #125, finding 3): share the updated engagement with Claude through the share and connector
// the advisor already has. The same consent preview as the first Share, of exactly what will be sent; nothing is sent
// until "Share the update with Claude". The share's link, tokens and expiry stay; its earlier draft is cleared, and Claude
// reads the update on its next tool call.

export default function ShareUpdatePage() {
  return (
    <ClientOnly>
      {/* useSearchParams needs a Suspense boundary for the static build */}
      <React.Suspense fallback={null}>
        <Inner />
      </React.Suspense>
    </ClientOnly>
  );
}

function Inner() {
  // From the router, not window.location: on an in-app link the address bar may not have changed yet when this renders.
  const shareId = useSearchParams()?.get("share") ?? null;
  const [share, setShare] = React.useState<OpenedShare | null | "loading">("loading");
  React.useEffect(() => {
    if (!shareId) return setShare(null);
    rememberActiveShare(shareId);
    setShare("loading");
    openShare(shareId).then(setShare, () => setShare(null));
  }, [shareId]);
  const status = useConnectorStatus();

  return (
    <>
      <PageHeader eyebrow="Advisory · Claude" title="Share the update with Claude" description="Send the updated engagement to the Claude conversation you already connected. Check what will be shared first; nothing is sent until you choose." />
      <div className="max-w-3xl space-y-4">
        {share === "loading" ? (
          <p className="text-[14px] text-ink-600">Opening the share…</p>
        ) : !share || !shareId ? (
          <Card>
            <CardBody className="space-y-2" data-testid="share-update-gone">
              <p className="text-[14px] text-ink-800">This share was stopped, has expired, or wasn&apos;t made from this browser.</p>
              <p className="text-[14px] text-ink-600">
                <Link href="/use-in-claude" className="underline">Connect Stratovell in Claude again</Link> to share this engagement.
              </p>
            </CardBody>
          </Card>
        ) : (
          <Update shareId={shareId} share={share} grantHours={status?.grantHours ?? 24} />
        )}
      </div>
    </>
  );
}

function Update({ shareId, share, grantHours }: { shareId: string; share: OpenedShare; grantHours: number }) {
  const clientId = useAtlasStore((s) => s.client.id);
  const alternativeId = useAtlasStore((s) => s.workingDraft.id);
  const build = useShareBuild(share.engagement.shareSalt ?? null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const ref = localRef(share.engagement, { clientId, alternativeId });
  const same = share.engagement.clientId === ref.clientId && share.engagement.alternativeId === ref.alternativeId && !!share.engagement.fromSample === SAMPLE_MODE;
  const [copied, setCopied] = React.useState(false);

  async function send() {
    setBusy(true);
    setError(null);
    const r = await updateShare(shareId, build.body);
    if (!r.ok) {
      setError(r.error);
      setBusy(false);
      return;
    }
    window.location.assign(`/copilot?share=${encodeURIComponent(shareId)}`);
  }

  if (!same)
    return (
      <Card>
        <CardBody className="space-y-2" data-testid="share-update-other">
          <p className="text-[14px] text-ink-800">This share is for another engagement or alternative than the one open here, so this update can&apos;t be sent through it.</p>
          <p className="text-[14px] text-ink-600">
            Open the engagement you shared, or <Link href="/use-in-claude" className="underline">connect Stratovell in Claude again</Link> for this one.
          </p>
        </CardBody>
      </Card>
    );

  return (
    <Card>
      <CardBody className="space-y-4" data-testid="share-update">
        <SharePreview build={build} recipient="Claude" grantHours={grantHours} />
        {build.preview.emptyScope && (
          <p className="text-[13px] text-negative-600" data-testid="connector-empty-scope">
            This proposal&apos;s scope has no accounts, so there is nothing to share. Choose accounts on the allocation desk first.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="lg" onClick={send} loading={busy} disabled={busy || build.preview.emptyScope} data-testid="share-update-send">
            Share the update with Claude
          </Button>
          <Link href={`/copilot?share=${encodeURIComponent(shareId)}`} className="text-[14px] text-navy-700 underline underline-offset-2">
            Not now
          </Link>
        </div>
        <div className="rounded-md bg-slatey-50 px-3 py-2 text-[13px] text-ink-700 space-y-1" data-testid="share-update-next">
          <p>Then, in the same Claude conversation, ask:</p>
          <p className="flex flex-wrap items-start gap-2">
            <em className="flex-1 min-w-0 not-italic" data-testid="share-update-prompt">
              {CONTINUE_PROMPT}
            </em>
            <Button size="sm" variant="secondary" iconLeft={<Copy className="h-3.5 w-3.5" />} onClick={() => navigator.clipboard?.writeText(CONTINUE_PROMPT).then(() => setCopied(true), () => setCopied(false))}>
              {copied ? "Copied" : "Copy prompt"}
            </Button>
          </p>
        </div>
        {error && (
          <p role="alert" className="text-[14px] text-negative-600" data-testid="share-update-error">
            {error}
          </p>
        )}
      </CardBody>
    </Card>
  );
}
