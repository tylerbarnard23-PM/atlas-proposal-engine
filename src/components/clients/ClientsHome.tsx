"use client";

import * as React from "react";
import Link from "next/link";
import { Building2, FileUp, MoreHorizontal, PenLine, Search, Upload } from "lucide-react";
import { createEngagement, renameEngagement, setArchived, type Registry } from "@/engines/engagements";
import { filterRows, inEngagement, newEngagementText, type EngagementRow, type RowFilter, type RowStage } from "@/engines/engagementSummary";
import { inSample, leaveSample, openSample, SAMPLE_HOME, SAMPLE_NAME, savedSampleName } from "@/engines/sampleSession";
import { READINESS_STAGES, STAGE_LABEL } from "@/engines/readinessTasks";
import { listShares, useConnectorStatus } from "@/components/connector/useConnector";
import type { ShareView } from "@/server/connector/connector";
import { activeShares, browserStorage, clientsFirmName, firmSourceEntry, firmSourceText, loadList, registryDeps, sharesForClient, storageUsedBytes, type ListLoad } from "./clientsData";
import { DeleteDialog, RenameDialog, RestoreDialog, downloadRowBackup } from "./ClientDialogs";
import { cn } from "@/utils/cn";
import { HOME as HOME_PATH } from "@/lib/legacyRoutes";
import { FIRM_PAGE, withReturn } from "@/lib/returnLink";
import { downloadSavedData, hasUnreadableWorkspace } from "@/store/workspaceLoad";

// The application home (docs/roadmap/MULTI_CLIENT_MANAGEMENT.md section 6): every engagement saved in this browser, one
// row each, with the same status its own top bar shows. Statement-first: Upload a statement creates the engagement and
// opens onboarding in it. This page never loads the workspace store; opening a client is a full page load bound to it.

const STAGE_OPTIONS: { id: RowStage | "any"; label: string }[] = [
  { id: "any", label: "Any stage" },
  ...READINESS_STAGES.map((s) => ({ id: s, label: STAGE_LABEL[s] })),
  { id: "done", label: "Delivered" },
];

type Dialog = { kind: "rename" | "delete"; row: EngagementRow } | { kind: "restore"; file: File } | null;
type SharesState = { shares: ShareView[] | null; failed: boolean; checking: boolean };

/**
 * The sample row's text (task 8b): the fictional Harrow household, kept apart from the advisor's clients. Review fix
 * round 1: a sample this browser saved is named by its own saved household (one saved before the Harrow rename keeps its
 * old names), so the row never promises a household the sample won't open on. "Fictional" once, in the chip; on a phone
 * the label takes the row's full width, with the button under it.
 */
export function SampleRowLabel({ savedName = null }: { savedName?: string | null }) {
  return (
    <span className="min-w-0 flex-1 max-sm:basis-full" data-testid="clients-sample-label">
      <span className="mr-2 inline-block rounded-full bg-gold-50 px-2 py-0.5 text-[12px] font-medium text-gold-700 ring-1 ring-inset ring-gold-200" data-testid="clients-sample-chip">
        Fictional
      </span>
      <span className="font-medium text-ink-800">{savedName ?? SAMPLE_NAME}</span>
      {savedName ? ": your saved sample, kept apart from your clients" : ": the sample, kept apart from your clients"}
    </span>
  );
}

