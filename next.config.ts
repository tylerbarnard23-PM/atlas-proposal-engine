import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["puppeteer-core", "@sparticuz/chromium-min", "@napi-rs/keyring"],
  experimental: {
    serverActions: { bodySizeLimit: "25mb" },
  },
  typescript: { ignoreBuildErrors: false },
  // #123: Use in Claude now lives on Stratovell AI. Earlier links keep working: the setup page opens Stratovell AI (its
  // query, such as a suggested ?q=, is passed along), and a share's update page opens that share's update in place.
  async redirects() {
    return [
      { source: "/use-in-claude", destination: "/copilot", permanent: false },
      { source: "/use-in-claude/share", destination: "/copilot?update=1", permanent: false },
    ];
  },
};

export default nextConfig;
