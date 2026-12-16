// Discovery guidance, point 9: Claude receives the same reviewed evidence. Each saved workspace (from brief.cjs on the
// released build and on this branch, and from after.cjs after guided completion) is turned into exactly what a share
// to Claude carries, by the share builder this change does not touch (buildShare, src/components/connector). Times
// are reduced to the day and generated ids replaced, since the runs happen at different moments; everything else
// must match. Usage: npx tsx compare.mts <out.json> <workspace.json>...
import fs from "node:fs";
import { buildShare } from "../../../src/components/connector/shareBuild";

const [OUT, ...files] = process.argv.slice(2);

type Persisted = { state: Record<string, unknown> & { client?: { discovery?: { answers?: Record<string, unknown> } } } };
function workspaceOf(file: string): Persisted["state"] {
  const saved = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, string>;
  const found: Persisted["state"][] = [];
  for (const raw of Object.values(saved)) {
    try {
      const v = JSON.parse(raw) as Partial<Persisted>;
      if (v?.state?.client?.discovery) found.push(v.state);
    } catch {
      /* not JSON */
    }
  }
  if (!found.length) throw new Error(`${file}: no saved workspace with discovery answers`);
  return found.sort((a, b) => Object.keys(b.client!.discovery!.answers ?? {}).length - Object.keys(a.client!.discovery!.answers ?? {}).length)[0];
}

const ISO = /^(\d{4}-\d{2}-\d{2})T[\d:.]+Z$/;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
// Each household gets fresh masked references (client_, acc_, h_ followed by 16 hex digits); they are renamed in order
// of first appearance, so the same structure compares equal while any change in what points where still shows.
const REF = /\b(client|acc|h)_[0-9a-f]{16}\b/g;
const normal = (v: unknown): unknown => {
  const seen = new Map<string, string>();
  return JSON.parse(
    JSON.stringify(v, (_k, x) => {
      if (typeof x !== "string") return x;
      const day = x.match(ISO);
      return (day ? day[1] : x).replace(UUID, "<id>").replace(REF, (m, kind) => {
        if (!seen.has(m)) seen.set(m, `${kind}_#${seen.size + 1}`);
        return seen.get(m)!;
      });
    }),
  );
};

const builds = files.map((f) => {
  const state = workspaceOf(f);
  const b = buildShare(state as never, "evidence-salt", false);
  return { file: f, inputs: normal(b.inputs), preview: normal(b.preview), discovery: normal(state.client!.discovery) };
});

function diff(a: unknown, b: unknown, at = "", out: string[] = []): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a as object), ...Object.keys(b as object)]))
      diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}.${k}`, out);
    return out;
  }
  out.push(`${at}: ${JSON.stringify(a)?.slice(0, 160)} ≠ ${JSON.stringify(b)?.slice(0, 160)}`);
  return out;
}

const [ref, ...rest] = builds;
const report = {
  reference: ref.file,
  compared: rest.map((r) => ({
    file: r.file,
    shareInputsIdentical: JSON.stringify(r.inputs) === JSON.stringify(ref.inputs),
    previewIdentical: JSON.stringify(r.preview) === JSON.stringify(ref.preview),
    savedDiscoveryIdentical: JSON.stringify(r.discovery) === JSON.stringify(ref.discovery),
    differences: [...diff(ref.inputs, r.inputs, "inputs"), ...diff(ref.discovery, r.discovery, "discovery")].slice(0, 40),
  })),
  shareInputsBytes: JSON.stringify(ref.inputs).length,
};
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(report.compared.every((c) => c.shareInputsIdentical) ? 0 : 1);
