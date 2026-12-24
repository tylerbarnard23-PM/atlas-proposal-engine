// Step 3, on the release candidate again (rolling forward): it loads the workspace as the previous deployment saved it
// in step 2, checks both versions as the final-PDF route does, reprints them, and exports and restores the workspace.
// Version 1 must print exactly as it did in step 1, and version 2 exactly as the previous deployment printed it.
import { expect, it, vi } from "vitest";
import * as React from "react";
import { storage } from "./preamble";
import { LIST_NAME, NOW, get, put } from "./common";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../../../../tests/support/liveStore")).liveCreate }));

it("the release candidate reads what the previous deployment saved after a rollback", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW.getTime() + 7_200_000));
  const key = get("1-storage-key.txt");
  storage.setItem(key, get("2-storage.json"));
  const f = await import("../../../../tests/support/allocationFixture");
  const m = { ...(await f.load()), ...(await import("@/engines/snapshotRecord")) };
  await m.useAtlasStore.persist.rehydrate();
  const s = () => m.useAtlasStore.getState();
  const v1 = JSON.parse(get("1-v1.json"));
  const v2 = JSON.parse(get("2-v2.json"));
  const render = (snap: unknown, presentation: "issued" | "advisor_record") =>
    m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(snap as never, { variant: "final", presentation, issuedAt: NOW.toISOString(), timeZone: "UTC" }) as never));
  const check = (snap: unknown) => {
    const c = m.checkSnapshot(snap);
    return c.ok ? "accepted" : c.error;
  };
  const ids = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) };
  const restore = (text: string) => {
    const p = m.parseBackup(text, ids);
    return p.ok ? { ok: true, listName: (p.backup as { listName?: string }).listName ?? null } : { ok: false, errors: p.errors };
  };
  const stored = (id: string) => JSON.stringify(s().snapshots.find((x) => x.id === id));
  const report = {
    snapshots: s().snapshots.map((x) => x.version),
    v1StoredUnchanged: stored(v1.id) === JSON.stringify(v1),
    v2StoredUnchanged: stored(v2.id) === JSON.stringify(v2),
    finalPdfRouteCheck: { v1: check(v1), v2: check(v2) },
    reprint: {
      v1ClientAsInStep1: render(v1, "issued") === get("1-v1-client.html"),
      v1RecordAsInStep1: render(v1, "advisor_record") === get("1-v1-record.html"),
      v2ClientAsPreviousDeploymentPrintedIt: render(v2, "issued") === get("2-v2-client-old.html"),
    },
    restoreStep1Backups: { named: restore(get("1-backup-named.json")), unnamed: restore(get("1-backup-unnamed.json")) },
    exportAfterRollForward: (() => {
      const e = m.exportBackup(s() as never, NOW, { ...ids, listName: LIST_NAME });
      if (!e.ok) return { ok: false, errors: e.errors };
      put("3-backup.json", e.text);
      return { ok: true, restore: restore(e.text) };
    })(),
  };
  put("3-v2-record-new.html", render(v2, "advisor_record"));
  put("3-report.json", report);
  expect(report.v1StoredUnchanged && report.v2StoredUnchanged).toBe(true);
});
