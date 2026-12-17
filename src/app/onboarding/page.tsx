"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, FileUp, Loader2, XCircle } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { PageHeader } from "@/components/ui/Section";
import { Card, CardBody, CardHeader, CardSubtitle, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Input";
import { ImportResult, pdfErrorMessage, readStatementPdf } from "@/components/import/PdfImport";
import { HouseholdAccounts, householdNameOf } from "@/components/onboarding/HouseholdAccounts";
import { StatementCommit } from "@/components/onboarding/StatementCommit";
import type { ShownStatementRow } from "@/engines/statementSuggestions";
import type { ExtractionResult } from "@/domain/types";
import type { ImportReview } from "@/engines/importCompleteness";

// Statement-first onboarding (docs/roadmap/STATEMENT_FIRST_ONBOARDING.md): upload the client's statements one at a time,
// review each against its own total with the existing import review, see where it goes and which accounts it adds or
// updates, then add it. Nothing is written until the advisor commits; Cancel discards only the statement on screen.

type State =
  | { step: "idle" }
  | { step: "reading"; fileName: string; page: number; total: number }
  | { step: "review"; result: ExtractionResult; file: File; seq: number }
  | { step: "error"; message: string };

export default function OnboardingPage() {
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
  const setClient = useAtlasStore((s) => s.setClient);
  const accounts = useAtlasStore((s) => s.accounts);
  const [state, setState] = React.useState<State>({ step: "idle" });
  const [review, setReview] = React.useState<ImportReview>({});
  // Final usability task 5: "Confirm statement values" at the end of the review, recorded once the statement is saved.
  // Fix round 1: the rows shown as eligible when the advisor confirmed (null: not confirmed).
  const [confirmValues, setConfirmValues] = React.useState<ShownStatementRow[] | null>(null);
  const [added, setAdded] = React.useState<string | null>(null);
  const seq = React.useRef(0);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const household = householdNameOf(client);
  // The household name is asked for while the engagement has no accounts yet; it stays editable until the first statement.
  const [naming] = React.useState(() => accounts.length === 0);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setAdded(null);
    setReview({});
    setConfirmValues(null);
    setState({ step: "reading", fileName: file.name, page: 0, total: 0 });
    try {
      const result = await readStatementPdf(file, (page, total) => setState({ step: "reading", fileName: file.name, page, total }));
      setState({ step: "review", result, file, seq: ++seq.current });
    } catch (e) {
      setState({ step: "error", message: pdfErrorMessage(e) });
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const choose = () => fileRef.current?.click();
  const hasAccounts = accounts.length > 0;

  return (
    <>
      <PageHeader
        eyebrow="New engagement"
        title="Upload client statements"
        description="Statements are read in this browser and aren't uploaded. Review each one against its own total, see which accounts it adds or updates, then add it to the household. Values arrive unconfirmed: you confirm them before a final proposal."
      />
      <div className="max-w-4xl space-y-5">
        <Card data-testid="onboarding-destination">
          <CardHeader>
            <CardTitle>Household</CardTitle>
            <CardSubtitle>The statements you add go to this household.</CardSubtitle>
          </CardHeader>
          <CardBody className="space-y-3">
            {naming ? (
              <div className="grid gap-3 sm:grid-cols-2 max-w-2xl">
                <div>
                  <Label htmlFor="household-name">Household name</Label>
                  <Input
                    id="household-name"
                    value={client.householdName ?? ""}
                    placeholder="For example, Okafor Household"
                    onChange={(e) => setClient({ householdName: e.target.value })}
                    data-testid="household-name"
                  />
                </div>
                <div>
                  <Label htmlFor="client-name">Client name (optional)</Label>
                  <Input
                    id="client-name"
                    value={client.fullName ?? ""}
                    placeholder="As the client is addressed"
                    onChange={(e) => setClient({ fullName: e.target.value })}
                    data-testid="client-name"
                  />
                </div>
              </div>
            ) : (
              <p className="text-[14px] text-ink-900" data-testid="destination-name">
                {household ?? "This engagement"}
              </p>
            )}
            <HouseholdAccounts caption={hasAccounts ? "Saved in this browser: a reload shows the same accounts and total." : undefined} />
          </CardBody>
        </Card>

        <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} data-testid="statement-file" />

        {state.step === "review" ? (
          <Card data-testid="statement-review">
            <CardHeader>
              <CardTitle>{state.file.name}</CardTitle>
              <CardSubtitle>Check the statement as read against its own total, fix what couldn&apos;t be read, then add it.</CardSubtitle>
            </CardHeader>
            <CardBody>
              <ImportResult
                result={state.result}
                fileName={state.file.name}
                review={review}
                onReview={(next) => {
                  setReview(next);
                  setConfirmValues(null);
                }}
                confirmValues={confirmValues}
                onConfirmValues={setConfirmValues}
                actions={
                  <StatementCommit
                    key={state.seq}
                    result={state.result}
                    file={state.file}
                    review={review}
                    confirmValues={confirmValues}
                    household={household}
                    onCancel={() => setState({ step: "idle" })}
                    onCommitted={(summary) => {
                      setAdded(summary);
                      setState({ step: "idle" });
                    }}
                  />
                }
              />
            </CardBody>
          </Card>
        ) : (
          <Card data-testid="statement-next">
            <CardBody className="space-y-3">
              {added && (
                <p role="status" className="flex items-start gap-2 text-[14px] text-positive-600" data-testid="statement-added">
                  <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" /> {added}
                </p>
              )}
              {state.step === "reading" && (
                <p role="status" className="flex items-center gap-2 text-[13px] text-ink-700">
                  <Loader2 className="h-4 w-4 animate-spin" /> Reading {state.fileName}
                  {state.total > 0 && ` · page ${state.page} of ${state.total}`}
                </p>
              )}
              {state.step === "error" && (
                <p role="alert" className="flex items-start gap-2 text-[13px] text-negative-600">
                  <XCircle className="h-4 w-4 mt-0.5 shrink-0" /> {state.message}
                </p>
              )}
              {hasAccounts ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" onClick={choose} disabled={state.step === "reading"} iconLeft={<FileUp className="h-4 w-4" />} data-testid="add-another-statement">
                    Add another statement
                  </Button>
                  <Link href="/onboarding/goals" className={primaryLink} data-testid="continue-to-goals">
                    Continue to client goals <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              ) : (
                <div className="space-y-2">
                  <Button onClick={choose} disabled={state.step === "reading"} iconLeft={<FileUp className="h-4 w-4" />} data-testid="choose-statement">
                    Choose a statement PDF
                  </Button>
                  <p className="text-2xs text-ink-500">One statement at a time: a PDF with a holdings table and its total. Scans and other formats: use the Import Center.</p>
                </div>
              )}
            </CardBody>
          </Card>
        )}

        <p className="text-[13px] text-ink-600">
          No statements to hand?{" "}
          <Link href="/engagement/portfolio/accounts" className="underline" data-testid="enter-manually">
            Enter holdings manually
          </Link>
          .
        </p>
      </div>
    </>
  );
}
