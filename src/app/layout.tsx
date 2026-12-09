import type { Metadata } from "next";
import { Cormorant_Garamond, Ma_Shan_Zheng, Manrope } from "next/font/google";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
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

export const metadata: Metadata = {
  title: {
    default: "Yunhai 云海 · Donghua schedule & guide",
    template: "%s · Yunhai 云海",
  },
  description:
    "Track new donghua episodes, weekly airing schedules and watch Chinese anime episodes right here.",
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
