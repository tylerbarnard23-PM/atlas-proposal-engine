"use client";

import * as React from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { SharePreview, useShareBuild } from "@/components/connector/SharePreview";
import { CONTINUE_PROMPT, openShare, rememberActiveShare, updateShare, type OpenedShare } from "@/components/connector/useConnector";
import { localRef } from "@/copilot/connectorMask";
import { SAMPLE_MODE, useAtlasStore } from "@/store/useStore";

// #123 (Codex's re-review of #125, finding 3), now in place on Stratovell AI: share the updated engagement with Claude
// through the share and connector the advisor already has. The same consent preview as the first Share, of exactly what
// will be sent; nothing is sent until "Share the update with Claude". The share's link, tokens and expiry stay; its
// earlier draft is cleared, and Claude reads the update on its next tool call.

/** Advisor UX phase 1: the answer card's wording for the same update (what was answered, then the same preview). */
export interface ShareUpdateAnswer {
  /** The answers as the advisor reads them, in this workspace's names. */
  summary: { subject: string; fact: string; value: string }[];
}

export function ShareUpdate({ shareId, grantHours, onCancel, answer }: { shareId: string; grantHours: number; onCancel: () => void; answer?: ShareUpdateAnswer }) {
  const [share, setShare] = React.useState<OpenedShare | null | "loading">("loading");
  React.useEffect(() => {
    rememberActiveShare(shareId);
    setShare("loading");
    openShare(shareId).then(setShare, () => setShare(null));
  }, [shareId]);

  return (
    <section className="rounded-md ring-1 ring-inset ring-gold-200 bg-white px-3 py-3 space-y-3" aria-labelledby="share-update-h" data-testid="share-update-panel">
      <h3 id="share-update-h" className="text-[15px] font-semibold text-ink-900">
        {answer ? "Share answer with Claude" : "Share the update with Claude"}
      </h3>
      {share === "loading" ? (
        <p className="text-[13px] text-ink-600">Opening the share…</p>
      ) : !share ? (
        <p className="text-[13px] text-ink-800" data-testid="share-update-gone">
          This share was stopped, has expired, or wasn&apos;t made from this browser. Connect Claude again (below) to share this engagement.
        </p>
      ) : (
        <Update shareId={shareId} share={share} grantHours={grantHours} onCancel={onCancel} answer={answer} />
      )}
    </section>
  );
}

function Update({ shareId, share, grantHours, onCancel, answer }: { shareId: string; share: OpenedShare; grantHours: number; onCancel: () => void; answer?: ShareUpdateAnswer }) {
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
      <p className="text-[13px] text-ink-800" data-testid="share-update-other">
        This share is for another engagement or proposal than the one open here, so this update can&apos;t be sent through it. Open the engagement you shared, or connect Claude again for this one.
      </p>
    );

  return (
    <div className="space-y-4" data-testid="share-update">
      {answer ? (
        <div className="space-y-1" data-testid="share-answer-summary">
          <p className="text-[13px] text-ink-700">Your answer, as it is now recorded in this engagement:</p>
          <ul className="list-disc pl-5 text-[13px] text-ink-800">
            {answer.summary.map((x) => (
              <li key={`${x.subject}-${x.fact}`}>
                {x.subject}, {x.fact.toLowerCase()}: <strong>{x.value}</strong>
              </li>
            ))}
          </ul>
          <p className="text-[13px] text-ink-700">It goes to the Claude conversation you already connected, inside the updated engagement below (Claude sees the share&apos;s labels, not these names). Nothing is sent until you choose.</p>
        </div>
      ) : (
        <p className="text-[13px] text-ink-700">Send the updated engagement to the Claude conversation you already connected. Check what will be shared first; nothing is sent until you choose.</p>
      )}
      <SharePreview build={build} recipient="Claude" grantHours={grantHours} />
      {build.preview.emptyScope && (
        <p className="text-[13px] text-negative-600" data-testid="connector-empty-scope">
          This proposal&apos;s scope has no accounts, so there is nothing to share. Choose accounts on the allocation desk first.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="lg" onClick={send} loading={busy} disabled={busy || build.preview.emptyScope} data-testid="share-update-send">
          {answer ? "Share answer with Claude" : "Share the update with Claude"}
        </Button>
        <button type="button" onClick={onCancel} className="text-[14px] text-navy-700 underline underline-offset-2" data-testid="share-update-cancel">
          Not now
        </button>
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
    </div>
  );
}
