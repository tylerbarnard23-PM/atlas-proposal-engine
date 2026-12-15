import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Dates render in the machine's time zone; pin it so local runs match CI.
    // Public security data defaults to live identifier-only OpenFIGI (docs/roadmap/LAUNCH_CONFIGURATION.md); tests
    // never reach the network, so it is off unless a test sets a mode or passes its own network.
    env: { TZ: "UTC", STRATOVELL_SECURITY_DATA: "off" },
    setupFiles: ["tests/support/noExternalNetwork.ts"],
  },
});
