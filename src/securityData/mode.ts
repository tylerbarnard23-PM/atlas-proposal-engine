// Launch configuration (docs/roadmap/LAUNCH_CONFIGURATION.md). Server only.
//   identifiers (the default, also when unset): candidates are resolved by OpenFIGI's keyless API, identifiers only;
//     SEC EDGAR is never asked and the holdings lookup is off.
//   live: SEC EDGAR (only with a configured contact) and OpenFIGI, for candidates and the holdings lookup.
//   recorded: the committed synthetic responses; no request leaves the server.
//   off, or any other value: no public security data at all.

export type SecurityDataMode = "identifiers" | "live" | "recorded" | "off";

export function securityDataMode(env: Record<string, string | undefined>): SecurityDataMode {
  const v = env.STRATOVELL_SECURITY_DATA;
  if (v === undefined || v === "" || v === "identifiers") return "identifiers";
  return v === "live" || v === "recorded" || v === "off" ? v : "off";
}

/** Whether Portfolio › Exposure looks up holdings. OpenFIGI alone gives identifiers, not classifications. */
export const holdingsLookupAvailable = (env: Record<string, string | undefined>): boolean => {
  const m = securityDataMode(env);
  return m === "live" || m === "recorded";
};
