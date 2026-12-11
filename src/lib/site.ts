import type { Metadata } from "next";

/** The public address of the site, from NEXT_PUBLIC_SITE_URL (no trailing slash). */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"
).replace(/\/$/, "");

export const SITE_NAME = "Yunhai 云海";
export const DEFAULT_TITLE = "Yunhai 云海 · Donghua schedule & guide";

/** Absolute URL for a path on this site. */
export const absoluteUrl = (path: string) =>
  `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;

/**
 * Metadata for one page: title, description, canonical URL, Open Graph and Twitter card.
 * Next.js replaces (not merges) openGraph/twitter from parent layouts, so every page builds the full set here.
 */
export function pageMeta({
  title,
  description,
  path,
  image,
  imageAlt,
  type = "website",
}: {
  title?: string;
  description: string;
  path: string;
  image?: string | null;
  imageAlt?: string;
  type?: "website" | "video.tv_show" | "video.episode";
}): Metadata {
  const images = image ? [{ url: image, alt: imageAlt ?? title ?? SITE_NAME }] : undefined;
  const fullTitle = title ? `${title} · ${SITE_NAME}` : DEFAULT_TITLE;
  return {
    ...(title ? { title } : {}),
    description,
    alternates: { canonical: path },
    openGraph: {
      title: fullTitle,
      description,
      url: path,
      siteName: SITE_NAME,
      type,
      ...(images ? { images } : {}),
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title: fullTitle,
      description,
      ...(image ? { images: [image] } : {}),
    },
  };
}

/** Trim text for a meta description (about 160 characters, cut at a word). */
export function metaDescription(text: string, max = 160) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 80 ? cut.lastIndexOf(" ") : cut.length)}…`;
}
