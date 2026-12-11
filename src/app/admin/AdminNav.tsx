"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin", label: "Overview", glyph: "总" },
  { href: "/admin/servers", label: "Servers", glyph: "源" },
  { href: "/admin/coverage", label: "Coverage", glyph: "集" },
  { href: "/admin/import", label: "Import", glyph: "引" },
  { href: "/admin/model", label: "Shows", glyph: "季" },
  { href: "/admin/users", label: "Users", glyph: "人" },
];

export function AdminNav() {
  const path = usePathname();
  const active = (href: string) =>
    href === "/admin"
      ? path === "/admin" || path.startsWith("/admin/show")
      : path.startsWith(href);
  return (
    <nav aria-label="Admin sections" className="flex flex-wrap gap-1.5">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={active(t.href) ? "page" : undefined}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
            active(t.href)
              ? "bg-jade text-ink"
              : "border border-white/10 text-mist/70 hover:border-jade/50 hover:text-white"
          }`}
        >
          <span className="font-brush text-base leading-none">{t.glyph}</span>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
