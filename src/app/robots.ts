import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/me", "/login", "/api/", "/auth/", "/missing"],
    },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
