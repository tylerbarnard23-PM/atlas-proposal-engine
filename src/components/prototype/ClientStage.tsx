"use client";

import * as React from "react";
import Link from "next/link";
import type { DiscoveryObjective, DiscoveryLevel } from "@/domain/types";
import { answerValue } from "@/engines/clientDiscovery";
import { useProto } from "@/prototype/store";
import { discoveryProgress } from "@/prototype/derive";
import Shell, { StageHead } from "./Shell";
import { Pill, Seg, StatusLine } from "./ui";

const OBJECTIVES: { value: DiscoveryObjective; label: string }[] = [
  { value: "grow_wealth", label: "Grow wealth" },
  { value: "preserve_wealth", label: "Preserve wealth" },
  { value: "generate_income", label: "Generate income" },
  { value: "fund_spending", label: "Fund spending" },
];
const LEVELS: { value: DiscoveryLevel; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "moderate", label: "Moderate" },
  { value: "high", label: "High" },
];

function Row({ label, need, help, children, done }: { label: string; need: "Required" | "Optional"; help?: string; children: React.ReactNode; done: boolean }) {
  return (
    <div className="grid gap-3 py-4 sm:grid-cols-[220px_1fr] sm:gap-6">
      <div>
        <div className="flex items-center gap-2 font-semibold text-[14.5px]">
          {label}
          {!done && need === "Required" && <span className="text-[12px] font-semibold" style={{ color: "var(--amber)" }}>Required</span>}
          {!done && need === "Optional" && <span className="text-[12px] faint font-normal">Optional</span>}
        </div>
        {help && <div className="mt-0.5 text-[13px] muted">{help}</div>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="panel" aria-label={title}>
      <h2 className="display px-6 pt-5 text-[21px]">{title}</h2>
      <div className="divide-y px-6 pb-2" style={{ borderColor: "var(--rule-2)" }}>
        {children}
      </div>
    </section>
  );
}

export function WithdrawalFields({ compact }: { compact?: boolean }) {
  const s = useProto();
  const liq = answerValue(s.ws.client, "liquidity");
  const [amount, setAmount] = React.useState(liq?.amount != null ? String(liq.amount) : "");
  const planned = liq?.need === "planned";
  const save = (patch: Partial<NonNullable<typeof liq>>) => s.answer("liquidity", { ...(liq ?? { need: "planned" }), need: "planned", ...patch });
  return (
    <div className="flex flex-col gap-3">
      {!compact && (
        <Seg
          label="Planned withdrawal"
          value={liq ? liq.need : null}
          options={[
            { value: "none", label: "None planned" },
            { value: "planned", label: "Planned" },
          ]}
          onChange={(v) => (v === "none" ? s.answer("liquidity", { need: "none" }) : save({}))}
        />
      )}
      {(planned || compact) && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="field">
            <span className="label">Amount</span>
            <input
              className="input w-[140px] num"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onBlur={() => {
                const n = Number(amount.replace(/[,$\s]/g, ""));
                if (amount.trim() && Number.isFinite(n) && n > 0) save({ amount: n });
              }}
              data-testid="withdrawal-amount"
            />
          </label>
          <label className="field">
            <span className="label">Currency</span>
            <select className={`select w-[120px] ${liq?.amount != null && !liq.currency ? "input-warn" : ""}`} value={liq?.currency ?? ""} onChange={(e) => e.target.value && s.setWithdrawalCurrency(e.target.value)} data-testid="withdrawal-currency">
              <option value="">Choose</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
              <option value="GBP">GBP</option>
              <option value="CAD">CAD</option>
            </select>
          </label>
          <div className="field">
            <span className="label">When</span>
            <Seg
              label="Withdrawal timing"
              value={liq?.timing ?? null}
              options={[
                { value: "within_1_year", label: "Within a year" },
                { value: "1_to_3_years", label: "1 to 3 years" },
                { value: "over_3_years", label: "Later" },
              ]}
              onChange={(v) => save({ timing: v })}
            />
          </div>
        </div>
      )}
      {planned && liq?.amount != null && !liq.currency && !compact && (
        <StatusLine tone="warn">Add the currency before sharing with Claude. You can save without it for now.</StatusLine>
      )}
    </div>
  );
}

