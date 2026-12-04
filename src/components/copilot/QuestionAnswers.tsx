"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Pencil } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import type { Account, AccountTaxTreatmentAnswer, Holding } from "@/domain/types";
import { COST_BASIS_DECIMALS, COST_BASIS_INPUT_HELP, TAX_TREATMENTS, TAX_TREATMENT_LABEL, costBasisCents, costBasisStatus, parseCostBasisInput, taxTreatmentStatus } from "@/engines/taxFacts";
import { answeredRows, clarification, questionRows, type QuestionAbout } from "@/copilot/questionFacts";
import { questionHref } from "./proposalStep";
import { ShareUpdate } from "@/components/connector/ShareUpdate";
import { CONTINUE_PROMPT } from "@/components/connector/useConnector";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { formatCurrency, formatTimestampDate } from "@/utils/formatting";

// Advisor UX phase 1 (finding 1 of the 4 December 2026 review): Claude's question, answered where it is shown. Beside
// each account or holding the question is about: the fact already on file, or a place to enter it or record that it
// is unknown. Each answer is saved to the account or holding itself, so Accounts & Assets, the next share and the
// proposal all read the same value. Nothing is inferred: an account's tax treatment is only what the advisor confirms.
// Codex's review of 54743d3: a reference that can't be resolved completely withholds every row and is named (finding
// 1); "Share answer with Claude" appears only once a displayed fact differs from the one Claude had (finding 4); a
// question that also asks about the client's objectives links to them (finding 4); an amount is read strictly (finding 5).

const UNKNOWN_NOTE = "Unknown (recorded by you)";

export interface QuestionAnswersProps {
  question: { text: string; about?: QuestionAbout };
  scopeAccountIds: string[] | null;
  /** The engagement changed since the result (an answer recorded here does that, but so does any other edit). */
  stale: boolean;
  /** The Use in Claude share the question came through, if any: the answer is shared back through it. */
  share: { id: string; grantHours: number } | null;
  shareOpen: boolean;
  onShareOpen: (open: boolean) => void;
  /** A run on this page: prepare the proposal again once answered. */
  onPrepareAgain?: () => void;
}

