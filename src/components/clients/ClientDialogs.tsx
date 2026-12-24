"use client";

import * as React from "react";
import { deleteEngagement, createEngagement, readRegistry, replaceEngagementWorkspace, restoreDestination, type EngagementEntry, type Registry } from "@/engines/engagements";
import type { EngagementRow } from "@/engines/engagementSummary";
import { BACKUP_NOTICE, backupListName, backupPreview, exportBackup, readBackupFile, restoredState, type BackupPreview, type WorkspaceBackup, type WorkspaceData } from "@/engines/workspaceBackup";
import { DISCLOSURE_LIBRARY } from "@/domain/disclosureLibrary";
import { blankWorkspace, STORE_VERSION } from "@/store/blankWorkspace";
import { stopSharing } from "@/components/connector/useConnector";
import type { ShareView } from "@/server/connector/connector";
import { browserStorage, downloadText, newClientAdvisor, registryDeps } from "./clientsData";
import { cn } from "@/utils/cn";

// The client list's dialogs: rename, delete (section 4.4 and the safeguards of 4.7) and restore (section 4.5).

type SavedState = WorkspaceData & { disclosures: { id: string }[] };

function readSaved(key: string): SavedState | null {
  try {
    const v = JSON.parse(browserStorage()?.getItem(key) ?? "null") as { state?: SavedState } | null;
    return v?.state && typeof v.state === "object" ? v.state : null;
  } catch {
    return null;
  }
}

/** Downloads a row's backup in the existing format; the notice to show. */
export function downloadRowBackup(row: Pick<EngagementRow, "key" | "name" | "label">): { text: string; tone: "info" | "problem" } {
  const state = readSaved(row.key);
  if (!state) return { text: `${row.name}'s saved workspace couldn't be read, so no backup was made.`, tone: "problem" };
  // UI polish PR 7: the advisor's own name for the client travels with it, so a restore shows it again.
  const result = exportBackup(state, new Date(), { disclosureIds: (state.disclosures ?? []).map((d) => d.id), listName: row.label });
  if (!result.ok) return { text: `No backup was made: ${result.errors.join(" ")}`, tone: "problem" };
  if (!downloadText(result.text, result.fileName)) return { text: "This browser didn't start the download, so no backup was saved.", tone: "problem" };
  return { text: `Backup of ${row.name} downloaded (${result.fileName}). ${BACKUP_NOTICE}`, tone: "info" };
}

