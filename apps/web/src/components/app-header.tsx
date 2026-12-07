"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { COPY } from "@opencall/shared";
import { get } from "@/lib/api";
import { short } from "@/lib/format";
import { burnerExists } from "@/lib/wallets";
import { Logo } from "./chrome";
import { Bell, Menu } from "./icons";
import { useWallet } from "./providers";
import { Badge, Button, Dialog, Notice, cx } from "./ui";

export function NetworkBanner() {
  const { network } = useWallet();
  return (
    <div className={cx("border-b px-5 py-2 text-center text-xs", network === "devnet" ? "border-amber/30 bg-amber/10 text-amber" : "border-danger/30 bg-danger/10 text-danger")} role="note">
      {network === "devnet" ? COPY.devnetBanner : COPY.mainnetDisabled}
    </div>
  );
}

export function AppHeader() {
  const { network, me } = useWallet();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const unread = useQuery({
    queryKey: ["private", "unread", network, me?.wallet],
    queryFn: () => get<{ unread: number }>(network, "/notifications"),
    enabled: !!me,
    refetchInterval: 60_000,
  });
  const links = [
    { href: `/${network}/explore`, label: "Explore" },
    { href: `/${network}/portfolio`, label: "Portfolio" },
    { href: `/${network}/activity`, label: "Activity" },
  ];
  const operatorOf = me?.memberships[0];
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur">
      <NetworkBanner />
      <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3 sm:px-6">
        <Logo />
        <Badge tone={network === "devnet" ? "amber" : "danger"}>{network === "devnet" ? "Devnet" : "Mainnet"}</Badge>
        <nav aria-label="App" className="ml-4 hidden items-center gap-1 text-sm lg:flex">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={pathname.startsWith(link.href) ? "page" : undefined}
              className={cx("rounded-full px-3 py-2", pathname.startsWith(link.href) ? "bg-raised text-ink" : "text-muted hover:text-ink")}
            >
              {link.label}
            </Link>
          ))}
          {operatorOf && (
            <Link href={`/${network}/app/${operatorOf.slug}`} className="rounded-full px-3 py-2 text-muted hover:text-ink">
              Operator
            </Link>
          )}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {me && (
            <Link href={`/${network}/notifications`} className="relative grid min-h-11 min-w-11 place-items-center rounded-full text-muted hover:bg-raised hover:text-ink" aria-label={`Notifications${unread.data?.unread ? `, ${unread.data.unread} unread` : ""}`}>
              <Bell width={18} height={18} />
              {!!unread.data?.unread && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-lime" aria-hidden />}
            </Link>
          )}
          <WalletButton />
          <button type="button" className="grid min-h-11 min-w-11 place-items-center rounded-full border border-line lg:hidden" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="mobile-nav">
            <Menu />
            <span className="sr-only">Menu</span>
          </button>
        </div>
      </div>
      {open && (
        <nav id="mobile-nav" aria-label="App" className="grid gap-1 border-t border-line px-4 py-3 lg:hidden">
          {[...links, ...(operatorOf ? [{ href: `/${network}/app/${operatorOf.slug}`, label: "Operator" }] : []), { href: `/${network}/settings`, label: "Settings" }].map((link) => (
            <Link key={link.href} href={link.href} className="rounded-xl px-3 py-3 text-ink hover:bg-raised" onClick={() => setOpen(false)}>
              {link.label}
            </Link>
          ))}
        </nav>
      )}
      <WalletChooser />
    </header>
  );
}

export function WalletButton() {
  const { wallet, me, setChooserOpen, signingIn, ensureSession } = useWallet();
  if (!wallet) {
    return (
      <Button variant="secondary" onClick={() => setChooserOpen(true)}>
        Connect wallet
      </Button>
    );
  }
  if (!me || me.wallet !== wallet.address) {
    return (
      <Button variant="secondary" busy={signingIn} onClick={() => ensureSession().catch(() => {})}>
        Verify {short(wallet.address)}
      </Button>
    );
  }
  return (
    <Link href={`/${useWallet().network}/settings`} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line px-4 text-sm text-ink hover:bg-raised" title={wallet.address}>
      <span className="h-2 w-2 rounded-full bg-lime" aria-hidden />
      <span className="font-mono">{short(wallet.address)}</span>
      <span className="sr-only">connected. Open settings</span>
    </Link>
  );
}

export function WalletChooser() {
  const { network, available, connect, chooserOpen, setChooserOpen, error } = useWallet();
  const [confirmBurner, setConfirmBurner] = useState(false);
  const hasBurner = typeof window !== "undefined" && burnerExists();
  return (
    <Dialog open={chooserOpen} onClose={() => setChooserOpen(false)} title="Connect a wallet">
      <p className="text-sm text-muted">{COPY.authenticate}</p>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="grid gap-2">
        {available.map((option) => (
          <button
            key={option.id}
            type="button"
            onClick={() => connect(option)}
            className="flex min-h-12 items-center gap-3 rounded-xl border border-line px-4 text-left hover:border-ink/50 hover:bg-raised"
          >
            
            {option.icon && <img src={option.icon} alt="" width={24} height={24} className="rounded" />}
            <span>{option.name}</span>
          </button>
        ))}
        {!available.length && <p className="text-sm text-faint">No Solana wallet extension was detected in this browser.</p>}
      </div>
      {network === "devnet" && (
        <div className="grid gap-3 border-t border-line pt-4">
          <p className="text-sm font-medium">Devnet test wallet</p>
          {hasBurner ? (
            <Button variant="secondary" onClick={() => connect("burner")}>
              Use my devnet test wallet
            </Button>
          ) : confirmBurner ? (
            <>
              <Notice tone="amber">
                The key is created and kept only in this browser. It holds test tokens with no value. Clearing site data deletes it, and OpenCall cannot recover it.
              </Notice>
              <Button onClick={() => connect("burner-create")}>Create test wallet</Button>
            </>
          ) : (
            <Button variant="secondary" onClick={() => setConfirmBurner(true)}>
              Create a devnet test wallet
            </Button>
          )}
        </div>
      )}
    </Dialog>
  );
}
