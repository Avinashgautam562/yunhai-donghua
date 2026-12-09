import Link from "next/link";
import { Logo } from "./Header";

export function Footer() {
  return (
    <footer className="relative mt-24 overflow-hidden">
      <Mountains className="absolute inset-x-0 bottom-0 h-40 w-full" />
      <div className="relative mx-auto max-w-[1320px] px-4 pb-10 pt-16 sm:px-6">
        <div className="glass flex flex-col gap-6 rounded-2xl p-6 md:flex-row md:items-center md:justify-between">
          <div className="space-y-3">
            <Logo />
            <p className="max-w-xl text-sm text-mist/60">
              Show information and airing times come from{" "}
              <a
                className="text-jade hover:underline"
                href="https://anilist.co"
                target="_blank"
                rel="noreferrer"
              >
                AniList
              </a>
              . Episodes play from official channels and sources Yunhai is
              licensed to use. Every episode plays right here on Yunhai.
            </p>
            <p className="flex gap-4 text-xs text-mist/50">
              <Link href="/privacy" className="hover:text-jade">
                Privacy Policy
              </Link>
              <Link href="/terms" className="hover:text-jade">
                Terms of Use
              </Link>
            </p>
          </div>
          <p className="font-brush text-3xl text-gold/70 md:vertical md:text-2xl">
            踏云而行
          </p>
        </div>
      </div>
    </footer>
  );
}

export function Mountains({ className = "" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 1440 220"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id="m1" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1a2a3a" stopOpacity=".55" />
          <stop offset="1" stopColor="#07090f" stopOpacity="1" />
        </linearGradient>
        <linearGradient id="m2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#12302b" stopOpacity=".6" />
          <stop offset="1" stopColor="#07090f" />
        </linearGradient>
      </defs>
      <path
        fill="url(#m1)"
        d="M0 150 L80 120 L150 140 L240 70 L300 110 L370 60 L430 105 L520 40 L600 115 L690 90 L760 130 L860 55 L940 100 L1010 80 L1100 130 L1180 65 L1260 110 L1340 85 L1440 120 V220 H0Z"
      />
      <path
        fill="url(#m2)"
        d="M0 190 L110 150 L200 175 L310 120 L420 170 L520 140 L640 180 L760 130 L880 175 L990 145 L1110 185 L1230 140 L1340 170 L1440 150 V220 H0Z"
      />
    </svg>
  );
}
