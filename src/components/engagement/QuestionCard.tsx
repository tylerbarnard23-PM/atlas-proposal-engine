"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Copy, ExternalLink, RotateCcw, Send } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import type { ShareView } from "@/server/connector/connector";
import type { QuestionField } from "@/copilot/tools";
import { clarification, questionRows, type QuestionAbout, type QuestionFactKind } from "@/copilot/questionFacts";
import { briefField, questionFields } from "@/copilot/questionFields";
import { answerValue, questionStatus } from "@/engines/clientDiscovery";
import { shareChecks, shortName } from "@/engines/shareChecks";
import { scopeAccountIds } from "@/engines/allocationDesk";
import { Button } from "@/components/ui/Button";
import { cn } from "@/utils/cn";
import { DiscoveryEditingProvider, DiscoveryField } from "@/components/profile/DiscoveryQuestionnaire";
import { ShareChecks } from "@/components/connector/ShareStatus";
import { SharePreview } from "@/components/connector/SharePreview";
import { CLAUDE_NEW_CHAT_URL, CONTINUE_PROMPT, copyText } from "@/components/connector/useConnector";
import { useShareAction } from "@/components/connector/useShareAction";
import { questionHref } from "@/components/copilot/proposalStep";
import { CostBasisRow, TaxTreatmentRow } from "./FactRows";
import { RECEIPT_EVENT, RECEIPTS_KEPT, matchReceipt, parseReceipt, receiptName, type ShareReceipt } from "@/components/connector/shareReceipts";
import { allRecorded, answerEvidence, answerSummary, questionCardState, retainChoices, type QuestionCardState, type RecordedAnswer } from "./questionCardState";
import { carriesAll, payloadAnswers, payloadParts, type PayloadAnswer } from "./payloadAnswers";

// Task 6 (prototype revision 3, QuestionCard and AnsweredCard): Claude's question on the proposal screen. The advisor
// answers or confirms it in the fields the rest of Stratovell uses, sees what is required before Claude can use it,
// reviews what Claude will receive, ticks and shares, all here, through the same sending path as the share control
// (useShareAction). The card then says whether the answer was saved, retrieved or changed since, with one next action.
// A question naming an account or holding Stratovell can't match exactly offers nothing to edit or share (#126).
// The review of 47512c3: the answer is ready only when the copy Claude would receive carries it (the share withholds an
// answer not reviewed), and "Answer shared" is shown only from the receipt of the confirmed revision (shareReceipts):
// what the server acknowledged, read from that copy. Without one, the card says it can't tell.

export interface QuestionCardShare {
  /** The share the question came through, as the server last listed it. */
  view: ShareView;
  /** The revision Claude asked about: an update after it carries the answer. */
  askedRevision: number;
  grantHours: number;
  refresh: () => void;
  onEnded: (id: string) => void;
  /** The latest status request failed. */
  unchecked?: boolean;
}

export interface QuestionCardProps {
  question: { text: string; decides: string; fields?: QuestionField[]; about?: QuestionAbout };
  scopeAccountIds: string[] | null;
  /** Through Use in Claude: the answer is shared back through that share. Null for a run on this page. */
  share: QuestionCardShare | null;
  /** A run on this page: prepare the proposal again once answered. */
  onPrepareAgain?: () => void;
}

/** The revisions whose receipts the card reads: the one Claude asked about, and the latest few up to the confirmed one. */
const receiptRevisions = (asked: number, n: number) => [...new Set([asked, ...Array.from({ length: Math.max(0, n - Math.max(asked, n - RECEIPTS_KEPT)) }, (_, i) => n - i)])];

/** This browser's stored receipts for those revisions, as written, in one stable string (empty during server rendering). */
function useReceiptsText(shareId: string, revisions: number[]): string {
  const subscribe = React.useCallback((cb: () => void) => {
    window.addEventListener("storage", cb);
    window.addEventListener(RECEIPT_EVENT, cb);
    return () => {
      window.removeEventListener("storage", cb);
      window.removeEventListener(RECEIPT_EVENT, cb);
    };
  }, []);
  const read = () => {
    try {
      return JSON.stringify(revisions.map((r) => window.localStorage.getItem(receiptName(shareId, r))));
    } catch {
      return "[]";
    }
  };
  return React.useSyncExternalStore(subscribe, read, () => "[]");
}

