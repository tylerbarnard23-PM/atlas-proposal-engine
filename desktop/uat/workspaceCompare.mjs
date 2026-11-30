// Private UAT 0.1.3 -> 0.1.4 (#119): compares the saved working workspace between stages of the upgrade run.
// Pure functions (no Electron, no Windows): tests/uatHarness.test.ts drives them directly.
//
// The working workspace is what the advisor works on and what a version is approved from: the accounts, the
// observed holdings, the recommendations (draft actions and their approval) and the approved versions. An upgrade
// must keep every one of them exactly as saved. A kept approved version does not excuse a lost or changed holding.

/** The parts of a saved workspace (zustand's {"state": …, "version": n} record, as text or parsed) an upgrade must keep. */
export const WORKING_PARTS = ["accounts", "holdings", "recommendations", "snapshots"];

/** Keys sorted at every level, so two equal records compare equal whatever order their keys were written in. */
export const canonical = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));

/** The working parts of a saved workspace. Throws when the text isn't a saved workspace. */
export function workingWorkspace(saved) {
  const record = typeof saved === "string" ? JSON.parse(saved) : saved;
  const state = record?.state;
  if (!state || typeof state !== "object" || typeof record.version !== "number") throw new Error("not a saved workspace record");
  const out = { storeVersion: record.version };
  for (const part of WORKING_PARTS) {
    if (!Array.isArray(state[part])) throw new Error(`the saved workspace has no ${part} list`);
    out[part] = state[part];
  }
  return out;
}

const idOf = (item, i) => (item && typeof item === "object" && typeof item.id === "string" ? item.id : `#${i}`);

/** How one list differs: ids missing, added or changed, and whether the order changed. */
export function compareList(before, after) {
  const a = new Map(before.map((x, i) => [idOf(x, i), canonical(x)]));
  const b = new Map(after.map((x, i) => [idOf(x, i), canonical(x)]));
  const missing = [...a.keys()].filter((k) => !b.has(k));
  const added = [...b.keys()].filter((k) => !a.has(k));
  const changed = [...a.keys()].filter((k) => b.has(k) && a.get(k) !== b.get(k));
  const reordered = !missing.length && !added.length && [...a.keys()].join("\n") !== [...b.keys()].join("\n");
  return { before: before.length, after: after.length, missing, added, changed, reordered, same: !missing.length && !added.length && !changed.length && !reordered };
}

/**
 * Compares two saved workspaces part by part. `same` is true only when every working part, and the store version,
 * are unchanged.
 */
export function compareWorkspaces(beforeSaved, afterSaved) {
  const before = workingWorkspace(beforeSaved);
  const after = workingWorkspace(afterSaved);
  const parts = Object.fromEntries(WORKING_PARTS.map((p) => [p, compareList(before[p], after[p])]));
  const storeVersion = { before: before.storeVersion, after: after.storeVersion, same: before.storeVersion === after.storeVersion };
  return { parts, storeVersion, same: storeVersion.same && WORKING_PARTS.every((p) => parts[p].same) };
}

/** One part's difference, in words. */
export function describePart(part, x) {
  if (x.same) return `${part} ${x.after} same`;
  const why = [x.missing.length && `missing ${x.missing.join(", ")}`, x.added.length && `added ${x.added.join(", ")}`, x.changed.length && `changed ${x.changed.join(", ")}`, x.reordered && "reordered"].filter(Boolean).join("; ");
  return `${part} ${x.before}->${x.after} DIFFERENT (${why})`;
}

/** One line per part, for a check's detail. */
export function describeComparison(c) {
  const bits = WORKING_PARTS.map((p) => describePart(p, c.parts[p]));
  if (!c.storeVersion.same) bits.push(`store version ${c.storeVersion.before}->${c.storeVersion.after}`);
  return bits.join(" | ");
}

/** The checks one stage of the run records: one per working part, so a lost holding fails even when versions survive. */
export function stageChecks(stage, beforeSaved, afterSaved) {
  let c;
  try {
    c = compareWorkspaces(beforeSaved, afterSaved);
  } catch (err) {
    return [{ name: `${stage}: saved workspace readable`, pass: false, detail: err.message }];
  }
  return [
    ...WORKING_PARTS.map((p) => ({ name: `${stage}: ${p === "snapshots" ? "approved versions" : p} unchanged`, pass: c.parts[p].same, detail: describePart(p, c.parts[p]) })),
    { name: `${stage}: store version unchanged`, pass: c.storeVersion.same, detail: `${c.storeVersion.before}->${c.storeVersion.after}` },
  ];
}