function Modal({ title, onClose, children, testid }: { title: string; onClose: () => void; children: React.ReactNode; testid: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    ref.current?.querySelector<HTMLElement>("input,button")?.focus();
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy-900/30 sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={`${testid}-title`} className="max-h-[92vh] w-full overflow-y-auto rounded-t-xl bg-paper p-5 shadow-elevated ring-1 ring-ink-100 sm:max-w-lg sm:rounded-xl sm:p-6" data-testid={testid}>
        <h2 id={`${testid}-title`} className="font-serif text-[21px] leading-snug text-ink-900">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}

const PRIMARY = "inline-flex h-10 items-center justify-center rounded-md bg-navy-700 px-4 text-[14px] font-semibold text-white hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-50";
const DANGER = "inline-flex h-10 items-center justify-center rounded-md bg-negative-500 px-4 text-[14px] font-semibold text-white hover:bg-negative-600 disabled:cursor-not-allowed disabled:opacity-50";
const SECONDARY = "inline-flex h-10 items-center justify-center rounded-md bg-paper px-4 text-[14px] font-medium text-ink-800 ring-1 ring-inset ring-ink-200 hover:bg-slatey-50";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function RenameDialog({ row, onCancel, onSave }: { row: EngagementRow; onCancel: () => void; onSave: (label: string | null) => void }) {
  const [value, setValue] = React.useState(row.name === "New client (unnamed)" ? "" : row.name);
  return (
    <Modal title="Rename" onClose={onCancel} testid="rename-dialog">
      <p className="mt-2 text-[13.5px] leading-relaxed text-ink-600">The name you use in this list. The client&apos;s own name, approved versions and PDFs don&apos;t change. Leave it empty to show the client&apos;s name.</p>
      <form
        className="mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(value.trim() || null);
        }}
      >
        <label className="block text-[13px] font-medium text-ink-700" htmlFor="rename-input">
          Name in your list
        </label>
        <input id="rename-input" value={value} maxLength={120} onChange={(e) => setValue(e.target.value)} className="mt-1.5 h-10 w-full rounded-md bg-paper px-3 text-[14px] ring-1 ring-ink-200 focus:outline-hidden focus:ring-2 focus:ring-navy-300" data-testid="rename-input" />
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={SECONDARY} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className={PRIMARY} data-testid="rename-save">
            Save name
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function DeleteDialog(props: {
  row: EngagementRow;
  shares: { shares: ShareView[] | null; failed: boolean; checking: boolean };
  connectorKnown: boolean;
  sharesFor: (clientId: string) => ShareView[];
  onSharesChanged: () => void;
  onCancel: () => void;
  onDone: (text: string) => void;
}) {
  const { row } = props;
  const [typed, setTyped] = React.useState("");
  const [backupFirst, setBackupFirst] = React.useState(true);
  const [working, setWorking] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [stopping, setStopping] = React.useState(false);
  const clientShares = props.sharesFor(row.clientId);
  const blockers: string[] = [];
  if (!props.connectorKnown || props.shares.checking) blockers.push("Stratovell is still checking whether this client is shared with Claude.");
  else if (props.shares.failed) blockers.push(`Stratovell couldn't check this browser's Claude shares just now, so it can't confirm that Claude's access to ${row.name} has stopped. Try again in a moment.`);
  if (clientShares.length) blockers.push(`Claude still has access to ${row.name}. Stop sharing first.`);
  const matches = typed.trim() === row.name.trim();

  async function stopAll() {
    setStopping(true);
    setError(null);
    const results = await Promise.all(clientShares.map((s) => stopSharing(s.id).catch(() => false)));
    setStopping(false);
    props.onSharesChanged();
    if (results.some((ok) => !ok)) setError("Stopping wasn't confirmed by Stratovell's server for every share. Delete stays unavailable until the list of shares shows they have stopped.");
  }

  async function remove() {
    const storage = browserStorage();
    if (!storage || !matches || blockers.length || working) return;
    setWorking(true);
    setError(null);
    let kept = "";
    if (backupFirst) {
      const b = downloadRowBackup(row);
      if (b.tone === "problem") {
        setWorking(false);
        return setError(`${b.text} Nothing was deleted. Untick the backup to delete without one.`);
      }
      kept = " A backup was downloaded first.";
    }
    const r = await deleteEngagement(registryDeps(storage), row.id, { blockers });
    setWorking(false);
    if (!r.ok) return setError(r.error);
    props.onDone(`${row.name} was deleted from this browser.${kept}`);
  }

  return (
    <Modal title={`Delete ${row.name}?`} onClose={props.onCancel} testid="delete-dialog">
      <p className="mt-2 text-[14px] leading-relaxed text-ink-700">This removes the engagement from this browser. It can&apos;t be undone here. Other clients aren&apos;t affected.</p>
      <ul className="mt-3 space-y-1 rounded-md bg-slatey-50 px-4 py-3 text-[13.5px] text-ink-700" data-testid="delete-loses">
        <li>{plural(row.accounts, "account")} and {plural(row.holdings, "holding")}</li>
        <li>{row.approvedVersions ? `${plural(row.approvedVersions, "approved version")} and ${plural(row.pdfRecords, "PDF record")}` : "No approved versions"}</li>
      </ul>
      {clientShares.length > 0 && (
        <div className="mt-3 rounded-md bg-warning-50 px-4 py-3 text-[13.5px] text-ink-800 ring-1 ring-warning-500/30" data-testid="delete-shares">
          <p>
            Claude still has access: {plural(clientShares.length, "share")} of this client {clientShares.length === 1 ? "is" : "are"} active. Other clients&apos; shares aren&apos;t affected.
          </p>
          <button type="button" className="mt-2 font-semibold text-navy-700 underline underline-offset-2 disabled:opacity-50" onClick={() => void stopAll()} disabled={stopping} data-testid="delete-stop-sharing">
            {stopping ? "Stopping…" : `Stop sharing (${clientShares.length})`}
          </button>
        </div>
      )}
      <label className="mt-4 flex items-start gap-2.5 text-[13.5px] text-ink-800">
        <input type="checkbox" checked={backupFirst} onChange={(e) => setBackupFirst(e.target.checked)} className="mt-0.5 accent-navy-700" data-testid="delete-backup-first" />
        <span>Download a backup first</span>
      </label>
      <label className="mt-4 block text-[13px] font-medium text-ink-700" htmlFor="delete-confirm">
        Type <span className="font-semibold text-ink-900">{row.name}</span> to confirm
      </label>
      <input id="delete-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="mt-1.5 h-10 w-full rounded-md bg-paper px-3 text-[14px] ring-1 ring-ink-200 focus:outline-hidden focus:ring-2 focus:ring-navy-300" data-testid="delete-confirm" />
      {(error || blockers.length > 0) && (
        <p role={error ? "alert" : undefined} className="mt-3 text-[13px] text-negative-600" data-testid="delete-blocked">
          {error ?? blockers.join(" ")}
        </p>
      )}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" className={SECONDARY} onClick={props.onCancel}>
          Cancel
        </button>
        <button type="button" className={DANGER} disabled={!matches || blockers.length > 0 || working} onClick={() => void remove()} data-testid="delete-confirm-button">
          {working ? "Deleting…" : "Delete engagement"}
        </button>
      </div>
    </Modal>
  );
}

type RestorePlan =
  | { step: "reading" }
  | { step: "invalid"; errors: string[] }
  | { step: "ready"; backup: WorkspaceBackup; preview: BackupPreview; dest: { kind: "new" } | { kind: "replace"; entry: EngagementEntry; shown: string; current: SavedState } };

export function RestoreDialog(props: { file: File; registry: Registry; sharesFailed: boolean; onCancel: () => void; onRestored: (text: string, engagementId: string | null) => void }) {
  const [plan, setPlan] = React.useState<RestorePlan>({ step: "reading" });
  const [useBackupFirm, setUseBackupFirm] = React.useState(false);
  const [working, setWorking] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const { file, registry } = props;

  React.useEffect(() => {
    let live = true;
    void (async () => {
      const parsed = await readBackupFile(file, { disclosureIds: DISCLOSURE_LIBRARY.map((d) => d.id) });
      if (!live) return;
      if (!parsed.ok) return setPlan({ step: "invalid", errors: parsed.errors });
      const storage = browserStorage();
      const now = new Date();
      const dest = restoreDestination(registry, parsed.backup.engagement.client.id);
      if (dest.kind === "replace") {
        const shown = storage?.getItem(dest.entry.key) ?? null;
        const current = readSaved(dest.entry.key);
        if (shown == null || !current) return setPlan({ step: "invalid", errors: ["This client's engagement in this browser can't be read, so the backup can't replace it."] });
        return setPlan({ step: "ready", backup: parsed.backup, preview: backupPreview(parsed.backup, current, now), dest: { kind: "replace", entry: dest.entry, shown, current } });
      }
      setUseBackupFirm(registry.entries.every((e) => e.deletedAt));
      setPlan({ step: "ready", backup: parsed.backup, preview: backupPreview(parsed.backup, blankWorkspace(), now), dest: { kind: "new" } });
    })();
    return () => {
      live = false;
    };
  }, [file, registry]);

  async function confirm() {
    const storage = browserStorage();
    if (!storage || plan.step !== "ready" || working) return;
    setWorking(true);
    setError(null);
    const deps = registryDeps(storage);
    const listName = backupListName(plan.backup);
    const name = listName || plan.preview.incoming.householdName || plan.preview.incoming.clientName;
    if (plan.dest.kind === "new") {
      // A new client copies the firm of the engagement the list was opened from, unless the advisor chose the backup's.
      // Task 6: only the allow-listed advisor and firm fields (newClientAdvisor), never anything of another client.
      let firm = blankWorkspace();
      try {
        const reg = readRegistry(storage);
        const advisor = reg.ok && reg.registry ? newClientAdvisor(storage, reg.registry) : null;
        if (advisor) firm = { ...firm, advisor };
      } catch {
        /* defaults */
      }
      const restored = restoredState(plan.backup, { advisor: firm.advisor, disclosures: DISCLOSURE_LIBRARY }, { replaceFirm: useBackupFirm });
      const text = JSON.stringify({ state: { ...blankWorkspace(), ...restored, hasHydrated: true }, version: STORE_VERSION });
      const r = await createEngagement(deps, { workspaceText: text, clientId: restored.client.id, label: listName });
      setWorking(false);
      if (!r.ok) return setError(r.error);
      return props.onRestored(`${name} was restored as a new client.`, r.entry.id);
    }
    const blockers = props.sharesFailed ? ["Stratovell can't check this browser's Claude shares right now, so replacing a client isn't safe yet. Nothing was changed; try again in a moment."] : [];
    const { entry, shown, current } = plan.dest;
    const restored = restoredState(plan.backup, { advisor: current.advisor, disclosures: (current as SavedState & { disclosures: typeof DISCLOSURE_LIBRARY }).disclosures ?? DISCLOSURE_LIBRARY }, { replaceFirm: useBackupFirm });
    const text = JSON.stringify({ state: { ...current, ...restored, hasHydrated: true }, version: STORE_VERSION });
    const r = await replaceEngagementWorkspace(deps, entry.id, { text, shown, blockers, label: listName });
    setWorking(false);
    if (!r.ok) return setError(r.error);
    props.onRestored(`${name} was replaced with the backup.`, entry.id);
  }

  const p = plan.step === "ready" ? plan.preview : null;
  const replacing = plan.step === "ready" && plan.dest.kind === "replace";
  return (
    <Modal title={plan.step === "ready" ? (replacing ? `Replace ${p!.current.clientName} with this backup?` : `Restore ${p!.incoming.householdName || p!.incoming.clientName} as a new client?`) : "Restore a backup"} onClose={props.onCancel} testid="restore-dialog">
      {plan.step === "reading" && <p className="mt-3 text-[14px] text-ink-600">Checking {file.name}…</p>}
      {plan.step === "invalid" && (
        <div role="alert" className="mt-3 space-y-1 text-[13.5px] text-negative-600" data-testid="restore-invalid">
          {plan.errors.map((e) => (
            <p key={e}>{e}</p>
          ))}
        </div>
      )}
      {p && (
        <>
          <p className="mt-2 text-[14px] leading-relaxed text-ink-700" data-testid="restore-destination" data-kind={replacing ? "replace" : "new"}>
            {replacing
              ? "This client is already in your list. The backup replaces that engagement only; no other client is touched. What it holds now is lost unless you download a backup of it first."
              : "This client isn't in your list, so the backup becomes a new client. Your other clients aren't touched."}
          </p>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md bg-slatey-50 px-4 py-3 text-[13.5px]">
            <dt className="text-ink-500">Backup from</dt>
            <dd className="text-ink-800">{new Date(p.incoming.exportedAt).toLocaleString()}</dd>
            {p.incoming.listName && (
              <>
                <dt className="text-ink-500">Name in your client list</dt>
                <dd className="text-ink-800" data-testid="restore-list-name">
                  {p.incoming.listName}
                </dd>
              </>
            )}
            <dt className="text-ink-500">Holds</dt>
            <dd className="text-ink-800">
              {plural(p.incoming.accounts, "account")}, {plural(p.incoming.holdings, "holding")}, {plural(p.incoming.approvedVersions, "approved version")}
            </dd>
            {replacing && (
              <>
                <dt className="text-ink-500">Replaces</dt>
                <dd className="text-ink-800">
                  {plural(p.current.accounts, "account")}, {plural(p.current.holdings, "holding")}, {plural(p.current.pdfHistory, "PDF record")}
                </dd>
              </>
            )}
          </dl>
          {p.firm.differs && (
            <label className="mt-3 flex items-start gap-2.5 text-[13.5px] text-ink-800">
              <input type="checkbox" checked={useBackupFirm} onChange={(e) => setUseBackupFirm(e.target.checked)} className="mt-0.5 accent-navy-700" data-testid="restore-backup-firm" />
              <span>Use the firm settings saved in the backup ({p.firm.backupFirmName || "unnamed firm"}) for this client</span>
            </label>
          )}
          <p className="mt-3 text-[12.5px] leading-relaxed text-ink-500">{BACKUP_NOTICE}</p>
        </>
      )}
      {error && (
        <p role="alert" className="mt-3 text-[13px] text-negative-600" data-testid="restore-error">
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" className={SECONDARY} onClick={props.onCancel}>
          Cancel
        </button>
        {plan.step === "ready" && (
          <button type="button" className={cn(replacing ? DANGER : PRIMARY)} disabled={working} onClick={() => void confirm()} data-testid="restore-confirm">
            {working ? "Restoring…" : replacing ? "Replace this client" : "Restore as a new client"}
          </button>
        )}
      </div>
    </Modal>
  );
}
