import type { MetadataRoute } from "next";
import { publicOrigin } from "@/domain/publicSite";

// #123: crawlers may read the public introduction. App pages show a browser-held workspace and carry noindex
// (src/app/layout.tsx); the API is never crawled.
export default function robots(): MetadataRoute.Robots {
  const origin = publicOrigin();
  return { rules: [{ userAgent: "*", allow: "/", disallow: ["/api/"] }], sitemap: new URL("/sitemap.xml", origin).href };
}