const shown = (answers: PayloadAnswer[], missing: string): RecordedAnswer[] => answers.map((x) => ({ field: x.field, label: x.label, value: x.value ?? missing }));

function useQuestion(p: QuestionCardProps) {
  const client = useAtlasStore((s) => s.client);
  const accounts = useAtlasStore((s) => s.accounts);
  const holdings = useAtlasStore((s) => s.holdings);
  const fields = React.useMemo(() => questionFields(p.question), [p.question]);
  const kinds = fields.filter((f): f is QuestionFactKind => !briefField(f));
  const asksAbout = kinds.length > 0 || fields.includes("securitiesToRetain");
  const rows = React.useMemo(() => questionRows(p.question.text, p.question.about, { accounts, holdings }, p.scopeAccountIds, kinds), [p.question, accounts, holdings, p.scopeAccountIds, kinds.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const unclear = asksAbout && rows.unresolved.length > 0;
  const summary = answerSummary({ client }, fields, rows);
  return { client, fields, rows, unclear, summary };
}

export function QuestionCard(p: QuestionCardProps) {
  const q = useQuestion(p);
  if (q.unclear) return <UnclearCard p={p} text={clarification(q.rows.unresolved)} />;
  return p.share ? <SharedQuestion p={p} share={p.share} q={q} /> : <LocalQuestion p={p} q={q} />;
}

type Q = ReturnType<typeof useQuestion>;

const TONE: Record<"open" | "warn" | "ok" | "err" | "quiet", string> = {
  open: "bg-navy-50 text-navy-800 ring-navy-200",
  warn: "bg-gold-50 text-ink-900 ring-gold-200",
  ok: "bg-positive-50 text-positive-600 ring-positive-500/30",
  err: "bg-negative-50 text-negative-600 ring-negative-500/30",
  quiet: "bg-slatey-50 text-ink-700 ring-ink-100",
};

function Pill({ tone, children }: { tone: keyof typeof TONE; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[12.5px] font-medium ring-1 ring-inset", TONE[tone])}>{children}</span>;
}

/** The frame every state shares: what Claude asked and what it decides, then the state's body. */
function Frame({ state, pill, meta, text, decides, accent, children }: { state: QuestionCardState | "unclear" | "local"; pill: React.ReactNode; meta?: React.ReactNode; text: string; decides?: string; accent: "navy" | "gold" | "plain"; children: React.ReactNode }) {
  const answered = state === "saved" || state === "retrieved";
  return (
    <section
      id="question-answers"
      tabIndex={-1}
      aria-labelledby="question-card-h"
      className={cn("scroll-mt-4 rounded-lg bg-white outline-none ring-1 ring-inset focus-visible:ring-2 focus-visible:ring-gold-300", accent === "navy" ? "ring-navy-200" : accent === "gold" ? "ring-gold-300" : "ring-ink-100")}
      data-testid="question-card"
      data-state={state}
    >
      <div className="px-4 pt-4 sm:px-6 sm:pt-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {pill}
          {meta && <span className="text-[13px] text-ink-600">{meta}</span>}
        </div>
        <h3 id="question-card-h" className={cn("mt-3 text-ink-900", answered ? "text-[16px] font-semibold leading-snug" : "font-serif text-[21px] leading-snug sm:text-[23px]")} data-testid="question-text">
          {text}
        </h3>
        {decides && !answered && <p className="mt-1.5 text-[14px] text-ink-700">It decides {decides.charAt(0).toLowerCase() + decides.slice(1).replace(/\.?$/, ".")}</p>}
      </div>
      <div className="mt-4 border-t border-ink-100 px-4 py-4 sm:px-6 sm:py-5 space-y-4">{children}</div>
    </section>
  );
}

function UnclearCard({ p, text }: { p: QuestionCardProps; text: string }) {
  return (
    <Frame state="unclear" pill={<Pill tone="warn">Clarify the question first</Pill>} text={p.question.text} accent="gold">
      <p className="text-[14px] text-ink-800" data-testid="question-unclear">
        {text}
      </p>
      <p className="text-[13.5px] text-ink-700">{p.share ? "Return to the same Claude conversation and ask it which account or holding it means." : "Prepare the proposal again so the question names the accounts and holdings it means."}</p>
    </Frame>
  );
}

/** The fields the question needs: what is on record now, Confirm for an answer not yet reviewed, and the editor. */
function Fields({ p, q }: { p: QuestionCardProps; q: Q }) {
  const review = useAtlasStore((s) => s.reviewDiscoveryAnswers);
  const accounts = useAtlasStore((s) => s.accounts);
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? "";
  if (q.fields.length === 0)
    return (
      <p className="text-[14px] text-ink-700" data-testid="question-elsewhere">
        Record the answer in{" "}
        <Link href={questionHref(p.question.text)} className="font-medium text-navy-700 underline underline-offset-2">
          Client objectives
        </Link>
        , then come back here to share it.
      </p>
    );
  return (
    <DiscoveryEditingProvider value={{ prefix: "qc", reviewed: true }}>
      <div className="space-y-5" data-testid="question-fields">
        {q.fields.map((f) => {
          const now = q.summary.filter((s) => s.field === f);
          if (briefField(f)) {
            const status = questionStatus(q.client, f);
            const toConfirm = status === "recorded" || status === "review_stale";
            // The questionnaire field below shows its own value and review badge; the summary line is there only to
            // offer Confirm, or for the retain picker, which has no badge of its own.
            const summarize = toConfirm || f === "securitiesToRetain";
            return (
              <div key={f} className="space-y-2" data-field={f}>
                {summarize && now[0] && now[0].value !== "Not recorded" && (
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px]" data-testid="answer-on-record">
                    <span>
                      <span className="text-ink-600">On record now: </span>
                      <strong className="font-medium text-ink-900">{now[0].value}</strong>
                    </span>
                    {toConfirm ? (
                      <Button size="sm" variant="secondary" iconLeft={<Check className="h-3.5 w-3.5" />} onClick={() => review([f])} data-testid="answer-confirm">
                        Confirm
                      </Button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[12.5px] text-positive-600">
                        <Check className="h-3.5 w-3.5" aria-hidden /> Reviewed
                      </span>
                    )}
                  </p>
                )}
                {f === "securitiesToRetain" ? <RetainPicker /> : <DiscoveryField q={f} client={q.client} />}
              </div>
            );
          }
          return (
            <div key={f} className="space-y-1.5" data-field={f}>
              <h4 className="text-sm font-semibold text-ink-900">{f === "account_tax_treatment" ? "Account tax treatment" : "Cost basis"}</h4>
              <ul className="divide-y divide-ink-100 rounded-md ring-1 ring-inset ring-ink-100">
                {f === "account_tax_treatment"
                  ? q.rows.accounts.map((a) => <TaxTreatmentRow key={a.id} account={a} />)
                  : q.rows.holdings.map((h) => <CostBasisRow key={h.id} holding={h} accountName={accountName(h.accountId)} />)}
              </ul>
              <p className="text-2xs text-ink-500">{f === "account_tax_treatment" ? "Stratovell records the tax treatment you confirm; it never infers it from the account's type." : "In each holding's own currency."}</p>
            </div>
          );
        })}
        <p className="text-[12.5px] text-ink-500">
          Saved to {q.fields.some(briefField) ? "Client objectives" : ""}
          {q.fields.some(briefField) && q.fields.some((f) => !briefField(f)) ? " and " : ""}
          {q.fields.some((f) => !briefField(f)) ? "the accounts and holdings themselves" : ""} as you answer.
        </p>
      </div>
    </DiscoveryEditingProvider>
  );
}

/** Investments to retain: none, or the proposal's investments by name (the record Client objectives uses). */
function RetainPicker() {
  const client = useAtlasStore((s) => s.client);
  const holdings = useAtlasStore((s) => s.holdings);
  const accounts = useAtlasStore((s) => s.accounts);
  const draft = useAtlasStore((s) => s.workingDraft);
  const answer = useAtlasStore((s) => s.answerReviewed);
  const ids = new Set(scopeAccountIds(accounts, draft));
  const v = answerValue(client, "securitiesToRetain")?.securities ?? null;
  // Final usability task 1: on for an entry naming the investment or its ticker (a concentration's Keep records the ticker).
  const choices = retainChoices(
    holdings.filter((h) => ids.has(h.accountId) && h.assetClass !== "cash" && h.assetClass !== "liability"),
    v
  );
  const chip = (on: boolean) => cn("rounded-full px-3 py-1.5 text-[13.5px] ring-1 ring-inset transition-colors", on ? "bg-navy-900 text-white ring-navy-900" : "bg-white text-ink-800 ring-ink-200 hover:ring-navy-400");
  return (
    <fieldset className="space-y-2" data-testid="retain-picker">
      <legend className="text-sm font-semibold text-ink-900">Investments to retain</legend>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={v?.length === 0} className={chip(v?.length === 0)} onClick={() => answer("securitiesToRetain", { securities: [] })} data-testid="retain-none">
          None: any position may be sold
        </button>
        {choices.map(({ name, on, toggled }) => (
          <button key={name} type="button" aria-pressed={on} className={chip(on)} onClick={() => answer("securitiesToRetain", { securities: toggled })}>
            {shortName(name)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** A run on this page: answer, then prepare again. Nothing is shared. */
function LocalQuestion({ p, q }: { p: QuestionCardProps; q: Q }) {
  const state = useAtlasStore();
  const required = React.useMemo(() => shareChecks(state).filter((c) => c.level === "required"), [state]);
  const ready = allRecorded(q.summary) && required.length === 0;
  return (
    <Frame state="local" pill={<Pill tone="open">Additional information required</Pill>} text={p.question.text} decides={p.question.decides} accent="navy">
      <Fields p={p} q={q} />
      {required.length > 0 && <ShareChecks checks={required} />}
      {p.onPrepareAgain && (
        <Button size="lg" onClick={p.onPrepareAgain} disabled={!ready} data-testid="question-prepare-again">
          Prepare the proposal again
        </Button>
      )}
    </Frame>
  );
}

function SharedQuestion({ p, share, q }: { p: QuestionCardProps; share: QuestionCardShare; q: Q }) {
  const v = share.view;
  const holdings = useAtlasStore((s) => s.holdings);
  const a = useShareAction(v, { refresh: share.refresh, onEnded: share.onEnded, unchecked: share.unchecked });
  // The confirmed revision and the receipts this browser holds for it and the revisions since the question. The
  // confirmed revision's must match the hash the server lists for it (or, while the listing hasn't reached a revision
  // this tab just saw acknowledged, the acknowledgement itself); earlier ones are what the server acknowledged here.
  const n = a.status.revision ?? 0;
  const revisions = React.useMemo(() => receiptRevisions(share.askedRevision, n), [share.askedRevision, n]);
  const text = useReceiptsText(v.id, revisions);
  const salt = v.engagement.shareSalt ?? a.build.body.share_salt;
  const receipts = React.useMemo(() => {
    const raw = JSON.parse(text) as (string | null)[];
    return revisions
      .map((r, i) => {
        const parsed = parseReceipt(raw[i] ?? null, v.id, r);
        return r === n ? matchReceipt(parsed, v.revision === n ? (v.contentHash ?? null) : undefined) : parsed;
      })
      .filter((r): r is ShareReceipt => !!r)
      .map((r) => ({ revision: r.revision, answers: r.answers, got: payloadAnswers(r.parts, r.salt, q.fields, q.rows, { holdings }) }));
  }, [text, revisions, v.id, n, v.revision, v.contentHash, q.fields, q.rows, holdings]);
  const now = React.useMemo(() => payloadAnswers(payloadParts(a.build.inputs), salt, q.fields, q.rows, { holdings }), [a.build.inputs, salt, q.fields, q.rows, holdings]);
  const got = receipts.find((r) => r.revision === n)?.got ?? null;
  const evidence = answerEvidence({ fields: q.fields, askedRevision: share.askedRevision, revision: n, receipts, now, retrieved: v.retrieved?.revision === n });
  const state = questionCardState(a.status, share.askedRevision, evidence);
  const [copied, setCopied] = React.useState(false);
  const sentAs = a.sending ? a.sending.baseRevision + 1 : (v.revision ?? 1) + 1;

  if (state === "saved" || state === "retrieved")
    return (
      <Frame state={state} pill={<Pill tone="ok">Answer shared</Pill>} meta={a.status.headline} text={p.question.text} accent="plain">
        <AnswerList title="Your answer" answers={shown(got ?? [], "Not included")} testId="answer-received" />
        <div className="space-y-2">
          <Button size="lg" iconLeft={copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} onClick={() => copyText(CONTINUE_PROMPT).then(setCopied)} data-testid="question-continue">
            {copied ? "Copied: paste it in Claude" : "Continue in Claude"}
          </Button>
          <p className="rounded-md bg-slatey-50 px-3 py-2 text-[13px] text-ink-700">
            Ask in the same Claude conversation: <em className="not-italic">&ldquo;{CONTINUE_PROMPT}&rdquo;</em>{" "}
            <a href={CLAUDE_NEW_CHAT_URL} target="_blank" rel="noopener" className="inline-flex items-center gap-1 whitespace-nowrap text-navy-700 underline underline-offset-2">
              Open Claude <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          </p>
        </div>
      </Frame>
    );

  if (state === "unchecked" || state === "ended")
    return (
      <Frame state={state} pill={<Pill tone={state === "ended" ? "quiet" : "warn"}>{a.status.headline}</Pill>} text={p.question.text} accent="plain">
        <p className="text-[14px] text-ink-700" data-testid="question-notice">
          {a.status.notice} {state === "ended" ? "Reconnect Claude from the Claude connection panel to share it." : ""}
        </p>
        {state === "unchecked" && (
          <Button variant="secondary" onClick={share.refresh} iconLeft={<RotateCcw className="h-4 w-4" />} data-testid="question-check-again">
            Check again
          </Button>
        )}
      </Frame>
    );

  const changed = state === "changed";
  const required = a.checks.filter((c) => c.level === "required");
  // Ready only when the copy Claude would receive carries the answer: an answer recorded but not reviewed is withheld.
  const ready = q.fields.length === 0 || carriesAll(now);
  const differs = got ? now.map((x, i) => i).filter((i) => got[i]?.value !== now[i].value || got[i]?.label !== now[i].label) : [];
  const pill = changed ? (
    <Pill tone="warn">Changed since sharing</Pill>
  ) : state === "failed" ? (
    <Pill tone="err">Not shared yet</Pill>
  ) : state === "unconfirmed" ? (
    <Pill tone="warn">Can&apos;t confirm it was shared</Pill>
  ) : (
    <Pill tone="open">Additional information required</Pill>
  );
  const after = changed || state === "unconfirmed" || state === "not_included";
  return (
    <Frame
      state={state}
      pill={pill}
      meta={after ? `Claude has update ${n}` : `Claude asked about update ${share.askedRevision}`}
      text={p.question.text}
      decides={changed ? undefined : p.question.decides}
      accent={changed || state === "unconfirmed" ? "gold" : "navy"}
    >
      {changed && got && (
        <div className="space-y-1 text-[14px]">
          <AnswerList title="Claude received" answers={shown(differs.map((i) => got[i]), "Not included")} testId="answer-received" />
          <AnswerList title="Changed since, not shared" answers={shown(differs.map((i) => now[i]), "Not included yet")} testId="answer-unshared" />
        </div>
      )}
      {state === "unconfirmed" && (
        <p className="text-[14px] text-ink-800" data-testid="answer-unconfirmed">
          {evidence.kind === "unproven"
            ? `Update ${n} carries an answer, but it wasn't shared from this question and this browser has no record of what Claude had when it asked, so Stratovell can't show that it answers the question.`
            : `Update ${n} was saved after Claude asked, but this browser has no record of what it contained, so Stratovell can't show whether it included your answer.`}{" "}
          Share the answer to be sure Claude has it.
        </p>
      )}
      {state === "not_included" && (
        <p className="text-[14px] text-ink-800" data-testid="answer-not-included">
          {evidence.kind === "same"
            ? `Update ${n} didn't answer this question: it has the same answer Claude had when it asked. Confirm or change it below and share it.`
            : `Update ${n} didn't include this answer. Answer it below and share it with Claude.`}
        </p>
      )}

      <Fields p={p} q={q} />
      {required.length > 0 && (
        <div className="space-y-1.5" data-testid="question-required">
          <p className="text-[13px] font-medium text-ink-800">Before Claude can use this answer</p>
          <ShareChecks checks={required} />
        </div>
      )}

      <details className="text-[13px]" data-testid="question-preview">
        <summary className="cursor-pointer font-medium text-navy-700">What Claude will receive</summary>
        <div className="mt-3">
          <SharePreview build={a.build} recipient="Claude" grantHours={share.grantHours} heading={false} />
        </div>
      </details>

      {a.message && (
        <p role="alert" className="rounded-md bg-gold-50 px-3 py-2 text-[13px] text-ink-800 ring-1 ring-inset ring-gold-200" data-testid="question-message">
          {a.message}
        </p>
      )}

      {state === "sending" ? (
        <Button size="lg" loading disabled data-testid="question-sending">
          Sending your answer as update {sentAs}
        </Button>
      ) : state === "failed" ? (
        <div className="space-y-2">
          <p className="text-[13.5px] text-negative-600" data-testid="question-failed">
            {a.status.notice} Your answer is saved here.
          </p>
          <Button size="lg" onClick={() => void a.retry()} iconLeft={<RotateCcw className="h-4 w-4" />} data-testid="question-retry">
            Retry
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <label className="flex items-start gap-2 text-[14px] text-ink-800">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-navy-800" checked={a.confirmed} disabled={a.blocked || !ready} onChange={(e) => a.tick(e.target.checked)} data-testid="question-consent" />
            <span>I&apos;ve checked the answer and what Claude will receive</span>
          </label>
          <Button size="lg" onClick={() => void a.share(share.askedRevision)} disabled={a.blocked || !ready || !a.confirmed || a.build.preview.emptyScope} iconLeft={<Send className="h-4 w-4" />} data-testid="question-share">
            {changed ? "Share the change with Claude" : "Share answer with Claude"}
          </Button>
          {a.reconfirm && (
            <p className="text-[13px] text-ink-700" data-testid="question-consent-stale">
              The answer or what Claude would receive changed after you checked it. Review it and confirm again.
            </p>
          )}
          {!ready &&
            (allRecorded(q.summary) ? (
              <p className="text-[13px] text-ink-600" data-testid="question-confirm-first">
                Confirm the answer so Claude receives it.
              </p>
            ) : (
              <p className="text-[13px] text-ink-600">Answer the question first{q.fields.some((f) => !briefField(f)) ? ", or choose Unknown where it isn't known" : ""}.</p>
            ))}
        </div>
      )}
    </Frame>
  );
}

function AnswerList({ title, answers, testId }: { title: string; answers: RecordedAnswer[]; testId: string }) {
  if (!answers.length) return null;
  return (
    <div className="text-[14px]" data-testid={testId}>
      <span className="text-ink-600">{title}: </span>
      {answers.length === 1 && answers[0].field !== "account_tax_treatment" && answers[0].field !== "cost_basis" ? (
        <span className="text-ink-900">{answers[0].value}</span>
      ) : (
        <ul className="mt-1 space-y-0.5">
          {answers.map((x, i) => (
            <li key={`${x.label}-${i}`} className="text-ink-900">
              <span className="text-ink-600">{x.label}: </span>
              {x.value}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

