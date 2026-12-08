"use client";

// Operator workspace frame: sign-in gate, navigation and the current workspace.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode } from "react";
import { type WorkspaceDto } from "@opencall/shared";
import { useWorkspace } from "../community";
import { useWallet } from "../providers";
import { Badge, Button, Empty, ErrorState, LinkButton, Loading, cx } from "../ui";

export function OperatorShell({ slug, children }: { slug: string; children: ReactNode }) {
  const { network, me, setChooserOpen } = useWallet();
  const workspace = useWorkspace(slug);
  const pathname = usePathname();
  if (!me) {
    return <Empty title="Connect the wallet that operates this community." action={<Button onClick={() => setChooserOpen(true)}>Connect wallet</Button>} />;
  }
  if (workspace.isLoading) return <Loading label="Loading community" />;
  if (workspace.error || !workspace.data) return <ErrorState error={workspace.error} retry={() => workspace.refetch()} />;
  const ws = workspace.data;
  if (!ws.role) {
    return <Empty title="This wallet is not an owner or moderator of this community." action={<LinkButton href={`/${network}/c/${ws.slug}`}>View public page</LinkButton>} />;
  }
  const base = `/${network}/app/${ws.slug}`;
  const links = [
    { href: base, label: "Overview" },
    { href: `${base}/requests`, label: "Requests" },
    { href: `${base}/campaigns`, label: "Campaigns" },
    { href: `${base}/resolution`, label: "Resolution" },
    { href: `${base}/analytics`, label: "Analytics" },
    { href: `${base}/settings`, label: "Settings" },
  ];
  return (
    <div className="grid gap-8">
      <div className="grid gap-3 border-b border-line pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-sm text-muted">
            <span className="text-ink">{ws.name}</span>
            <Badge>{ws.role}</Badge>
            {ws.status === "archived" && <Badge tone="amber">Archived</Badge>}
          </p>
          <Link href={`/${network}/c/${ws.slug}`} className="text-sm text-muted underline hover:text-ink">
            Public page
          </Link>
        </div>
        <nav aria-label="Operator sections" className="-mx-1 flex gap-1 overflow-x-auto">
          {links.map((l) => {
            const active = l.href === base ? pathname === base : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={cx("whitespace-nowrap rounded-md px-3 py-2 text-sm", active ? "bg-raised text-ink" : "text-muted hover:text-ink")}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
      </div>
      {children}
    </div>
  );
}

export function useOperatorWorkspace(slug: string): WorkspaceDto | undefined {
  return useWorkspace(slug).data;
}

/* ------------------------------------------------------------ new community */
