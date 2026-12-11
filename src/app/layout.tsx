import type { Metadata } from "next";
import { Cormorant_Garamond, Ma_Shan_Zheng, Manrope } from "next/font/google";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { DEFAULT_TITLE, SITE_NAME, SITE_URL } from "@/lib/site";
import "./globals.css";

const display = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});
const sans = Manrope({ variable: "--font-manrope", subsets: ["latin"] });
const brush = Ma_Shan_Zheng({
  variable: "--font-brush-cn",
  weight: "400",
  subsets: ["latin"],
  preload: false,
});

const DESCRIPTION =
  "Donghua (Chinese anime) airing schedules, show guides and official free episodes from the studios' own YouTube channels.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: DEFAULT_TITLE,
    template: "%s · Yunhai 云海",
  },
  description: DESCRIPTION,
  // defaults for pages without their own; canonical URLs are set per page (a layout one would leak to every page)
  openGraph: {
    siteName: SITE_NAME,
    type: "website",
    title: DEFAULT_TITLE,
    description: DESCRIPTION,
  },
  twitter: {
    card: "summary",
    title: DEFAULT_TITLE,
    description: DESCRIPTION,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${display.variable} ${sans.variable} ${brush.variable} antialiased`}
    >
      <body className="min-h-screen flex flex-col">
        <div className="sky" aria-hidden />
        <div className="grain" aria-hidden />
        <Header />
        <div className="flex-1">{children}</div>
        <Footer />
      </body>
    </html>
  );
}
