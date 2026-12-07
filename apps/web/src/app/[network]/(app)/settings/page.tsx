"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { COPY } from "@opencall/shared";
import { useWallet } from "@/components/providers";
import { Address, Button, Dialog, Empty, Field, Input, Notice, PageHeader, Panel } from "@/components/ui";
import { get, send } from "@/lib/api";
import { exportBurner, resetBurner } from "@/lib/wallets";

const EVENT_NAMES: Record<string, string> = {
  "request.submitted": "New requests in communities I moderate",
  "request.decided": "Decisions on requests I made or follow",
  "campaign.published": "Campaigns published",
  "campaign.target_met": "Funding target reached",
  "campaign.closed": "Commitments closed",
  "campaign.launched": "Market launched",
  "campaign.refund_available": "Refunds available",
  "resolution.due": "Resolution due",
  "resolution.confirmed": "Resolution confirmed",
};

export default function SettingsPage() {
  const { network, me, wallet, disconnect, setChooserOpen } = useWallet();
  const queryClient = useQueryClient();
  const [name, setName] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const prefs = useQuery({
    queryKey: ["private", "prefs", network, me?.wallet],
    queryFn: () => get<{ eventType: string; enabled: boolean }[]>(network, "/notification-preferences"),
    enabled: !!me,
  });
  const toggle = useMutation({
    mutationFn: (p: { eventType: string; enabled: boolean }) => send(network, "PATCH", "/notification-preferences", p),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["private", "prefs"] }),
  });
  const transfers = useQuery({
    queryKey: ["private", "transfers", network, me?.wallet],
    queryFn: () => get<{ id: string; workspaceId: string; slug: string; name: string }[]>(network, "/ownership-transfers"),
    enabled: !!me,
  });
  const acceptTransfer = useMutation({
    mutationFn: (t: { id: string; workspaceId: string }) => send(network, "POST", `/workspaces/${t.workspaceId}/ownership-transfer/accept`, { transferId: t.id }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const rename = useMutation({
    mutationFn: () => send(network, "PATCH", "/me", { displayName: name?.trim() || null }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["me"] }),
  });

  if (!wallet && !me) return <Empty title={COPY.connect} action={<Button onClick={() => setChooserOpen(true)}>Connect wallet</Button>} />;

  return (
    <div className="grid max-w-3xl gap-6">
      <PageHeader title="Settings" />
      <Panel className="grid gap-4">
        <h2 className="text-lg font-medium">Wallet and session</h2>
        <dl className="grid gap-2 text-sm sm:grid-cols-[160px_1fr]">
          <dt className="text-muted">Network</dt>
          <dd>{network === "devnet" ? "Devnet (test tokens)" : "Mainnet (transactions disabled)"}</dd>
          <dt className="text-muted">Wallet</dt>
          <dd>{wallet ? <Address network={network} address={wallet.address} /> : "Not connected"}</dd>
          <dt className="text-muted">Signed in as</dt>
          <dd>{me ? <Address network={network} address={me.wallet} /> : "Not signed in"}</dd>
        </dl>
        {me && (
          <form
            className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              rename.mutate();
            }}
          >
            <Field label="Display name (optional, public)">{(id) => <Input id={id} maxLength={40} value={name ?? me.displayName ?? ""} onChange={(e) => setName(e.target.value)} />}</Field>
            <Button type="submit" variant="secondary" busy={rename.isPending}>
              Save
            </Button>
          </form>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => disconnect()}>
            {wallet ? "Disconnect wallet" : "Sign out"}
          </Button>
        </div>
      </Panel>

      {!!transfers.data?.length && (
        <Panel className="grid gap-3">
          <h2 className="text-lg font-medium">Ownership offers</h2>
          {transfers.data.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>You have been offered ownership of {t.name}.</span>
              <Button busy={acceptTransfer.isPending} onClick={() => acceptTransfer.mutate(t)}>
                Accept ownership
              </Button>
            </div>
          ))}
          {acceptTransfer.error && <p className="text-sm text-danger">{(acceptTransfer.error as Error).message}</p>}
        </Panel>
      )}

      {wallet?.kind === "burner" && (
        <Panel className="grid gap-4">
          <h2 className="text-lg font-medium">Devnet test wallet</h2>
          <p className="text-sm text-muted">This key exists only in this browser. It holds test tokens with no value.</p>
          {showKey ? (
            <div className="grid gap-2">
              <Notice tone="amber">Anyone with this key controls the test wallet. Never paste a mainnet key here or reuse this key on mainnet.</Notice>
              <code className="break-all rounded-xl border border-line bg-canvas p-3 text-xs">{exportBurner()}</code>
            </div>
          ) : (
            <Button variant="ghost" className="justify-self-start" onClick={() => setShowKey(true)}>
              Show key for import into another wallet
            </Button>
          )}
          <Button variant="danger" className="justify-self-start" onClick={() => setResetOpen(true)}>
            Reset devnet wallet
          </Button>
          <Dialog open={resetOpen} onClose={() => setResetOpen(false)} title="Reset devnet wallet">
            <Notice tone="danger">This permanently deletes the key from this browser. Positions and test tokens in it become unreachable unless you saved the key.</Notice>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setResetOpen(false)}>
                Keep wallet
              </Button>
              <Button
                variant="danger"
                onClick={async () => {
                  await disconnect();
                  resetBurner();
                  setResetOpen(false);
                }}
              >
                Delete test wallet
              </Button>
            </div>
          </Dialog>
        </Panel>
      )}

      {me && (
        <Panel className="grid gap-4">
          <h2 id="notifications" className="text-lg font-medium">
            Notifications
          </h2>
          <p className="text-sm text-muted">In-app notifications only. Your own transactions always appear in Activity.</p>
          <ul className="grid gap-2">
            {prefs.data?.map((p) => (
              <li key={p.eventType}>
                <label className="flex min-h-11 items-center justify-between gap-4 rounded-xl border border-line px-4 text-sm">
                  {EVENT_NAMES[p.eventType] ?? p.eventType}
                  <input type="checkbox" checked={p.enabled} onChange={(e) => toggle.mutate({ eventType: p.eventType, enabled: e.target.checked })} className="h-5 w-5 accent-[#d3f36c]" />
                </label>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