export function QuestionAnswers(p: QuestionAnswersProps) {
  const accounts = useAtlasStore((s) => s.accounts);
  const holdings = useAtlasStore((s) => s.holdings);
  const rows = React.useMemo(() => questionRows(p.question.text, p.question.about, { accounts, holdings }, p.scopeAccountIds), [p.question, accounts, holdings, p.scopeAccountIds]);
  if (rows.kinds.length === 0) return null;
  if (rows.unresolved.length > 0)
    return (
      <section className="rounded-md ring-1 ring-inset ring-warning-500/40 bg-white px-3 py-3 space-y-2" aria-labelledby="question-answers-h" id="question-answers" tabIndex={-1} data-testid="question-answers" data-state="unclear">
        <h4 id="question-answers-h" className="text-[14px] font-semibold text-ink-900">
          Clarify the question first
        </h4>
        <p className="text-[13px] text-ink-800" data-testid="question-answers-unclear">
          {clarification(rows.unresolved)}
        </p>
        <p className="text-[13px] text-ink-700">{p.share ? "Return to the same Claude conversation and ask it which account or holding it means." : "Prepare the proposal again so the question names the accounts and holdings it means."}</p>
      </section>
    );
  if (rows.accounts.length === 0 && rows.holdings.length === 0) return null;

  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? "";
  const facts = [
    ...rows.accounts.map((a) => ({ id: a.id, subject: a.name, fact: "Tax treatment", ...taxText(a) })),
    ...rows.holdings.map((h) => ({ id: h.id, subject: h.assetName, fact: "Cost basis", ...basisText(h) })),
  ];
  const missing = facts.filter((f) => f.value == null).length;
  // What the advisor answered: a displayed fact that differs from the one Claude had when it asked.
  const answeredIds = new Set(answeredRows(rows, p.question.about?.factsWhenAsked).map((a) => a.id));
  const answered = facts.filter((f): f is typeof f & { value: string } => f.value != null && answeredIds.has(f.id));

  return (
    <section className="rounded-md ring-1 ring-inset ring-warning-500/40 bg-white px-3 py-3 space-y-3" aria-labelledby="question-answers-h" id="question-answers" tabIndex={-1} data-testid="question-answers" data-missing={missing}>
      <div>
        <h4 id="question-answers-h" className="text-[14px] font-semibold text-ink-900">
          Answer here
        </h4>
        <p className="text-[13px] text-ink-700">
          {rows.named ? "The accounts and holdings Claude's question names" : "The question names no account or holding, so these are everything in this proposal's scope it could be about"}. What is already on file is shown; enter what is missing, or choose Unknown. Each answer is saved to the account or holding itself, the same value Accounts &amp; Assets and the proposal use.
        </p>
      </div>

      {rows.accounts.length > 0 && (
        <div className="space-y-1.5" data-testid="question-answers-accounts">
          <h5 className="text-2xs font-medium tracking-widest uppercase text-ink-500">Account tax treatment</h5>
          <ul className="divide-y divide-ink-100 rounded-md ring-1 ring-inset ring-ink-100">
            {rows.accounts.map((a) => (
              <TaxTreatmentRow key={a.id} account={a} />
            ))}
          </ul>
          <p className="text-2xs text-ink-500">Stratovell records the tax treatment you confirm. It never infers it from the account&apos;s type, and only the value you choose is shared, never the registration.</p>
        </div>
      )}

      {rows.holdings.length > 0 && (
        <div className="space-y-1.5" data-testid="question-answers-holdings">
          <h5 className="text-2xs font-medium tracking-widest uppercase text-ink-500">Cost basis</h5>
          <ul className="divide-y divide-ink-100 rounded-md ring-1 ring-inset ring-ink-100">
            {rows.holdings.map((h) => (
              <CostBasisRow key={h.id} holding={h} accountName={accountName(h.accountId)} />
            ))}
          </ul>
          <p className="text-2xs text-ink-500">
            In each holding&apos;s own currency. Other holdings&apos; cost basis is on <Link href="/accounts-assets" className="text-navy-700 underline underline-offset-2">Accounts &amp; Assets</Link>.
          </p>
        </div>
      )}

      {rows.asksBrief && (
        <p className="text-[13px] text-ink-700" data-testid="question-answers-brief">
          Claude&apos;s question also asks about the client&apos;s objectives (such as when they retire or need withdrawals). Record that in{" "}
          <Link href={questionHref(p.question.text)} className="text-navy-700 underline underline-offset-2">
            Client objectives
          </Link>
          .
        </p>
      )}

      <p className="text-[13px] text-ink-800" data-testid="question-answers-status">
        {missing === 0 ? "Every fact the question asks about is on file." : `${missing} still to answer. Enter what you know, or choose Unknown.`}
      </p>

      {p.share ? (
        answered.length > 0 ? (
          p.shareOpen ? (
            <ShareUpdate shareId={p.share.id} grantHours={p.share.grantHours} onCancel={() => p.onShareOpen(false)} answer={{ summary: answered }} />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => p.onShareOpen(true)} data-testid="question-share-answer">
                Share answer with Claude
              </Button>
              <span className="text-2xs text-ink-500">You&apos;ll see exactly what will be shared before anything is sent.</span>
            </div>
          )
        ) : (
          <p className="text-[13px] text-ink-700" data-testid="question-answers-already-shared">
            {missing === 0 ? "These facts were already in what you shared. " : ""}Once you&apos;ve answered, share the answer from here; then return to the same Claude conversation and ask: &ldquo;{CONTINUE_PROMPT}&rdquo;
          </p>
        )
      ) : p.onPrepareAgain ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={answered.length > 0 ? "primary" : "secondary"} onClick={p.onPrepareAgain} disabled={answered.length === 0} data-testid="question-prepare-again">
            Prepare the proposal again
          </Button>
          <span className="text-2xs text-ink-500">The analysis reads the answers you recorded here.</span>
        </div>
      ) : null}
    </section>
  );
}

function taxText(a: Account): { value: string | null } {
  const t = taxTreatmentStatus(a);
  return { value: t.status === "recorded" ? TAX_TREATMENT_LABEL[t.value!] : t.status === "unknown" ? "Unknown" : null };
}

function basisText(h: Holding): { value: string | null } {
  const c = costBasisStatus(h);
  return { value: c.status === "recorded" ? formatCurrency(c.amount!, c.currency) : c.status === "unknown" ? "Unknown" : null };
}

function OnFile({ value, when, onChange, testId }: { value: string; when: string | null; onChange: () => void; testId: string }) {
  return (
    <span className="flex flex-wrap items-center gap-2" data-testid={testId} data-state="on-file">
      <Check className="h-3.5 w-3.5 text-positive-600" aria-hidden />
      <span className="text-ink-900">
        <span className="text-ink-500">On file: </span>
        <strong>{value}</strong>
        {when && <span className="text-ink-500"> · {when}</span>}
      </span>
      <button type="button" onClick={onChange} className="inline-flex items-center gap-1 text-[13px] text-navy-700 underline underline-offset-2">
        <Pencil className="h-3 w-3" aria-hidden />
        Change
      </button>
    </span>
  );
}

