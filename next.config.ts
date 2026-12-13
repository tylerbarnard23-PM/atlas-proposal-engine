import { legacyRedirects } from "./src/lib/legacyRoutes";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["puppeteer-core", "@sparticuz/chromium-min", "@napi-rs/keyring"],
  experimental: {
    serverActions: { bodySizeLimit: "25mb" },
  },
  typescript: { ignoreBuildErrors: false },
  // Task 3: the pages the four engagement stages replace keep their addresses (src/lib/legacyRoutes.ts). The query is
  // passed through untouched and the browser keeps the #anchor. #123's Use in Claude addresses are in the same map.
  async redirects() {
    return legacyRedirects();
  },
};

export default nextConfig;
