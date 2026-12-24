import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The rollback rehearsal (README.md): each step is a Vitest file run against one build's own source. Run from that
// build's checkout: npx vitest run --config docs/evidence/rc-rollback-2026-12-24/scripts/vitest.rehearsal.config.mts <step>
// RB_OUT names the directory the steps share; fictional data only, nothing leaves the machine.
const root = fileURLToPath(new URL("../../../../", import.meta.url));
export default defineConfig({
  root,
  resolve: { alias: { "@": `${root}src` } },
  test: {
    include: ["docs/evidence/rc-rollback-2026-12-24/scripts/*.rehearsal.ts"],
    environment: "node",
    env: { TZ: "UTC", STRATOVELL_SECURITY_DATA: "off" },
    setupFiles: ["tests/support/noExternalNetwork.ts"],
  },
});
