// Step 1, on the release candidate: the fictional Okafor household, Claude's decision (a scripted stand-in) with two
// invented figures, version 1 approved, and the data the candidate saves: browser storage, the approved version, and
// backups with and without a client-list name. It records what the candidate prints for version 1.
import { expect, it, vi } from "vitest";
import * as React from "react";
import { storage } from "./preamble";
import { AAPL, DECISION, HELD_GROUP, HELD_STRATEGY, LIST_NAME, NOW, READ, put } from "./common";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../../../../tests/support/liveStore")).liveCreate }));

it("the release candidate saves version 1 with the client wording marker and held sentences", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  const f = await import("../../../../tests/support/allocationFixture");
  const { okafor } = await import("../../../../tests/support/okaforFixture");
  const m = { ...(await f.load()), ...(await import("@/store/binding")) };
  okafor(m as never);
  const client = f.scripted(m as never, [() => READ, () => ({ tools: [{ name: "propose_allocation", input: DECISION }] }), () => ({ text: "Decision returned." })]);
  const r = (await m.runAgent(f.snapshotOf(m as never) as never, "Prepare allocation proposal", { client: client as never, mode: "live", provider: "anthropic", now: NOW, task: "allocation_proposal" })) as never as import("../../../../tests/support/allocationFixture").Prepared;
  expect(r.allocation?.groups.length).toBe(2);
  const s = () => m.useAtlasStore.getState();
  expect(s().acceptAgentDrafts(r.drafts, r.context)).toMatchObject({ ok: true });
  f.approveAndShow(m as never, r.drafts.map((d) => d.id));
  const a = s().approveVersion("Fictional approval: version 1.");
  if (!a.ok) throw new Error(a.failing.join("; "));
  const v1 = a.snapshot;
  expect(v1.inputs.clientWording).toBe("plain-v1");
  const held = v1.inputs.recommendations.flatMap((x) => x.heldSentences ?? []);
  expect(held).toEqual(expect.arrayContaining([HELD_STRATEGY, HELD_GROUP]));
  expect(v1.inputs.recommendations.some((x) => x.relatedHoldingId === AAPL)).toBe(true);

  const ids = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) };
  const named = m.exportBackup(s() as never, NOW, { ...ids, listName: LIST_NAME });
  const unnamed = m.exportBackup(s() as never, NOW, ids);
  if (!named.ok || !unnamed.ok) throw new Error("export failed");
  const render = (presentation: "issued" | "advisor_record") =>
    m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(v1, { variant: "final", presentation, issuedAt: NOW.toISOString(), timeZone: "UTC" }) as never));
  put("1-storage-key.txt", m.ACTIVE_STORAGE_KEY);
  put("1-storage.json", storage.getItem(m.ACTIVE_STORAGE_KEY)!);
  put("1-v1.json", v1);
  put("1-backup-named.json", named.text);
  put("1-backup-unnamed.json", unnamed.text);
  put("1-v1-client.html", render("issued"));
  put("1-v1-record.html", render("advisor_record"));
});
