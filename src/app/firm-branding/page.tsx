"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAtlasStore } from "@/store/useStore";
import { ENGAGEMENT_BINDING, SAMPLE_MODE } from "@/store/binding";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { PageHeader } from "@/components/ui/Section";
import { Badge } from "@/components/ui/Badge";
import { FirmReturnBar, FirmSettingsView } from "@/components/firm/FirmSettings";
import { DEFAULT_ACCENT, isCustomFirm, isValidAccentColor } from "@/domain/branding";
import { bindingToken } from "@/lib/returnLink";
import { processLogoFile } from "@/utils/logoImage";
import type { AdvisorProfile } from "@/domain/types";

export default function FirmBrandingPage() {
  return (
    <ClientOnly>
      <React.Suspense fallback={null}>
        <Inner />
      </React.Suspense>
    </ClientOnly>
  );
}

function Inner() {
  const advisor = useAtlasStore((s) => s.advisor);
  const client = useAtlasStore((s) => s.client);
  const setAdvisor = useAtlasStore((s) => s.setAdvisor);
  const [logoError, setLogoError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [hexDraft, setHexDraft] = React.useState(advisor.accentColor ?? DEFAULT_ACCENT);
  // Final usability task 6: `?return=` and `?for=` (the bar checks them before use). Read from the router, so a link
  // followed inside the app shows its own values.
  const params = useSearchParams();
  const ret = { returnParam: params?.get("return") ?? null, forParam: params?.get("for") ?? null };
  const custom = isCustomFirm(advisor);

  async function onLogo(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setLogoError(null);
    try {
      setAdvisor({ logoDataUrl: await processLogoFile(file) });
    } catch (e) {
      setLogoError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function setAccent(value: string) {
    setHexDraft(value);
    if (isValidAccentColor(value)) setAdvisor({ accentColor: value.toUpperCase() });
  }

  return (
    <>
      <FirmReturnBar returnParam={ret.returnParam} forParam={ret.forParam} active={bindingToken(ENGAGEMENT_BINDING)} />
      <PageHeader
        eyebrow="Workspace · White-label"
        title="Firm & Branding"
        description={
          SAMPLE_MODE
            ? "The fictional sample's own firm. Changes here stay in the sample and never reach your clients."
            : "Your firm, not Stratovell, is what clients see. These details brand every proposal and are kept for every new client you start."
        }
        actions={
          <Badge tone={custom ? "positive" : "gold"}>{custom ? "Using your firm" : advisor.firmName.trim() ? "Using the sample firm" : "Firm not set yet"}</Badge>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_420px] gap-5">
        <FirmSettingsView
          advisor={advisor}
          hexDraft={hexDraft}
          busy={busy}
          logoError={logoError}
          onChange={setAdvisor}
          onAccent={setAccent}
          onDefaultAccent={() => {
            setHexDraft(DEFAULT_ACCENT);
            setAdvisor({ accentColor: undefined });
          }}
          onLogo={(f) => void onLogo(f)}
          onRemoveLogo={() => setAdvisor({ logoDataUrl: undefined })}
        />

        <div className="space-y-3 xl:sticky xl:top-20 self-start">
          <div className="text-2xs uppercase tracking-widest text-ink-500">What your clients see</div>
          <CoverPreview advisor={advisor} household={client.householdName ?? client.fullName} />
          <p className="text-2xs text-ink-500">
            Live preview of the proposal cover and a page header. See the full document in{" "}
            <Link href="/engagement/deliver/documents" className="text-navy-700 hover:underline">PDF Preview</Link>.
          </p>
        </div>
      </div>
    </>
  );
}

// A faithful miniature of the PDF cover and a body page header (same colors,
// type and layout as the print template), updated as the advisor types.
function CoverPreview({ advisor, household }: { advisor: AdvisorProfile; household: string }) {
  const accent = isValidAccentColor(advisor.accentColor) ? advisor.accentColor : DEFAULT_ACCENT;
  return (
    <div className="rounded-lg overflow-hidden shadow-elevated ring-1 ring-ink-100">
      <div
        className="aspect-[8.5/7] p-7 flex flex-col justify-between text-white"
        style={{ background: "radial-gradient(circle at 80% 0%, rgba(212,180,90,0.18), transparent 45%), linear-gradient(135deg, #0A1628 0%, #172F52 60%, #2A538E 100%)" }}
      >
        <div>
          <div className="text-[9px] uppercase tracking-[0.18em] font-semibold text-white/70">Confidential Wealth Proposal</div>
          {advisor.logoDataUrl && (
            <div className="inline-flex bg-white rounded-md px-2.5 py-1.5 mt-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={advisor.logoDataUrl} alt="" className="max-h-8 max-w-32 object-contain" />
            </div>
          )}
          <div className="font-serif text-[15px] mt-2.5 text-white/90">{advisor.firmName || "Your firm name"}</div>
        </div>
        <div>
          <div className="font-serif text-[22px] leading-tight">{household || "Client household"}</div>
          <div className="mt-3 text-[9px] uppercase tracking-[0.18em] text-white/60">Advisor</div>
          <div className="text-[11px]">{advisor.name || "Advisor name"}</div>
          <div className="text-[11px] text-white/80">{advisor.email}</div>
          <span className="inline-block mt-3 rounded-full border border-white/25 bg-white/10 px-2 py-0.5 text-[9px] text-[#F1E7C7]">
            SAMPLE — demonstration only
          </span>
        </div>
      </div>
      <div className="bg-white px-5 py-3 flex items-baseline justify-between border-t border-ink-100">
        <div className="font-serif text-[12px] text-ink-900">
          <span className="text-[8px] uppercase tracking-[0.16em] font-semibold mr-2" style={{ color: accent }}>01</span>
          Executive Summary
        </div>
        <div className="flex items-center gap-2">
          {advisor.logoDataUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={advisor.logoDataUrl} alt="" className="max-h-4 max-w-16 object-contain" />
          )}
          <span className="text-[8px] uppercase tracking-[0.14em] text-ink-500">{household}</span>
        </div>
      </div>
    </div>
  );
}
