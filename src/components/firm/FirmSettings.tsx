"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ImageUp, RotateCcw, Trash2 } from "lucide-react";
import { Card, CardBody, CardHeader, CardSubtitle, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Input";
import { DEFAULT_ACCENT, isValidAccentColor } from "@/domain/branding";
import { HOME } from "@/lib/legacyRoutes";
import { returnTarget, safeReturnPath } from "@/lib/returnLink";
import type { AdvisorProfile } from "@/domain/types";

// Final usability task 6: the Firm page's form, with a visible label tied to every input, and its "Back to" bar. Kept
// apart from the page (which reads the store) so the markup can be checked.

export interface FirmSettingsProps {
  advisor: AdvisorProfile;
  hexDraft: string;
  busy: boolean;
  logoError: string | null;
  onChange: (patch: Partial<AdvisorProfile>) => void;
  onAccent: (value: string) => void;
  onDefaultAccent: () => void;
  onLogo: (file: File | undefined) => void;
  onRemoveLogo: () => void;
}

// Inputs are 44px tall on a phone (touch targets), 36px from the small breakpoint up.
const FIELD = "max-sm:h-11";

export function FirmSettingsView(p: FirmSettingsProps) {
  const uid = React.useId();
  const id = (name: string) => `firm-${name}-${uid.replace(/[^\w-]/g, "")}`;
  const fileRef = React.useRef<HTMLInputElement>(null);
  const { advisor } = p;
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Firm & advisor of record</CardTitle>
          <CardSubtitle>Shown on the proposal cover, page footers and the client profile section. Kept for every new client.</CardSubtitle>
        </CardHeader>
        <CardBody className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field id={id("name")} label="Firm name" className="sm:col-span-2">
            <Input id={id("name")} className={FIELD} autoComplete="organization" value={advisor.firmName} onChange={(e) => p.onChange({ firmName: e.target.value })} />
          </Field>
          <Field id={id("advisor")} label="Advisor name">
            <Input id={id("advisor")} className={FIELD} autoComplete="name" value={advisor.name} onChange={(e) => p.onChange({ name: e.target.value })} />
          </Field>
          <Field id={id("email")} label="Email">
            <Input id={id("email")} className={FIELD} type="email" autoComplete="email" value={advisor.email} onChange={(e) => p.onChange({ email: e.target.value })} />
          </Field>
          <Field id={id("phone")} label="Phone">
            <Input id={id("phone")} className={FIELD} type="tel" autoComplete="tel" value={advisor.phone ?? ""} onChange={(e) => p.onChange({ phone: e.target.value })} />
          </Field>
          <p className="sm:col-span-2 text-2xs text-ink-500 leading-relaxed">
            Disclosures refer to the adviser as <code className="bg-slatey-100 rounded px-1">[Firm]</code>. Once you replace the sample firm
            name, proposals use your firm name there instead.
          </p>
          <p className="sm:col-span-2 text-2xs text-ink-500 leading-relaxed border-t border-ink-100 pt-3">
            The advisor of record remains responsible for the suitability and implementation of every recommendation in a
            proposal. Stratovell does not autonomously provide financial, tax, legal, or investment advice.
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Logo</CardTitle>
          <CardSubtitle>PNG, JPEG or WebP. It&apos;s redrawn as a clean PNG (max 512 px, 200 KB) and stays in this browser.</CardSubtitle>
        </CardHeader>
        <CardBody className="space-y-3">
          <div className="flex flex-wrap items-center gap-4">
            <div className="h-20 w-40 rounded-md ring-1 ring-ink-200 bg-paper flex items-center justify-center overflow-hidden">
              {advisor.logoDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={advisor.logoDataUrl} alt={`${advisor.firmName} logo`} className="max-h-16 max-w-36 object-contain" />
              ) : (
                <span className="text-2xs text-ink-400">No logo</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileRef}
                id={id("logo")}
                type="file"
                aria-label="Logo image file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  p.onLogo(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <Button onClick={() => fileRef.current?.click()} loading={p.busy} iconLeft={<ImageUp className="h-4 w-4" />} className={FIELD}>
                {advisor.logoDataUrl ? "Replace logo" : "Upload logo"}
              </Button>
              {advisor.logoDataUrl && (
                <Button variant="ghost" onClick={p.onRemoveLogo} iconLeft={<Trash2 className="h-4 w-4" />} className={FIELD}>
                  Remove
                </Button>
              )}
            </div>
          </div>
          {p.logoError && (
            <p role="alert" className="text-[13px] text-negative-600">{p.logoError}</p>
          )}
          <p className="text-2xs text-ink-500 leading-relaxed">
            Logos are never fetched from a web address: the PDF is rendered on a server, and having it load arbitrary links
            is a security risk. SVG files aren&apos;t accepted because they can contain scripts.
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Accent color</CardTitle>
          <CardSubtitle>Used for section labels and highlights in the proposal.</CardSubtitle>
        </CardHeader>
        <CardBody className="flex flex-wrap items-end gap-3">
          <input
            id={id("accent-picker")}
            type="color"
            aria-label="Accent color"
            value={isValidAccentColor(p.hexDraft) ? p.hexDraft : DEFAULT_ACCENT}
            onChange={(e) => p.onAccent(e.target.value)}
            className="h-9 w-14 max-sm:h-11 rounded-md border border-ink-200 bg-paper p-1 cursor-pointer"
          />
          <Field id={id("accent")} label="Accent color (hex)">
            <Input
              id={id("accent")}
              value={p.hexDraft}
              onChange={(e) => p.onAccent(e.target.value.trim())}
              className={`w-32 font-mono ${FIELD}`}
              maxLength={7}
              aria-invalid={!isValidAccentColor(p.hexDraft)}
              aria-describedby={isValidAccentColor(p.hexDraft) ? undefined : id("accent-error")}
            />
          </Field>
          <Button variant="ghost" iconLeft={<RotateCcw className="h-4 w-4" />} onClick={p.onDefaultAccent} className={FIELD}>
            Default
          </Button>
          {!isValidAccentColor(p.hexDraft) && (
            <span id={id("accent-error")} className="text-[12px] text-negative-600">
              Use a six-digit hex color, e.g. #1F3F6E.
            </span>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function Field({ id, label, children, className }: { id: string; label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <Label htmlFor={id} className="normal-case tracking-normal text-[12.5px] text-ink-700">
        {label}
      </Label>
      {children}
    </div>
  );
}

/**
 * "Back to <step>": shown when the Firm page was opened with `?return=`. It returns only to a same-origin path made in
 * the engagement this tab shows (safeReturnPath); for any other return value it offers the clients home instead, never
 * another client's screen. Nothing is shown without `?return=`.
 */
export function FirmReturnBar({ returnParam, forParam, active }: { returnParam: string | null; forParam: string | null; active: string }) {
  if (!returnParam) return null;
  const safe = safeReturnPath(returnParam, forParam, active);
  const target = safe ? returnTarget(safe) : { href: HOME, label: "Back to clients" };
  // A well-formed path made in another engagement (this tab switched client since): say why it doesn't go back there.
  const moved = !safe && !!forParam && !!safeReturnPath(returnParam, forParam, forParam);
  return (
    <nav aria-label="Return to your work" className="mb-4" data-testid="firm-return">
      <Link
        href={target.href}
        className="inline-flex min-h-11 sm:min-h-9 items-center gap-2 rounded-md bg-navy-50 px-3.5 text-[14px] font-medium text-navy-800 ring-1 ring-navy-200 hover:bg-navy-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400"
        data-testid="firm-return-link"
      >
        {/* Onboarding's firm-first step continues forward to the statement upload; every other return goes back. */}
        {target.label.startsWith("Continue") ? null : <ArrowLeft className="h-4 w-4" aria-hidden />}
        {target.label}
        {target.label.startsWith("Continue") ? <ArrowRight className="h-4 w-4" aria-hidden /> : null}
      </Link>
      {moved && (
        <p className="mt-1.5 text-[12.5px] text-ink-500" data-testid="firm-return-moved">
          This tab now shows a different client than the one you came from, so it doesn&apos;t go back there.
        </p>
      )}
    </nav>
  );
}
