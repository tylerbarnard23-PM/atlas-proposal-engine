# Live OpenFIGI validation, 15 December 2026

Launch requirement 2: test OpenFIGI's live, unauthenticated mapping API with real public securities, and enable identifier-only mapping only if it is reliable and fast enough. The decision and its consumers are in [LAUNCH_CONFIGURATION.md](../../roadmap/LAUNCH_CONFIGURATION.md).

## What was sent

- Only identifiers: tickers (with `exchCode: "US"`), ISINs, CUSIPs and one FIGI. No client, account, value or note.
- No API key, account, email address or subscription.
- The Okafor holdings (a fictional household holding real public securities: AAPL, NVDA, MSFT, VTI, VXUS, AGG), the fictional security ZZQT and the bond CUSIP printed on the fictional statement (64990FAB1).
- New-investment candidates: VEA, BND, SCHD, JNJ, KO, GOOGL, SPY, BRK.B and BRK/B, four ISINs, one CUSIP and Apple's FIGI.

OpenFIGI's descriptive fields (name, ticker, security type) were read in memory only, to check that each answer was the expected instrument. The results files hold identifiers (FIGIs), timings, HTTP statuses, rate-limit header values and pass or fail.

## Files

| File | What it is |
|---|---|
| `probe.test.ts.txt` | The probe. Not part of the suite. `run-probe.sh` copies it into `tests/`, runs it once with `OPENFIGI_PROBE=1` and removes it |
| `run-probe.sh` | Runs the probe from the release worktree |
| `probe-results-before.json` | First run, 14:29 UTC, before the corrections |
| `probe-results.json` | Final run, 14:47 UTC, after the corrections, including the end-to-end resolver passes |

## Results

| Check | Before corrections | After corrections |
|---|---|---|
| HTTP | 9 requests, all 200 | 9 requests, all 200 (adapter rounds) |
| Response time per request | 132 to 487 ms, median 143 ms | 127 to 225 ms, median 136 ms |
| Okafor tickers (6) and candidate tickers (7) | All mapped to the expected instrument | Same |
| FIGI BBG000B9XRY4 | Apple, the same composite FIGI as AAPL | Same |
| BRK.B | Not found (OpenFIGI writes BRK/B) | Mapped to BBG000DWG505, the same as BRK/B |
| Fictional ZZQT | Not found | Not found |
| Bond CUSIP 64990FAB1 | "Couldn't be checked" (OpenFIGI: "Invalid idValue format.") | Not found |
| ISINs and CUSIPs | Ambiguous: several listings, no FIGI kept | Same, by design (below) |
| Three rounds | Identical answers | Identical answers |
| Rate limit | `ratelimit-limit: 25` per 60 s; remaining decremented by one a request | Same |

### End to end: Claude's `resolve_security` path, identifier-only

`candidateResolverFor({})` (the launch default: no SEC, 24-hour cache), one identifier at a time, two passes over all 23 identifiers:

- **First pass:** 22 requests in 50.6 s, about 2.3 s per candidate because requests are spaced 2.4 s apart. The probe's own adapter rounds had already used 9 of the minute's 25 requests, so the 17th request of this pass received **429**. That candidate (ISIN US0378331005) was reported as "couldn't be checked", never as not found. Tickers resolved; ZZQT and the bond CUSIP were not found; ISINs and CUSIPs were ambiguous.
- **Second pass:** 1 request in 2.4 s. Every definitive answer came from the cache. The one "couldn't be checked" answer had not been cached, so it was asked again, and it recovered (ambiguous, like the other ISINs).

## Assessment

- **Reliable and fast enough for candidates by ticker.** Every ticker mapped to the right instrument, answers were stable, and a single lookup takes about 140 ms. A burst is spaced at 2.4 s a request, within the published 25 a minute.
- **ISINs and CUSIPs don't identify a single listing** without an exchange. The existing rule (more than one composite FIGI is ambiguous, nothing kept) is kept; it is not relaxed. The candidate is refused and Claude is told to use the ticker.
- **Failures are recoverable.** A 429, timeout or error is "couldn't be checked", is never cached, and the next lookup tries again.
- **Holdings classification is not possible from OpenFIGI alone**, since only identifiers may be kept (L3). The holdings lookup stays off for launch.
- **Request limit not deliberately exceeded beyond the one 429 above.** It arose from two independent clients in one test process. In the product, one client per server process holds the 2.4 s spacing and the cache.

Decision: identifier-only mapping is enabled by default for candidates. SEC EDGAR is never asked unless an environment explicitly sets `STRATOVELL_SECURITY_DATA=live`.
