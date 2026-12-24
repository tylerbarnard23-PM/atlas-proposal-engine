// Step 2, on the previous deployment's source (main, the code production runs): what it does with the data the
// release candidate saved in step 1 (a rollback). It loads the saved workspace, checks version 1 as the final-PDF route
// does, restores the backups, makes an ordinary edit, approves version 2, exports and re-imports its own backup, and
// records what it prints. Nothing here changes the previous deployment.
import { expect, it, vi } from "vitest";
import * as React from "react";
import { storage } from "./preamble";
import { HELD_GROUP, HELD_STRATEGY, NOW, VTI, get, put, textOf } from "./common";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../../../../tests/support/liveStore")).liveCreate }));

it("the previous deployment reads what the release candidate saved", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW.getTime() + 3_600_000));
  const key = get("1-storage-key.txt");
  storage.setItem(key, get("1-storage.json"));
  const f = await import("../../../../tests/support/allocationFixture");
  const m = { ...(await f.load()), ...(await import("@/engines/snapshotRecord")) };
  await m.useAtlasStore.persist.rehydrate();
  const s = () => m.useAtlasStore.getState();
  const v1 = JSON.parse(get("1-v1.json"));
  const report: Record<string, unknown> = {};
  const loaded = s().snapshots.find((x) => x.id === v1.id);
  report.loaded = { hydrated: s().hasHydrated, snapshots: s().snapshots.length, v1Present: !!loaded, recsWithHeld: s().recommendations.filter((r) => (r as { heldSentences?: string[] }).heldSentences?.length).length };
  report.v1FingerprintMatchesOnOld = m.snapshotFingerprint(v1) === v1.fingerprint;
  report.v1LoadedUnchanged = JSON.stringify(loaded) === JSON.stringify(v1);
  const check = m.checkSnapshot(v1);
  report.finalPdfRouteCheckOfV1 = check.ok ? "accepted" : check.error;
  const ids = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) };
  for (const name of ["named", "unnamed"]) {
    const p = m.parseBackup(get(`1-backup-${name}.json`), ids);
    report[`restoreBackup_${name}`] = p.ok ? "accepted" : p.errors.join("; ");
  }
  const render = (snap: unknown, presentation: "issued" | "advisor_record") =>
    m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(snap as never, { variant: "final", presentation, issuedAt: NOW.toISOString(), timeZone: "UTC" }) as never));
  const v1Client = textOf(render(v1, "issued"));
  report.oldPreviewOfV1PrintsHeldSentences = [HELD_STRATEGY, HELD_GROUP].filter((h) => v1Client.includes(h));
  put("2-v1-client-old.html", render(v1, "issued"));

  // An ordinary edit on the previous deployment, then what it saved.
  const cash = s().recommendations.find((r) => r.relatedHoldingId === VTI)!;
  s().upsertRecommendation({ ...cash, priority: cash.priority === "high" ? "medium" : "high" });
  const saved = JSON.parse(storage.getItem(key)!);
  const savedV1 = saved.state.snapshots.find((x: { id: string }) => x.id === v1.id);
  report.afterOldEdit = {
    v1SavedUnchanged: JSON.stringify(savedV1) === JSON.stringify(v1),
    heldSentencesKept: saved.state.recommendations.flatMap((r: { heldSentences?: string[] }) => r.heldSentences ?? []).length,
  };

  // Version 2 approved on the previous deployment, from records that carry held sentences.
  const a = s().approveVersion("Fictional approval on the previous deployment: version 2.");
  if (a.ok) {
    const v2 = JSON.parse(JSON.stringify(a.snapshot));
    report.v2 = {
      approved: true,
      clientWording: v2.inputs.clientWording ?? null,
      recsWithHeld: v2.inputs.recommendations.filter((r: { heldSentences?: string[] }) => r.heldSentences?.length).length,
      finalPdfRouteCheck: (() => {
        const c = m.checkSnapshot(v2);
        return c.ok ? "accepted" : c.error;
      })(),
      clientPdfPrintsHeldSentences: [HELD_STRATEGY, HELD_GROUP].filter((h) => textOf(render(v2, "issued")).includes(h)),
    };
    put("2-v2.json", v2);
    put("2-v2-client-old.html", render(v2, "issued"));
    put("2-v2-record-old.html", render(v2, "advisor_record"));
  } else report.v2 = { approved: false, failing: a.failing };

  // The previous deployment's own backup of this workspace, and whether it restores it.
  const own = m.exportBackup(s() as never, NOW, ids);
  report.ownBackupExport = own.ok ? "exported" : own.errors.join("; ");
  if (own.ok) {
    put("2-backup-old.json", own.text);
    const p = m.parseBackup(own.text, ids);
    report.ownBackupRestore = p.ok ? "accepted" : p.errors.join("; ");
  }
  put("2-storage.json", storage.getItem(key)!);
  put("2-report.json", report);
  expect(report.loaded).toBeTruthy();
});
