import type { MetadataRoute } from "next";
import { publicOrigin } from "@/domain/publicSite";

// #123: only the public introduction is listed.
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: new URL("/", publicOrigin()).href, changeFrequency: "monthly", priority: 1 }];
}
