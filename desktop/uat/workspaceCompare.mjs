// Private UAT 0.1.3 -> 0.1.4 (#119): compares the full saved workspace between stages of the upgrade run.
// Pure functions (no Electron, no Windows): tests/uatHarness.test.ts drives them directly.
//
// Every part of the saved state is compared (client, firm, accounts, holdings, recommendations, the working draft
// and its scope, alternatives, approved versions, history and everything else the app saves), plus the store
// version. Each part gets its own check, so a kept approved version can never hide a lost, changed or duplicated
// holding, or a cleared draft scope. Lists are compared item by item and as a whole: a duplicated id fails.

/** Parts the run names in its report; every other saved part is compared too. */
export const WORKING_PARTS = ["accounts", "holdings", "recommendations", "snapshots", "workingDraft"];

/** Keys sorted at every level, so two equal records compare equal whatever order their keys were written in. */
export const canonical = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));

/** The saved workspace record ({"state": …, "version": n}, as text or parsed). Throws when it isn't one. */
export function savedRecord(saved) {
  let record;
  try {
    record = typeof saved === "string" ? JSON.parse(saved) : saved;
  } catch (err) {
    throw new Error(`not a saved workspace record (${err.message})`);
  }
  if (!record || typeof record !== "object" || !record.state || typeof record.state !== "object" || Array.isArray(record.state) || typeof record.version !== "number") throw new Error("not a saved workspace record");
  return record;
}

/** The working parts of a saved workspace, for callers that only need those. */
export function workingWorkspace(saved) {
  const record = savedRecord(saved);
  const out = { storeVersion: record.version };
  for (const part of WORKING_PARTS) out[part] = record.state[part];
  return out;
}

const idOf = (item, i) => (item && typeof item === "object" && typeof item.id === "string" ? item.id : `#${i}`);
const duplicates = (ids) => [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];

/** How one list differs: ids missing, added, changed or duplicated, and whether the order changed. */
export function compareList(before, after) {
  const beforeIds = before.map(idOf);
  const afterIds = after.map(idOf);
  const a = new Map(before.map((x, i) => [beforeIds[i], canonical(x)]));
  const b = new Map(after.map((x, i) => [afterIds[i], canonical(x)]));
  const missing = [...a.keys()].filter((k) => !b.has(k));
  const added = [...b.keys()].filter((k) => !a.has(k));
  const changed = [...a.keys()].filter((k) => b.has(k) && a.get(k) !== b.get(k));
  const duplicated = duplicates(afterIds).filter((id) => !duplicates(beforeIds).includes(id));
  const reordered = !missing.length && !added.length && !duplicated.length && beforeIds.join("\n") !== afterIds.join("\n");
  // The whole list, item by item in order, is the final word: nothing above may excuse a difference.
  const same = canonical(before) === canonical(after);
  return { kind: "list", before: before.length, after: after.length, missing, added, changed, duplicated, reordered, same };
}

/** The paths (a.b[2].c) at which two values differ, at most `limit` of them. */
export function differingPaths(before, after, prefix = "", limit = 5, out = []) {
  if (out.length >= limit || canonical(before) === canonical(after)) return out;
  const bothObjects = before && after && typeof before === "object" && typeof after === "object" && Array.isArray(before) === Array.isArray(after);
  if (!bothObjects) {
    out.push(prefix || "(value)");
    return out;
  }
  if (Array.isArray(before) && before.length !== after.length) {
    out.push(`${prefix} (length ${before.length}->${after.length})`);
    return out;
  }
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  for (const k of keys) {
    const p = Array.isArray(before) ? `${prefix}[${k}]` : prefix ? `${prefix}.${k}` : k;
    if (!(k in before) || !(k in after)) {
      if (out.length < limit) out.push(`${p} (${k in before ? "removed" : "added"})`);
    } else differingPaths(before[k], after[k], p, limit, out);
    if (out.length >= limit) break;
  }
  return out;
}

/** How one part of the saved state differs (any JSON value; absent parts are undefined). */
export function comparePart(name, before, after) {
  if (before === undefined || after === undefined) return { kind: "presence", present: { before: before !== undefined, after: after !== undefined }, same: before === undefined && after === undefined };
  if (Array.isArray(before) && Array.isArray(after)) return compareList(before, after);
  const same = canonical(before) === canonical(after);
  return { kind: "value", same, paths: same ? [] : differingPaths(before, after, name) };
}

/**
 * Compares two saved workspaces, every part of their state. `same` is true only when every part, and the store
 * version, are unchanged.
 */
export function compareWorkspaces(beforeSaved, afterSaved) {
  const before = savedRecord(beforeSaved);
  const after = savedRecord(afterSaved);
  const names = [...new Set([...Object.keys(before.state), ...Object.keys(after.state)])].sort();
  const parts = Object.fromEntries(names.map((n) => [n, comparePart(n, before.state[n], after.state[n])]));
  const storeVersion = { before: before.version, after: after.version, same: before.version === after.version };
  return { parts, storeVersion, same: storeVersion.same && names.every((n) => parts[n].same) };
}

/** One part's difference, in words. */
export function describePart(part, x) {
  if (x.kind === "presence") return x.same ? `${part} absent in both` : `${part} ${x.present.before ? "removed" : "added"}`;
  if (x.kind === "value") return x.same ? `${part} same` : `${part} DIFFERENT at ${x.paths.join(", ")}`;
  if (x.same) return `${part} ${x.after} same`;
  const why = [
    x.missing.length && `missing ${x.missing.join(", ")}`,
    x.added.length && `added ${x.added.join(", ")}`,
    x.duplicated.length && `duplicated ${x.duplicated.join(", ")}`,
    x.changed.length && `changed ${x.changed.join(", ")}`,
    x.reordered && "reordered",
  ].filter(Boolean);
  return `${part} ${x.before}->${x.after} DIFFERENT (${why.join("; ") || "items differ"})`;
}

/** One line per differing part, for a check's detail. */
export function describeComparison(c) {
  const bits = Object.entries(c.parts)
    .filter(([, x]) => !x.same)
    .map(([p, x]) => describePart(p, x));
  if (!c.storeVersion.same) bits.push(`store version ${c.storeVersion.before}->${c.storeVersion.after}`);
  return bits.join(" | ") || "every part unchanged";
}

/** The checks one stage of the run records: one per saved part (sorted by name), then the store version. */
export function stageChecks(stage, beforeSaved, afterSaved) {
  let c;
  try {
    c = compareWorkspaces(beforeSaved, afterSaved);
  } catch (err) {
    return [{ name: `${stage}: saved workspace readable`, pass: false, detail: err.message }];
  }
  return [
    ...Object.entries(c.parts).map(([p, x]) => ({ name: `${stage}: ${p} unchanged`, pass: x.same, detail: describePart(p, x) })),
    { name: `${stage}: store version unchanged`, pass: c.storeVersion.same, detail: `${c.storeVersion.before}->${c.storeVersion.after}` },
  ];
}
