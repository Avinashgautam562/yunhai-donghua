import Link from "next/link";
import { SearchBox } from "./SearchBox";
import { MobileMenu } from "./MobileMenu";
import { Suspense } from "react";
import { AccountButton, AccountButtonFallback } from "./account";
import { HeaderBell } from "./HeaderBell";
import { AuthSync } from "./AuthSync";

const NAV = [
  { href: "/", label: "Home", glyph: "家" },
  { href: "/#new", label: "New", glyph: "新" },
  { href: "/#schedule", label: "Schedule", glyph: "期" },
  { href: "/#rankings", label: "Rankings", glyph: "榜" },
  { href: "/search", label: "Browse", glyph: "寻" },
];
const MOBILE_NAV = [...NAV, { href: "/me", label: "My List", glyph: "藏" }];

export function Logo() {
  return (
    <Link href="/" className="group flex items-center gap-3">
      <span className="seal h-10 w-10 text-[22px] leading-none transition-transform group-hover:rotate-0">
        云海
      </span>
      <span className="leading-none">
        <span className="block font-display text-[22px] font-bold tracking-[0.2em] text-white">
          YUNHAI
        </span>
        <span className="block text-[10px] uppercase tracking-[0.32em] text-gold/80">
          donghua guide
        </span>
      </span>
    </Link>
  );
}

export function Header() {
  return (
    <header className="sticky top-0 z-40 px-3 pt-3 sm:px-6">
      <div className="glass-strong relative mx-auto flex max-w-[1320px] items-center gap-3 rounded-2xl px-3 py-2.5 sm:gap-6 sm:px-4">
        <Logo />
        <nav className="hidden items-center gap-1 lg:flex">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className="rounded-lg px-3 py-2 text-sm font-medium text-mist/80 transition hover:bg-white/5 hover:text-white"
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto hidden w-full max-w-xs sm:block">
          <SearchBox />
        </div>
        <div className="ml-auto flex items-center gap-2 sm:ml-0">
          <AuthSync />
          <HeaderBell />
          <Suspense fallback={<AccountButtonFallback />}>
            <AccountButton />
          </Suspense>
          <MobileMenu items={MOBILE_NAV} search={<SearchBox />} />
        </div>
      </div>
    </header>
  );
}
