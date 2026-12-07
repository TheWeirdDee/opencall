import type { Metadata, Viewport } from "next";
import { Inter, Inter_Tight, JetBrains_Mono } from "next/font/google";
import { SmoothScroll } from "@/components/smooth-scroll";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/meta";
import "./globals.css";

const display = Inter_Tight({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-display-face", display: "swap" });
const sans = Inter({ subsets: ["latin"], variable: "--font-sans-face", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono-face", display: "swap" });

const site = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
const title = "OpenCall: prediction markets your community asks for";

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: title, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: ["prediction markets", "Solana", "PREDICT", "community", "devnet", "pm-AMM", "commitment vault"],
  alternates: { canonical: "/" },
  openGraph: { siteName: SITE_NAME, type: "website", title, description: SITE_DESCRIPTION, url: "/" },
  twitter: { card: "summary_large_image", title, description: SITE_DESCRIPTION },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = { themeColor: "#111110", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        <SmoothScroll />
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-lime focus:px-4 focus:py-2 focus:text-lime-ink">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