export default function ClientStage() {
  const s = useProto();
  const c = s.ws.client;
  const p = discoveryProgress(s);
  const obj = answerValue(c, "objectives");
  const horizon = answerValue(c, "timeHorizon");
  const income = answerValue(c, "income");
  const will = answerValue(c, "lossWillingness");
  const able = answerValue(c, "lossAbility");
  const tax = answerValue(c, "taxSensitivity");
  const retain = answerValue(c, "securitiesToRetain");
  const restricted = answerValue(c, "restrictedInvestments");
  const [years, setYears] = React.useState(horizon ? String(horizon.years) : "");
  const names = [...new Set(s.ws.holdings.filter((h) => h.assetClass !== "cash").map((h) => h.assetName))];

  return (
    <Shell stage="client">
      <StageHead title="Goals and risk" sub="Capture what the proposal must serve. Answers save as you go." aside={<Pill tone={p.coreDone ? "ok" : "neutral"}>{`${p.answered} of ${p.total} answered`}</Pill>} />
      <div id="discovery" className="flex flex-col gap-5 scroll-mt-6">
        <Group title="Goals">
          <Row label="Main objective" need="Required" done={!!obj}>
            <Seg label="Main objective" value={obj?.primary ?? null} options={OBJECTIVES} onChange={(v) => s.answer("objectives", { primary: v, secondary: obj?.secondary ?? [] })} />
            <label className="mt-3 flex items-center gap-2 text-[14px]">
              <input
                type="checkbox"
                checked={!!obj?.secondary.includes("reduce_concentration")}
                disabled={!obj}
                onChange={(e) => obj && s.answer("objectives", { primary: obj.primary, secondary: e.target.checked ? ["reduce_concentration"] : [] })}
              />
              Also reduce concentration in single stocks
            </label>
          </Row>
          <Row label="Time horizon" need="Required" done={!!horizon}>
            <div className="flex items-center gap-2">
              <input
                className="input w-[90px] num"
                inputMode="numeric"
                value={years}
                onChange={(e) => setYears(e.target.value)}
                onBlur={() => {
                  const n = Number(years);
                  if (Number.isFinite(n) && n > 0) s.answer("timeHorizon", { years: Math.round(n) });
                }}
                aria-label="Time horizon in years"
                data-testid="horizon"
              />
              <span className="muted text-[14px]">years</span>
            </div>
          </Row>
        </Group>

        <Group title="Cash needs">
          <Row label="Planned withdrawal" need="Required" help="Money the clients will take out" done={!!answerValue(c, "liquidity") && !(answerValue(c, "liquidity")?.need === "planned" && !answerValue(c, "liquidity")?.currency)}>
            <WithdrawalFields />
          </Row>
          <Row label="Regular income" need="Optional" done={!!income}>
            <Seg
              label="Regular income"
              value={income?.need ?? null}
              options={[
                { value: "none", label: "Not needed" },
                { value: "needed", label: "Needed" },
              ]}
              onChange={(v) => s.answer("income", v === "none" ? { need: "none" } : { need: "needed" })}
            />
          </Row>
        </Group>

        <Group title="Risk">
          <Row label="Willing to accept losses" need="Required" done={!!will}>
            <Seg label="Willingness to accept losses" value={will?.level ?? null} options={LEVELS} onChange={(v) => s.answer("lossWillingness", { level: v })} />
          </Row>
          <Row label="Able to absorb losses" need="Required" done={!!able}>
            <Seg label="Ability to absorb losses" value={able?.level ?? null} options={LEVELS} onChange={(v) => s.answer("lossAbility", { level: v })} />
          </Row>
          <Row label="Risk questionnaire" need="Optional" help="On the roadmap" done={false}>
            <span className="text-[14px] faint">Transparent risk profiling will score a questionnaire or import an external profile here.</span>
          </Row>
        </Group>

        <Group title="Tax and constraints">
          <Row label="Tax sensitivity" need="Required" done={!!tax}>
            <Seg label="Tax sensitivity" value={tax?.level ?? null} options={LEVELS} onChange={(v) => s.answer("taxSensitivity", { level: v })} />
          </Row>
          <Row label="Positions to keep" need="Optional" help="Claude can't propose selling until this is answered" done={!!retain}>
            <RetainPicker names={names} value={retain?.securities ?? null} onChange={(v) => s.answer("securitiesToRetain", { securities: v })} />
          </Row>
          <Row label="Investments to avoid" need="Optional" done={!!restricted}>
            <Seg
              label="Investments to avoid"
              value={restricted ? (restricted.securities.length ? "some" : "none") : null}
              options={[
                { value: "none", label: "None" },
                { value: "some", label: "Some" },
              ]}
              onChange={(v) => s.answer("restrictedInvestments", { securities: v === "none" ? [] : ["Tobacco producers"] })}
            />
          </Row>
        </Group>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <span className="text-[14px] muted">{p.coreDone ? "The brief has what Claude needs." : "Required answers can be finished before sharing."}</span>
          <Link href="/prototype/okafor/proposal#checks" className="btn btn-primary no-underline" data-testid="to-proposal">
            Continue to proposal
          </Link>
        </div>
      </div>
    </Shell>
  );
}

export function RetainPicker({ names, value, onChange }: { names: string[]; value: string[] | null; onChange: (v: string[]) => void }) {
  const set = new Set(value ?? []);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`pill ${value && value.length === 0 ? "pill-info" : ""}`} style={{ height: 30, cursor: "pointer" }} aria-pressed={!!value && value.length === 0} onClick={() => onChange([])} data-testid="retain-none">
          None: any position may be sold
        </button>
        {names.slice(0, 6).map((n) => (
          <button
            key={n}
            type="button"
            className={`pill ${set.has(n) ? "pill-info" : ""}`}
            style={{ height: 30, cursor: "pointer", fontWeight: 500 }}
            aria-pressed={set.has(n)}
            onClick={() => onChange(set.has(n) ? [...set].filter((x) => x !== n) : [...set, n])}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}
