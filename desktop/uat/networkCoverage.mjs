// Private UAT 0.1.3 -> 0.1.4 (#119): reads the network sampler's CSV (desktop/uat/net-sampler.ps1) and says what it
// can and can't show. Pure functions: tests/uatHarness.test.ts drives them directly.
//
// The sampler writes a heartbeat row on every pass, whether or not Stratovell has a connection, and one row per
// Stratovell TCP connection. So a quiet log only means "no connection" where heartbeats prove the sampler was
// looking. A heartbeat is written only after a successful query (one that found no connection counts); a failed
// query writes an error row instead. This reports:
//   - an early exit: the sampler ended before the run asked it to stop;
//   - failed queries: each one is missing coverage, and fails the coverage check;
//   - a tested phase with no successful sample at all, however short;
//   - missing coverage: a stretch of a tested phase with no heartbeat for longer than maxGapMs;
//   - every external TCP connection seen: a remote address that is neither loopback nor unspecified, in any
//     state other than Listen.

export const CSV_HEADER = "time,kind,pid,local,localPort,remote,remotePort,state";

const ms = (t) => (typeof t === "number" ? t : Date.parse(t));

export function parseSamples(csv) {
  const lines = String(csv ?? "").replace(/^﻿/, "").split(/\r?\n/).filter(Boolean);
  const header = lines.shift();
  if (header !== CSV_HEADER) return { ok: false, error: `unexpected header: ${header ?? "(empty)"}`, heartbeats: [], connections: [], errors: [] };
  const heartbeats = [];
  const connections = [];
  const errors = [];
  for (const line of lines) {
    const [time, kind, pid, local, localPort, remote, remotePort, state] = line.split(",");
    const at = ms(time);
    if (!Number.isFinite(at)) continue;
    if (kind === "heartbeat") heartbeats.push(at);
    else if (kind === "tcp") connections.push({ at, pid: Number(pid), local, localPort: Number(localPort), remote, remotePort: Number(remotePort), state });
    else if (kind === "error") errors.push({ at, detail: state ?? "" });
  }
  heartbeats.sort((a, b) => a - b);
  return { ok: true, heartbeats, connections, errors };
}

/** Loopback (127.0.0.0/8, ::1, IPv4-mapped loopback) or unspecified (0.0.0.0, ::, empty). */
export function isLocalAddress(addr) {
  const a = String(addr ?? "").trim().toLowerCase();
  return a === "" || a === "0.0.0.0" || a === "::" || a === "::1" || /^127\./.test(a) || /^::ffff:127\./.test(a);
}

/** Stretches of a phase with no heartbeat for longer than maxGapMs (from the phase's start to its end). */
export function coverageGaps(heartbeats, phase, maxGapMs) {
  const start = ms(phase.start);
  const end = ms(phase.end);
  const inside = heartbeats.filter((t) => t >= start && t <= end);
  const points = [start, ...inside, end];
  const gaps = [];
  for (let i = 1; i < points.length; i++) if (points[i] - points[i - 1] > maxGapMs) gaps.push({ phase: phase.name, from: new Date(points[i - 1]).toISOString(), to: new Date(points[i]).toISOString(), ms: points[i] - points[i - 1] });
  return gaps;
}

/**
 * csv: the sampler's file. phases: [{ name, start, end }] for the tested phases that ran.
 * sampler: { exitedAt, exitCode, stopRequestedAt } (times as ms or ISO; exitedAt null while it runs).
 */
export function analyzeSamples({ csv, phases, sampler, maxGapMs = 5_000 }) {
  const parsed = parseSamples(csv);
  const exitedAt = sampler?.exitedAt == null ? null : ms(sampler.exitedAt);
  const stopAt = sampler?.stopRequestedAt == null ? null : ms(sampler.stopRequestedAt);
  const earlyExit = exitedAt !== null && (stopAt === null || exitedAt < stopAt) ? { at: new Date(exitedAt).toISOString(), code: sampler.exitCode ?? null } : null;
  const gaps = phases.filter((p) => p.start != null && p.end != null).flatMap((p) => coverageGaps(parsed.heartbeats, p, maxGapMs));
  const tested = phases.filter((p) => p.start != null && p.end != null);
  const phasesWithoutSamples = tested.filter((p) => !parsed.heartbeats.some((t) => t >= ms(p.start) && t <= ms(p.end))).map((p) => p.name);
  const failedQueries = parsed.errors;
  const external = parsed.connections.filter((c) => !isLocalAddress(c.remote) && c.state !== "Listen");
  const coverageComplete = parsed.ok && !earlyExit && gaps.length === 0 && failedQueries.length === 0 && phasesWithoutSamples.length === 0;
  const problems = [
    earlyExit && `the sampler exited early at ${earlyExit.at} (code ${earlyExit.code})`,
    failedQueries.length && `${failedQueries.length} failed network quer${failedQueries.length === 1 ? "y" : "ies"} (first at ${new Date(failedQueries[0].at).toISOString()}: ${failedQueries[0].detail})`,
    phasesWithoutSamples.length && `${phasesWithoutSamples.map((n) => `${n} had no successful sample`).join("; ")}`,
    gaps.length && `${gaps.length} gap(s) longer than ${maxGapMs / 1000} s in ${[...new Set(gaps.map((g) => g.phase))].join(", ")}`,
  ].filter(Boolean);
  const seen = external.length ? `yes: ${[...new Set(external.map((c) => `${c.remote}:${c.remotePort} (${c.state}, pid ${c.pid})`))].slice(0, 10).join("; ")}` : "none";
  const statement = !parsed.ok
    ? `The network samples couldn't be read (${parsed.error}).`
    : `External TCP connections observed during sampling: ${seen} (${parsed.heartbeats.length} sampler passes, ${parsed.connections.length} connection rows).` +
      (coverageComplete ? " Coverage was complete for every tested phase." : ` Coverage was INCOMPLETE: ${problems.join("; ")}, so "none" covers only the sampled periods.`);
  return { readable: parsed.ok, heartbeats: parsed.heartbeats.length, connectionRows: parsed.connections.length, samplerErrors: parsed.errors, failedQueries, phasesWithoutSamples, earlyExit, gaps, external, externalObserved: external.length > 0, coverageComplete, problems: parsed.ok ? problems : [parsed.error], statement };
}

/** The checks the run records from an analysis (pass null: a note, not a check). */
export function coverageChecks(a) {
  return [
    { name: "network sampler ran until asked to stop", pass: !a.earlyExit, detail: a.earlyExit ? JSON.stringify(a.earlyExit) : "" },
    // Complete coverage: readable samples, no early exit, no failed query, a successful sample in every tested phase
    // and no gap. A successful query that found no connection is a valid sample.
    { name: "network sampling covered every tested phase", pass: a.coverageComplete, detail: a.problems.join("; ") },
    { name: "no external TCP connection observed while sampling", pass: a.readable && !a.externalObserved, detail: a.statement },
  ];
}
