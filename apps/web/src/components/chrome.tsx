// Marketing header and footer: server components, keyboard-operable without JavaScript.
import Link from "next/link";
import { Mark, Menu } from "./icons";

export const REPOSITORY = "https://github.com/TheWeirdDee/opencall";

const nav = [
  { href: "/devnet/explore", label: "Explore" },
  { href: "/devnet/try", label: "Try devnet" },
  { href: "/devnet/evidence", label: "Evidence" },
  { href: "/#how", label: "How it works" },
  { href: "/docs", label: "Docs" },
  { href: "/status", label: "Status" },
];

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5 text-ink" aria-label="OpenCall home">
      <Mark size={26} />
      <span className="font-display text-2xl leading-none tracking-tight">OpenCall</span>
    </Link>
  );
}

export function MarketingHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas/95 backdrop-blur"
    >
      <div className="relative mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
      <Logo />
      <nav aria-label="Main" className="hidden items-center gap-5 text-sm text-muted lg:flex">
        {nav.map((item) => (
          <Link key={item.href} href={item.href} className="hover:text-ink">
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="hidden lg:block">
        <Link href="/devnet/app/new" className="inline-flex min-h-11 items-center rounded-md bg-ink px-5 text-sm font-medium text-canvas hover:bg-lime">
          Create a community
        </Link>
      </div>
      <details className="group lg:hidden">
        <summary className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center rounded-md border border-line text-ink [&::-webkit-details-marker]:hidden">
          <Menu />
          <span className="sr-only">Menu</span>
        </summary>
        <nav aria-label="Main" className="absolute inset-x-4 top-20 grid max-h-[calc(100dvh-6rem)] gap-1 overflow-y-auto rounded-card border border-line bg-panel p-3 shadow-2xl">
          {nav.map((item) => (
            <Link key={item.href} href={item.href} className="rounded-xl px-4 py-3 text-ink hover:bg-raised">
              {item.label}
            </Link>
          ))}
          <Link href="/devnet/app/new" className="mt-1 rounded-xl bg-lime px-4 py-3 font-medium text-lime-ink">
            Create a community
          </Link>
        </nav>
      </details>
      </div>
    </header>
  );
}

export function Footer() {
  const columns = [
    {
      title: "Product",
      links: [
        { href: "/devnet/explore", label: "Explore campaigns" },
        { href: "/devnet/try", label: "Try on devnet" },
        { href: "/devnet/app/new", label: "Create a community" },
        { href: "/devnet/evidence", label: "Public evidence" },
      ],
    },
    {
      title: "Learn",
      links: [
        { href: "/docs", label: "Docs" },
        { href: "/docs/how-it-works", label: "How it works" },
        { href: "/docs/risks", label: "Risks" },
      ],
    },
    {
      title: "Project",
      links: [
        { href: "/status", label: "Status" },
        { href: "/support", label: "Support" },
        { href: "/privacy", label: "Privacy" },
        { href: "/terms", label: "Terms" },
        { href: REPOSITORY, label: "GitHub", external: true },
      ],
    },
  ];
  return (
    <footer className="border-t border-line">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:px-8 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="grid content-start gap-3">
          <Logo />
          <p className="max-w-xs text-sm text-muted">
            Community-requested prediction markets, funded and traded through PREDICT on Solana.
          </p>
          <p className="text-xs text-faint">Devnet uses test tokens with no real value. Mainnet transactions are not enabled.</p>
        </div>
        {columns.map((column) => (
          <nav key={column.title} aria-label={column.title} className="grid content-start gap-2 text-sm">
            <p className="mb-1 text-xs uppercase tracking-wide text-faint">{column.title}</p>
            {column.links.map((link) =>
              "external" in link ? (
                <a key={link.href} href={link.href} className="text-muted hover:text-ink" target="_blank" rel="noopener noreferrer">
                  {link.label}
                </a>
              ) : (
                <Link key={link.href} href={link.href} className="text-muted hover:text-ink">
                  {link.label}
                </Link>
              ),
            )}
          </nav>
        ))}
      </div>
    </footer>
  );
}
