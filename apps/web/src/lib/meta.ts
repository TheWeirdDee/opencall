import type { Metadata } from "next";

export const SITE_NAME = "OpenCall";
export const SITE_DESCRIPTION =
  "Collect market requests, let members commit opening liquidity, and turn eligible campaigns into tradeable markets on Solana.";

/** Title, description, canonical URL, Open Graph and Twitter tags for one page. */
export function pageMeta(title: string, description: string, path?: string, options: { index?: boolean } = {}): Metadata {
  return {
    title,
    description,
    ...(path ? { alternates: { canonical: path } } : {}),
    ...(options.index === false ? { robots: { index: false, follow: true } } : {}),
    openGraph: { title: `${title} · ${SITE_NAME}`, description, siteName: SITE_NAME, type: "website", ...(path ? { url: path } : {}) },
    twitter: { card: "summary_large_image", title: `${title} · ${SITE_NAME}`, description },
  };
}