function TaxTreatmentRow({ account }: { account: Account }) {
  const record = useAtlasStore((s) => s.recordAccountTaxTreatment);
  const t = taxTreatmentStatus(account);
  const [editing, setEditing] = React.useState(false);
  const [choice, setChoice] = React.useState<AccountTaxTreatmentAnswer | "">("");
  const onFile = t.status !== "not_recorded" && !editing;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px]" data-testid="answer-account" data-account-id={account.id}>
      <span>
        <span className="font-medium text-ink-900">{account.name}</span>
        <span className="text-ink-500"> · {account.baseCurrency}</span>
      </span>
      {onFile ? (
        <OnFile
          value={t.status === "recorded" ? TAX_TREATMENT_LABEL[t.value!] : UNKNOWN_NOTE}
          when={t.reviewedAt ? `reviewed ${formatTimestampDate(t.reviewedAt)}` : null}
          onChange={() => {
            setChoice(t.status === "recorded" ? t.value! : "unknown");
            setEditing(true);
          }}
          testId="answer-account-on-file"
        />
      ) : (
        <span className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`tax-${account.id}`}>
            Tax treatment of {account.name}
          </label>
          <Select id={`tax-${account.id}`} className="h-8 w-44" value={choice} onChange={(e) => setChoice(e.target.value as AccountTaxTreatmentAnswer | "")} data-testid="answer-account-select">
            <option value="">Choose…</option>
            {TAX_TREATMENTS.map((v) => (
              <option key={v} value={v}>
                {TAX_TREATMENT_LABEL[v]}
              </option>
            ))}
            <option value="unknown">Unknown</option>
          </Select>
          <Button
            size="sm"
            disabled={!choice}
            onClick={() => {
              if (!choice) return;
              record(account.id, choice);
              setEditing(false);
            }}
            data-testid="answer-account-save"
          >
            Save
          </Button>
          {editing && (
            <button type="button" className="text-[13px] text-navy-700 underline underline-offset-2" onClick={() => setEditing(false)}>
              Cancel
            </button>
          )}
        </span>
      )}
    </li>
  );
}

function CostBasisRow({ holding, accountName }: { holding: Holding; accountName: string }) {
  const record = useAtlasStore((s) => s.recordHoldingCostBasis);
  const c = costBasisStatus(holding);
  const [editing, setEditing] = React.useState(false);
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const onFile = c.status !== "not_recorded" && !editing;
  // Codex's review of 54743d3 (finding 5): the entry is read strictly; an invalid one is refused, never turned into an amount.
  function save(entry: string | "unknown") {
    const basis = entry === "unknown" ? "unknown" : parseCostBasisInput(entry);
    if (basis === null) return setError(`${COST_BASIS_INPUT_HELP} If it isn't known, choose Unknown.`);
    if (!record(holding.id, basis)) return setError("This holding is no longer in the engagement.");
    setError(null);
    setEditing(false);
    setText("");
  }
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px]" data-testid="answer-holding" data-holding-id={holding.id}>
      <span>
        <span className="font-medium text-ink-900">{holding.assetName}</span>
        <span className="text-ink-500">
          {" "}
          · {accountName} · value {formatCurrency(holding.nativeMarketValue, holding.currency)}
        </span>
      </span>
      {onFile ? (
        <OnFile
          value={c.status === "recorded" ? formatCurrency(c.amount!, c.currency) : UNKNOWN_NOTE}
          when={c.recordedAt ? `recorded ${formatTimestampDate(c.recordedAt)}` : null}
          onChange={() => {
            // Prefilled at the recorded precision (whole cents), so saving it unchanged is valid and changes no fact.
            setText(c.amount != null ? (costBasisCents(c.amount) / 100).toFixed(COST_BASIS_DECIMALS).replace(/\.00$/, "") : "");
            setEditing(true);
          }}
          testId="answer-holding-on-file"
        />
      ) : (
        <span className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`basis-${holding.id}`}>
            Cost basis of {holding.assetName} in {holding.currency}
          </label>
          <span className="text-ink-500">{holding.currency}</span>
          <Input
            id={`basis-${holding.id}`}
            inputMode="decimal"
            className="h-8 w-36"
            placeholder="Cost basis"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            aria-invalid={error ? true : undefined}
            onKeyDown={(e) => {
              if (e.key === "Enter" && text.trim()) save(text);
            }}
            data-testid="answer-holding-input"
          />
          <Button size="sm" disabled={!text.trim()} onClick={() => save(text)} data-testid="answer-holding-save">
            Save
          </Button>
          <Button size="sm" variant="secondary" onClick={() => save("unknown")} data-testid="answer-holding-unknown">
            Unknown
          </Button>
          {editing && (
            <button type="button" className="text-[13px] text-navy-700 underline underline-offset-2" onClick={() => setEditing(false)}>
              Cancel
            </button>
          )}
          {error && (
            <span role="alert" className="w-full text-right text-[12px] text-negative-600">
              {error}
            </span>
          )}
        </span>
      )}
    </li>
  );
}
