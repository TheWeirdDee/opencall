"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { DOCS } from "@/lib/docs";



export function DocsNav() {
  const pathname = usePathname();
  const link = (href: string, label: string) => {
    const active = pathname === href;
    return (
      <Link
        key={href}
        href={href}
        aria-current={active ? "page" : undefined}
        className={`block whitespace-nowrap rounded-md px-3 py-2 text-sm transition-colors ${active ? "bg-raised text-ink" : "text-muted hover:bg-panel hover:text-ink"}`}
      >
        {label}
      </Link>
    );
  };
  return (
    <>
      <nav aria-label="Docs" className="-mx-5 flex gap-1 overflow-x-auto border-b border-line px-5 pb-3 lg:hidden">
        {DOCS.flatMap((g) => g.items).map((i) => link(i.href, i.label))}
      </nav>
      <nav aria-label="Docs" className="sticky top-6 hidden content-start gap-6 lg:grid">
        {DOCS.map((g) => (
          <div key={g.group} className="grid gap-1">
            <p className="px-3 pb-1 text-xs font-medium uppercase tracking-[0.18em] text-faint">{g.group}</p>
            {g.items.map((i) => link(i.href, i.label))}
          </div>
        ))}
      </nav>
    </>
  );
}