export function ClientsHome() {
  const [load, setLoad] = React.useState<ListLoad | null>(null);
  const [now, setNow] = React.useState(() => new Date());
  const [filter, setFilter] = React.useState<RowFilter>({ query: "", show: "active", stage: "any", sharedOnly: false });
  const [dialog, setDialog] = React.useState<Dialog>(null);
  const [menu, setMenu] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<{ text: string; tone: "info" | "problem"; undo?: () => void } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [sampleTab, setSampleTab] = React.useState(false);
  const [sampleName, setSampleName] = React.useState<string | null>(null);
  const [used, setUsed] = React.useState(0);
  /** The launch review: a saved workspace this browser holds but the app can't open is named here, never hidden. */
  const [unreadable, setUnreadable] = React.useState<{ problem: string | null } | null>(null);
  const connector = useConnectorStatus();
  const [shares, setShares] = React.useState<SharesState>({ shares: null, failed: false, checking: true });
  const fileRef = React.useRef<HTMLInputElement>(null);

  const reload = React.useCallback(() => {
    const storage = browserStorage();
    const at = new Date();
    setNow(at);
    if (!storage) return setLoad({ ok: false, error: "This browser isn't letting Stratovell use its storage (a private window or blocked site data), so no clients can be saved or listed here." });
    setLoad(loadList(storage, at));
    setSampleTab(inSample(storage));
    setSampleName(savedSampleName(storage));
    setUsed(storageUsedBytes(storage));
    setUnreadable((u) => (hasUnreadableWorkspace(storage) ? u ?? { problem: null } : null));
  }, []);

  const refreshShares = React.useCallback(() => {
    if (!connector) return;
    if (!connector.available) return setShares({ shares: [], failed: false, checking: false });
    setShares((s) => ({ ...s, checking: true }));
    listShares()
      .catch(() => null)
      .then((list) => setShares((s) => (list ? { shares: list, failed: false, checking: false } : { shares: s.shares, failed: true, checking: false })));
  }, [connector]);

  React.useEffect(reload, [reload]);
  React.useEffect(refreshShares, [refreshShares]);
  React.useEffect(() => {
    const again = () => {
      reload();
      refreshShares();
    };
    const onStorage = (e: StorageEvent) => (e.key === null || e.key.startsWith("stratovell-") || e.key === "atlas-proposal-engine") && reload();
    window.addEventListener("focus", again);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("focus", again);
      window.removeEventListener("storage", onStorage);
    };
  }, [reload, refreshShares]);

  React.useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !(e.target as HTMLElement).closest?.("[data-row-menu]") && setMenu(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);

  const rows = load?.ok ? load.rows : [];
  const live = React.useMemo(() => activeShares(shares.shares ?? [], now), [shares.shares, now]);
  const sharedIds = React.useMemo(() => new Set(rows.filter((r) => sharesForClient(live, r.clientId, now).length > 0).map((r) => r.id)), [rows, live, now]);
  const shown = React.useMemo(() => filterRows(rows, filter, sharedIds), [rows, filter, sharedIds]);
  const activeCount = rows.filter((r) => !r.archived).length;
  const archivedCount = rows.length - activeCount;
  const firmName = React.useMemo(() => {
    const storage = browserStorage();
    if (!storage || !load?.ok) return null;
    // Fix round 1: the firm a new client would actually get (the same version-gated read as the copy).
    return clientsFirmName(storage, load.registry);
  }, [load]);
  /**
   * Final usability task 6: the firm details every new client copies, edited on the Firm page of the engagement they are
   * copied from (firmSourceEntry), with a way back here.
   */
  const firmHref = React.useMemo(() => {
    const storage = browserStorage();
    const entry = storage && load?.ok ? firmSourceEntry(storage, load.registry) : null;
    return entry ? inEngagement(withReturn(FIRM_PAGE, HOME_PATH, entry.id), entry.id) : null;
  }, [load]);

  /** A full page load bound to the engagement (leaving the sample first, so the binding isn't the sample's). */
  function go(href: string) {
    const storage = browserStorage();
    if (storage && inSample(storage)) {
      const r = leaveSample(storage);
      if (!r.ok) return setNotice({ text: r.error, tone: "problem" });
    }
    window.location.assign(href);
  }

  async function create(next: "/onboarding" | "/engagement/portfolio/accounts" | "firm") {
    const storage = browserStorage();
    if (!storage || !load?.ok || busy) return;
    setBusy(true);
    setNotice(null);
    const made = newEngagementText(firmSourceText(storage, load.registry), new Date());
    const r = await createEngagement(registryDeps(storage), { workspaceText: made.text, clientId: made.clientId });
    setBusy(false);
    if (!r.ok) return setNotice({ text: r.error, tone: "problem" });
    // Task 6: "Set up your firm first" opens the new engagement's Firm page, then continues to its statement upload.
    const id = r.entry.id;
    go(next === "firm" ? inEngagement(withReturn(FIRM_PAGE, "/onboarding", id), id) : inEngagement(next, id));
  }

  async function archive(row: EngagementRow, archived: boolean) {
    const storage = browserStorage();
    if (!storage) return;
    setMenu(null);
    const r = await setArchived(registryDeps(storage), row.id, archived);
    reload();
    if (!r.ok) return setNotice({ text: r.error, tone: "problem" });
    const shared = archived && sharedIds.has(row.id) ? " Claude can still read it until you stop sharing." : "";
    setNotice({ text: `${row.name} ${archived ? "archived" : "moved back to active clients"}.${shared}`, tone: "info", undo: () => void archive(row, !archived) });
  }

  async function rename(row: EngagementRow, label: string | null) {
    const storage = browserStorage();
    if (!storage) return;
    const r = await renameEngagement(registryDeps(storage), row.id, label);
    reload();
    setDialog(null);
    setNotice(r.ok ? { text: "Name saved. The client's own name, approved versions and PDFs are unchanged.", tone: "info" } : { text: r.error, tone: "problem" });
  }

  function trySample() {
    const storage = browserStorage();
    if (storage) {
      const r = openSample(storage);
      if (!r.ok) return setNotice({ text: r.error, tone: "problem" });
    }
    window.location.assign(SAMPLE_HOME);
  }

  const uploadButton = (
    <button type="button" onClick={() => void create("/onboarding")} disabled={busy || !load?.ok} className={PRIMARY} data-testid="clients-upload">
      <FileUp className="h-4 w-4" aria-hidden />
      Upload a statement
    </button>
  );

  return (
    <div className="min-h-screen bg-canvas text-ink-900">
      <header className="h-14 bg-paper border-b border-ink-100 flex items-center gap-3 px-4 lg:px-10">
        <Link href="/clients" className="flex items-center gap-2.5" aria-label="Clients">
          <span className="h-8 w-8 rounded-md bg-navy-900 text-gold-300 flex items-center justify-center font-serif text-base shadow-card" aria-hidden>
            S
          </span>
          <span className="text-[15px] font-serif text-ink-900 leading-none">Stratovell</span>
        </Link>
        {firmHref ? (
          <button
            type="button"
            onClick={() => go(firmHref)}
            className="ml-auto inline-flex min-h-11 min-w-0 items-center gap-2 rounded-md px-2 text-[13px] text-ink-600 hover:bg-slatey-50 hover:text-ink-900 sm:min-h-9 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400"
            title="Firm and advisor details, kept for every new client"
            data-testid="clients-firm-link"
          >
            <Building2 className="h-4 w-4 shrink-0" aria-hidden />
            {firmName && <span className="hidden truncate text-ink-500 sm:inline" data-testid="clients-firm">{firmName}</span>}
            <span className="shrink-0 font-medium text-navy-700">Firm details</span>
          </button>
        ) : (
          firmName && <span className="ml-auto truncate text-[13px] text-ink-500" data-testid="clients-firm">{firmName}</span>
        )}
      </header>

      <main className="mx-auto w-full max-w-[1180px] px-4 py-8 lg:px-10 lg:py-10" data-testid="clients-page">
        {unreadable && (
          <div role="alert" data-testid="clients-unreadable" className="mb-6 rounded-md bg-warning-50 px-4 py-3 text-[13px] text-ink-800 ring-1 ring-inset ring-warning-500/40">
            <p>
              <span className="font-semibold text-warning-600">This browser also holds a saved workspace that couldn&apos;t be opened.</span> Nothing was
              changed or deleted. You can keep an exact copy of it as a file on this computer; nothing is sent anywhere.
            </p>
            <button type="button" onClick={() => setUnreadable({ problem: downloadSavedData() })} className={cn(SECONDARY, "mt-2")} data-testid="clients-unreadable-download">
              Download saved data
            </button>
            {unreadable.problem && <p className="mt-2 text-negative-600">{unreadable.problem}</p>}
          </div>
        )}
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-0">
            <h1 className="font-serif text-[30px] leading-tight text-ink-900">Clients</h1>
            <p className="mt-1 text-[13px] text-ink-500" data-testid="clients-counts">
              {load?.ok ? `${activeCount} active${archivedCount ? `, ${archivedCount} archived` : ""}. Saved in this browser only.` : " "}
            </p>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
            <button type="button" onClick={() => fileRef.current?.click()} disabled={!load?.ok} className={cn(SECONDARY, "max-sm:flex-1")} data-testid="clients-restore">
              <Upload className="h-4 w-4" aria-hidden />
              Restore a backup
            </button>
            <button type="button" onClick={() => void create("/engagement/portfolio/accounts")} disabled={busy || !load?.ok} className={cn(SECONDARY, "max-sm:flex-1")} data-testid="clients-manual">
              <PenLine className="h-4 w-4" aria-hidden />
              Enter manually
            </button>
            <span className="max-sm:order-first max-sm:w-full [&>button]:w-full">{uploadButton}</span>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              data-testid="clients-restore-file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) setDialog({ kind: "restore", file });
              }}
            />
          </div>
        </div>

        {sampleTab && (
          <p className="mt-5 rounded-md bg-gold-50 px-4 py-3 text-[13px] text-ink-700 ring-1 ring-gold-200" data-testid="clients-in-sample">
            This browser is showing the fictional sample. Opening or starting a client leaves the sample; the sample stays as it is.
          </p>
        )}

        {notice && (
          <div role={notice.tone === "problem" ? "alert" : "status"} className={cn("mt-5 flex flex-wrap items-center gap-3 rounded-md px-4 py-3 text-[13px] ring-1", notice.tone === "problem" ? "bg-negative-50 text-negative-600 ring-negative-500/30" : "bg-navy-50 text-navy-800 ring-navy-200")} data-testid="clients-notice">
            <span className="min-w-0 flex-1">{notice.text}</span>
            {notice.undo && (
              <button type="button" className="font-semibold underline underline-offset-2" onClick={() => { const u = notice.undo; setNotice(null); u?.(); }} data-testid="clients-undo">
                Undo
              </button>
            )}
            <button type="button" className="text-ink-500 hover:text-ink-900" onClick={() => setNotice(null)} aria-label="Dismiss">
              ×
            </button>
          </div>
        )}

        {load && !load.ok ? (
          <p role="alert" className="mt-8 rounded-md bg-negative-50 px-4 py-3 text-[14px] text-negative-600 ring-1 ring-negative-500/30" data-testid="clients-unreadable">
            {load.error}
          </p>
        ) : load && rows.length === 0 ? (
          <section className="mt-10 max-w-xl" data-testid="clients-empty">
            <h2 className="font-serif text-xl text-ink-900">Start with a client&apos;s statement</h2>
            <p className="mt-2 text-[14px] leading-relaxed text-ink-600">
              Upload a brokerage or custodian statement and Stratovell reads the accounts and holdings for you to check. Each client gets their own engagement, kept apart from every other.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 text-[14px]">
              {uploadButton}
              <button type="button" className="text-navy-700 underline underline-offset-2" onClick={() => void create("/engagement/portfolio/accounts")}>
                Enter accounts manually
              </button>
              <button type="button" className="text-navy-700 underline underline-offset-2" onClick={trySample}>
                Try the fictional sample
              </button>
            </div>
            <p className="mt-5 text-[13px] leading-relaxed text-ink-600" data-testid="clients-firm-first">
              Your firm and advisor details are entered once and kept for every new client.{" "}
              <button type="button" className="font-medium text-navy-700 underline underline-offset-2" onClick={() => void create("firm")} disabled={busy || !load?.ok} data-testid="clients-firm-setup">
                Set up your firm first
              </button>
            </p>
          </section>
        ) : load ? (
          <>
            <div className="mt-7 flex flex-wrap items-center gap-2.5">
              <label className="flex h-10 max-sm:h-11 min-w-0 flex-[1_1_320px] items-center gap-2 rounded-md bg-paper px-3 ring-1 ring-ink-200 focus-within:ring-2 focus-within:ring-navy-300">
                <Search className="h-4 w-4 shrink-0 text-ink-400" aria-hidden />
                <span className="sr-only">Search clients</span>
                <input
                  type="search"
                  value={filter.query}
                  onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
                  placeholder="Search clients, households or accounts"
                  className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-ink-900 placeholder:text-ink-400 focus:outline-hidden"
                  data-testid="clients-search"
                />
              </label>
              <div role="group" aria-label="Show" className="inline-flex overflow-hidden rounded-md bg-paper ring-1 ring-ink-200">
                {(["active", "archived", "all"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={filter.show === v}
                    onClick={() => setFilter((f) => ({ ...f, show: v }))}
                    className={cn("h-10 max-sm:h-11 px-3.5 text-[13px] font-medium border-r border-ink-100 last:border-r-0", filter.show === v ? "bg-navy-50 text-navy-700" : "text-ink-500 hover:text-ink-800")}
                    data-testid={`clients-show-${v}`}
                  >
                    {v === "active" ? "Active" : v === "archived" ? `Archived${archivedCount ? ` (${archivedCount})` : ""}` : "All"}
                  </button>
                ))}
              </div>
              <label className="sr-only" htmlFor="clients-stage">
                Stage
              </label>
              <select
                id="clients-stage"
                value={filter.stage}
                onChange={(e) => setFilter((f) => ({ ...f, stage: e.target.value as RowFilter["stage"] }))}
                className="h-10 max-sm:h-11 rounded-md bg-paper px-3 text-[13px] text-ink-700 ring-1 ring-ink-200"
                data-testid="clients-stage"
              >
                {STAGE_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
              <label className={cn("inline-flex h-10 max-sm:h-11 items-center gap-2 rounded-md bg-paper px-3 text-[13px] ring-1 ring-ink-200", filter.sharedOnly ? "text-navy-700" : "text-ink-700")}>
                <input type="checkbox" checked={filter.sharedOnly} onChange={(e) => setFilter((f) => ({ ...f, sharedOnly: e.target.checked }))} className="accent-navy-700" data-testid="clients-shared-only" />
                Shared with Claude
              </label>
            </div>
            {shares.failed && (
              <p className="mt-2 text-[12.5px] text-warning-600" data-testid="clients-shares-unknown">
                Stratovell couldn&apos;t check which clients are shared with Claude just now, so the Shared with Claude marks may be out of date.
              </p>
            )}

            <div className="mt-3 rounded-lg bg-paper ring-1 ring-ink-100 shadow-card" data-testid="clients-list">
              {shown.length === 0 ? (
                <p className="px-4 py-8 text-center text-[14px] text-ink-500" data-testid="clients-none">
                  No client matches. {filter.show === "active" && archivedCount ? "Archived clients are under Archived." : ""}
                </p>
              ) : (
                <>
                  <table className="hidden w-full border-collapse md:table">
                    <thead>
                      <tr className="text-left text-[12.5px] font-medium text-ink-500">
                        <th className="w-[34%] px-4 py-2.5 font-medium border-b border-ink-100">Client or household</th>
                        <th className="px-4 py-2.5 font-medium border-b border-ink-100">Stage</th>
                        <th className="px-4 py-2.5 font-medium border-b border-ink-100">Next</th>
                        <th className="px-4 py-2.5 font-medium border-b border-ink-100">Last opened</th>
                        <th className="w-12 border-b border-ink-100" aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((r) => (
                        <tr key={r.id} className="align-top [&:last-child>td]:border-b-0" data-testid="client-row" data-engagement={r.id} data-stage={r.stage ?? ""}>
                          <td className="border-b border-ink-100 px-4 py-3.5">
                            <RowName row={r} onOpen={go} />
                          </td>
                          <td className="border-b border-ink-100 px-4 py-3.5">
                            <StageMark stage={r.stage} />
                          </td>
                          <td className="border-b border-ink-100 px-4 py-3.5">
                            <RowStatus row={r} shared={sharedIds.has(r.id)} />
                          </td>
                          <td className="whitespace-nowrap border-b border-ink-100 px-4 py-3.5 text-[13px] text-ink-500">{when(r.lastOpenedAt, now) ?? <span>Not yet</span>}</td>
                          <td className="border-b border-ink-100 py-2.5 pr-3 text-right">
                            <RowMenu row={r} open={menu === r.id} onToggle={() => setMenu((m) => (m === r.id ? null : r.id))} onOpen={go} onRename={() => { setMenu(null); setDialog({ kind: "rename", row: r }); }} onArchive={() => void archive(r, !r.archived)} onDelete={() => { setMenu(null); setDialog({ kind: "delete", row: r }); }} onBackup={() => { setMenu(null); setNotice(downloadRowBackup(r)); }} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <ul className="md:hidden">
                    {shown.map((r) => (
                      <li key={r.id} className="border-b border-ink-100 px-4 py-3.5 last:border-b-0" data-testid="client-card" data-engagement={r.id}>
                        <div className="flex items-start justify-between gap-3">
                          <RowName row={r} onOpen={go} />
                          <RowMenu row={r} open={menu === `m:${r.id}`} onToggle={() => setMenu((m) => (m === `m:${r.id}` ? null : `m:${r.id}`))} onOpen={go} onRename={() => { setMenu(null); setDialog({ kind: "rename", row: r }); }} onArchive={() => void archive(r, !r.archived)} onDelete={() => { setMenu(null); setDialog({ kind: "delete", row: r }); }} onBackup={() => { setMenu(null); setNotice(downloadRowBackup(r)); }} />
                        </div>
                        <div className="mt-2">
                          <RowStatus row={r} shared={sharedIds.has(r.id)} />
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-3 text-[12.5px] text-ink-500">
                          <StageMark stage={r.stage} />
                          <span>{when(r.lastOpenedAt, now) ?? "Not yet opened"}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-ink-200 px-4 py-3.5 text-[13px] text-ink-600" data-testid="clients-sample">
          <SampleRowLabel savedName={sampleName} />
          <button type="button" onClick={trySample} className={cn(SECONDARY, "h-8 px-3 text-[13px] max-sm:h-11")} data-testid="clients-open-sample">
            {sampleTab ? "Continue the sample" : "Open the sample"}
          </button>
        </div>

        <p className="mt-5 text-[12.5px] leading-relaxed text-ink-500" data-testid="clients-storage">
          Clients are saved only in this browser profile; another browser or a private window doesn&apos;t see them, and clearing site data deletes them. Download a backup to keep a copy.
          {used > 0 && ` About ${(used / 1024 / 1024).toFixed(1)} MB of this browser's roughly 5 MB is in use.`}
        </p>
      </main>

      {dialog?.kind === "rename" && <RenameDialog row={dialog.row} onCancel={() => setDialog(null)} onSave={(label) => void rename(dialog.row, label)} />}
      {dialog?.kind === "delete" && (
        <DeleteDialog
          row={dialog.row}
          shares={shares}
          connectorKnown={!!connector}
          sharesFor={(clientId) => sharesForClient(shares.shares ?? [], clientId, new Date())}
          onSharesChanged={refreshShares}
          onCancel={() => setDialog(null)}
          onDone={(text) => {
            setDialog(null);
            reload();
            setNotice({ text, tone: "info" });
          }}
        />
      )}
      {dialog?.kind === "restore" && load?.ok && (
        <RestoreDialog
          file={dialog.file}
          registry={load.registry as Registry}
          sharesFailed={shares.failed || shares.checking}
          onCancel={() => setDialog(null)}
          onRestored={(text, engagementId) => {
            setDialog(null);
            reload();
            setNotice({ text, tone: "info" });
            if (engagementId) go(inEngagement("/dashboard", engagementId));
          }}
        />
      )}
    </div>
  );
}

const PRIMARY =
  "inline-flex h-10 max-sm:h-11 items-center justify-center gap-2 rounded-md bg-navy-700 px-4 text-[14px] font-semibold text-white shadow-card hover:bg-navy-800 disabled:opacity-60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300 focus-visible:ring-offset-1";
const SECONDARY =
  "inline-flex h-10 max-sm:h-11 items-center justify-center gap-2 rounded-md bg-paper px-3.5 text-[14px] font-medium text-ink-800 ring-1 ring-inset ring-ink-200 hover:bg-slatey-50 disabled:opacity-60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300";

function when(iso: string | null, now: Date): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (diff === 0) return `Today, ${time}`;
  if (diff === 1) return `Yesterday, ${time}`;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

function RowName({ row, onOpen }: { row: EngagementRow; onOpen: (href: string) => void }) {
  const href = row.next?.href ?? inEngagement("/dashboard", row.id);
  const detail = row.clientName
    ? row.clientName
    : row.accounts === 0
      ? "No accounts yet"
      : row.accountNames.length <= 2
        ? row.accountNames.join(", ")
        : `${row.accountNames.length} accounts, ${row.holdings} holdings`;
  return (
    <div className="min-w-0">
      <a
        href={href}
        onClick={(e) => {
          e.preventDefault();
          onOpen(href);
        }}
        className="font-serif text-[16.5px] leading-snug text-ink-900 hover:text-navy-700 hover:underline underline-offset-2"
        data-testid="client-open"
      >
        {row.name}
      </a>
      <div className="mt-0.5 truncate text-[12.5px] text-ink-500">{detail}</div>
      {row.archived && <div className="mt-1 text-[12px] text-ink-500">Archived</div>}
    </div>
  );
}

function StageMark({ stage }: { stage: RowStage | null }) {
  if (!stage) return <span className="text-[13px] text-ink-400">Not known</span>;
  const at = stage === "done" ? READINESS_STAGES.length : READINESS_STAGES.indexOf(stage);
  return (
    <span className="inline-flex items-center gap-2 text-[13px] text-ink-700" data-testid="client-stage">
      <span className="inline-flex gap-[3px]" aria-hidden>
        {READINESS_STAGES.map((s, i) => (
          <b key={s} className={cn("h-1 w-3.5 rounded-sm", i < at ? "bg-navy-700" : i === at ? "bg-gold-400" : "bg-ink-100")} />
        ))}
      </span>
      {stage === "done" ? "Delivered" : STAGE_LABEL[stage]}
    </span>
  );
}

const CONDITION_TEXT: Record<Exclude<EngagementRow["condition"], "ok">, string> = {
  missing: "Its saved workspace isn't in this browser any more",
  deleted: "Deleted",
  unreadable: "Its saved workspace can't be read",
  older: "Saved by an earlier version; open it to update",
  newer: "Saved by a newer version of Stratovell; open it there",
};

function RowStatus({ row, shared }: { row: EngagementRow; shared: boolean }) {
  return (
    <div className="min-w-0 text-[14px] text-ink-900" data-testid="client-status">
      <div>{row.condition === "ok" ? row.next?.label : CONDITION_TEXT[row.condition]}</div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-500">
        {shared && (
          <span className="rounded-full bg-navy-50 px-2 py-px text-[12px] font-medium text-navy-700 ring-1 ring-inset ring-navy-200" data-testid="client-shared">
            Shared with Claude
          </span>
        )}
        {row.pill && <span className={row.pill.tone === "positive" ? "text-positive-600" : undefined}>{row.pill.text}</span>}
      </div>
    </div>
  );
}

function RowMenu(props: { row: EngagementRow; open: boolean; onToggle: () => void; onOpen: (href: string) => void; onRename: () => void; onArchive: () => void; onDelete: () => void; onBackup: () => void }) {
  const { row, open } = props;
  const item = "block w-full rounded-md px-2.5 py-2 max-sm:min-h-11 text-left text-[13.5px] text-ink-800 hover:bg-slatey-50 focus-visible:bg-slatey-50 focus-visible:outline-hidden";
  return (
    <div className="relative inline-block" data-row-menu>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`Actions for ${row.name}`} onClick={props.onToggle} className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-500 hover:bg-slatey-100 hover:text-ink-900 max-sm:h-11 max-sm:w-11" data-testid="client-menu">
        <MoreHorizontal className="h-4 w-4" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-30 mt-1 w-52 rounded-lg bg-paper p-1.5 text-left shadow-elevated ring-1 ring-ink-100" data-testid="client-menu-items">
          <button role="menuitem" type="button" className={item} onClick={() => props.onOpen(row.next?.href ?? inEngagement("/dashboard", row.id))}>
            Open
          </button>
          <button role="menuitem" type="button" className={item} onClick={props.onRename} data-testid="client-rename">
            Rename
          </button>
          <button role="menuitem" type="button" className={item} onClick={props.onBackup} disabled={row.condition !== "ok"} data-testid="client-backup">
            Download a backup
          </button>
          <button role="menuitem" type="button" className={item} onClick={props.onArchive} data-testid="client-archive">
            {row.archived ? "Move back to active" : "Archive"}
          </button>
          <button role="menuitem" type="button" className={cn(item, "mt-1 border-t border-ink-100 pt-2.5 text-negative-600")} onClick={props.onDelete} data-testid="client-delete">
            Delete…
          </button>
        </div>
      )}
    </div>
  );
}
