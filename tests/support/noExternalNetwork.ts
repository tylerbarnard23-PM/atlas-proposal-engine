// Launch configuration (docs/roadmap/LAUNCH_CONFIGURATION.md): public security data defaults to live, identifier-only
// OpenFIGI. No test may reach a public host, so every test file starts with a fetch that refuses anything but a
// loopback or *.localhost address. A test that stubs fetch replaces this guard, and unstubbing restores it. The
// manual live probe (docs/evidence/openfigi-live-2026-12-15/run-probe.sh) sets OPENFIGI_PROBE=1 to go without it.
const real = globalThis.fetch;
if (process.env.OPENFIGI_PROBE !== "1" && typeof real === "function") {
  const local = (host: string) => host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".invalid");
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    if (!local(url.hostname)) throw new Error(`Test tried to reach ${url.hostname}: tests never use the network.`);
    return real(input, init);
  }) as typeof fetch;
}
