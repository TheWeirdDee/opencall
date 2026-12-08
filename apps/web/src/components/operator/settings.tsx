"use client";

// Workspace settings: branding, members, webhooks and archive.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type WorkspaceDto } from "@opencall/shared";
import { get, request, send } from "@/lib/api";
import { local, short } from "@/lib/format";
import { useWallet } from "../providers";
import { Address, Badge, Button, CopyButton, Dialog, ErrorState, Field, Input, Loading, Notice, PageHeader, Panel, Select, Textarea } from "../ui";
import { useOperatorWorkspace } from "./shell";

interface Members {
  members: { walletId: string; wallet: string; displayName: string | null; role: string }[];
  invitations: { id: string; role: string; intendedWallet: string | null; expiresAt: string }[];
  transfer: { id: string; intendedOwner: string; expiresAt: string } | null;
}
interface Webhook {
  id: string;
  type: "discord" | "generic";
  maskedUrl: string;
  active: boolean;
  deliveries: { id: string; eventType: string; state: string; attempts: number; responseCode: number | null; lastError: string | null; updatedAt: string }[];
}

export function WorkspaceSettings({ slug }: { slug: string }) {
  const { network } = useWallet();
  const ws = useOperatorWorkspace(slug);
  if (!ws) return null;
  if (ws.role !== "owner") {
    return (
      <div className="grid gap-6">
        <PageHeader title="Settings" />
        <Notice>Only the owner can change community settings, members and integrations.</Notice>
        <MembersPanel ws={ws} />
      </div>
    );
  }
  return (
    <div className="grid max-w-3xl gap-6">
      <PageHeader title="Settings">Changes are recorded in the community audit log.</PageHeader>
      <BrandingPanel ws={ws} />
      <MembersPanel ws={ws} />
      <WebhooksPanel ws={ws} />
      <DangerPanel ws={ws} network={network} />
    </div>
  );
}

function BrandingPanel({ ws }: { ws: WorkspaceDto }) {
  const { network } = useWallet();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ name: ws.name, slug: ws.slug, description: ws.description, accent: ws.accent });
  const [logoError, setLogoError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (changes: Record<string, unknown>) => send<WorkspaceDto>(network, "PATCH", `/workspaces/${ws.id}`, { ...changes, version: ws.version }),
    onSuccess: async (next) => {
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      if (next.slug !== ws.slug) router.replace(`/${network}/app/${next.slug}/settings`);
    },
  });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      setLogoError(null);
      const target = await send<{ uploadId: string; uploadUrl: string }>(network, "POST", "/uploads/presign", { workspaceId: ws.id, kind: "logo", size: file.size, mime: file.type });
      await request(network, target.uploadUrl.replace(`/api/v1/${network}`, ""), { method: "PUT", raw: file, headers: { "content-type": "application/octet-stream" } });
      const done = await send<{ key: string }>(network, "POST", "/uploads/complete", { workspaceId: ws.id, uploadId: target.uploadId });
      return save.mutateAsync({ logoKey: done.key });
    },
    onError: (e) => setLogoError((e as Error).message),
  });
  return (
    <Panel className="grid gap-4">
      <h2 className="text-lg font-medium">Profile and branding</h2>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(form);
        }}
      >
        <Field label="Name">{(id) => <Input id={id} value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
        <Field label="Address" hint="The old address keeps redirecting after a change.">
          {(id, d) => <Input id={id} value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })} aria-describedby={d} />}
        </Field>
        <Field label="Description">{(id) => <Textarea id={id} value={form.description} maxLength={1000} onChange={(e) => setForm({ ...form, description: e.target.value })} />}</Field>
        <Field label="Accent colour" hint="Must have at least 4.5:1 contrast on the dark background.">
          {(id) => (
            <div className="flex items-center gap-3">
              <input type="color" aria-label="Pick accent colour" value={form.accent} onChange={(e) => setForm({ ...form, accent: e.target.value.toUpperCase() })} className="h-11 w-14 rounded-lg border border-line bg-transparent" />
              <Input id={id} value={form.accent} maxLength={7} onChange={(e) => setForm({ ...form, accent: e.target.value })} className="max-w-36" />
            </div>
          )}
        </Field>
        {save.error && <Notice tone="danger">{(save.error as Error).message}</Notice>}
        {save.isSuccess && <p className="text-sm text-lime">Saved.</p>}
        <Button type="submit" busy={save.isPending} className="justify-self-start">
          Save settings
        </Button>
      </form>
      <div className="grid gap-2 border-t border-line pt-4">
        <p className="text-sm">Logo</p>
        <div className="flex items-center gap-4">
          {ws.logoUrl ? (
            <img src={ws.logoUrl} alt="Current logo" width={56} height={56} className="rounded-xl" />
          ) : (
            <div className="grid h-14 w-14 place-items-center rounded-xl font-display text-2xl text-canvas" style={{ background: ws.accent }} aria-hidden>
              {ws.name.slice(0, 1)}
            </div>
          )}
          <label className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-line px-4 text-sm hover:bg-raised">
            {upload.isPending ? "Uploading…" : "Upload PNG, JPEG or WebP (2 MB max)"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) upload.mutate(file);
                e.target.value = "";
              }}
            />
          </label>
          {ws.logoUrl && (
            <Button variant="ghost" onClick={() => save.mutate({ logoKey: null })}>
              Remove
            </Button>
          )}
        </div>
        {logoError && <p className="text-sm text-danger">{logoError}</p>}
      </div>
    </Panel>
  );
}

function MembersPanel({ ws }: { ws: WorkspaceDto }) {
  const { network, me } = useWallet();
  const queryClient = useQueryClient();
  const [intended, setIntended] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [newOwner, setNewOwner] = useState("");
  const [transferOpen, setTransferOpen] = useState(false);
  const members = useQuery({ queryKey: ["members", network, ws.id], queryFn: () => get<Members>(network, `/workspaces/${ws.id}/members`) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["members", network, ws.id] });
  const invite = useMutation({
    mutationFn: () => send<{ link: string }>(network, "POST", `/workspaces/${ws.id}/invitations`, { role: "moderator", ...(intended.trim() ? { intendedWallet: intended.trim() } : {}) }),
    onSuccess: (r) => {
      setLink(r.link);
      setIntended("");
      void refresh();
    },
  });
  const revoke = useMutation({ mutationFn: (inviteId: string) => send(network, "DELETE", `/workspaces/${ws.id}/invitations/${inviteId}`), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (walletId: string) => send(network, "DELETE", `/workspaces/${ws.id}/members/${walletId}`), onSuccess: refresh });
  const transfer = useMutation({
    mutationFn: () => send(network, "POST", `/workspaces/${ws.id}/ownership-transfer`, { newOwner: newOwner.trim(), confirm: true }),
    onSuccess: () => {
      setTransferOpen(false);
      setNewOwner("");
      void refresh();
    },
  });
  const cancelTransfer = useMutation({ mutationFn: () => send(network, "DELETE", `/workspaces/${ws.id}/ownership-transfer`), onSuccess: refresh });
  const owner = ws.role === "owner";
  return (
    <Panel className="grid gap-4">
      <h2 className="text-lg font-medium">Members</h2>
      {members.isLoading ? (
        <Loading />
      ) : members.error ? (
        <ErrorState error={members.error} />
      ) : (
        <>
          <ul className="grid gap-2">
            {members.data!.members.map((m) => (
              <li key={m.walletId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-4 py-2 text-sm">
                <span className="flex items-center gap-2">
                  <Address network={network} address={m.wallet} />
                  {m.displayName && <span className="text-muted">{m.displayName}</span>}
                  <Badge>{m.role}</Badge>
                  {m.wallet === me?.wallet && <span className="text-faint">you</span>}
                </span>
                {owner && m.role !== "owner" && (
                  <Button variant="ghost" busy={remove.isPending && remove.variables === m.walletId} onClick={() => remove.mutate(m.walletId)}>
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {owner && (
            <>
              {members.data!.invitations.length > 0 && (
                <div className="grid gap-2 text-sm">
                  <p className="text-muted">Open invitations</p>
                  {members.data!.invitations.map((i) => (
                    <p key={i.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {i.role} {i.intendedWallet ? `for ${short(i.intendedWallet)}` : "(any wallet)"} · expires {local(i.expiresAt)}
                      </span>
                      <Button variant="ghost" onClick={() => revoke.mutate(i.id)}>
                        Revoke
                      </Button>
                    </p>
                  ))}
                </div>
              )}
              <form
                className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"
                onSubmit={(e) => {
                  e.preventDefault();
                  invite.mutate();
                }}
              >
                <Field label="Invite a moderator" hint="Optionally lock the invitation to one wallet address.">
                  {(id, d) => <Input id={id} value={intended} onChange={(e) => setIntended(e.target.value)} placeholder="Wallet address (optional)" aria-describedby={d} className="font-mono text-sm" />}
                </Field>
                <Button type="submit" variant="secondary" busy={invite.isPending}>
                  Invite moderator
                </Button>
              </form>
              {invite.error && <p className="text-sm text-danger">{(invite.error as Error).message}</p>}
              {link && (
                <Notice tone="lime" title="Invitation link (shown once)">
                  <span className="block break-all font-mono text-xs">{link}</span>
                  <CopyButton value={link} label="Copy invitation link" />
                </Notice>
              )}
              <div className="grid gap-2 border-t border-line pt-4">
                <p className="text-sm">Ownership</p>
                {members.data!.transfer ? (
                  <p className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
                    Offered to {short(members.data!.transfer.intendedOwner)} until {local(members.data!.transfer.expiresAt)}. They accept from their Settings page.
                    <Button variant="ghost" onClick={() => cancelTransfer.mutate()}>
                      Cancel offer
                    </Button>
                  </p>
                ) : (
                  <Button variant="secondary" className="justify-self-start" onClick={() => setTransferOpen(true)}>
                    Transfer ownership
                  </Button>
                )}
              </div>
              <Dialog open={transferOpen} onClose={() => setTransferOpen(false)} title="Transfer ownership">
                <p className="text-sm text-muted">The new owner must accept within seven days. You stay owner until then, and become a moderator afterwards. This does not change any market authority.</p>
                <Field label="New owner wallet">{(id) => <Input id={id} value={newOwner} onChange={(e) => setNewOwner(e.target.value)} className="font-mono text-sm" />}</Field>
                {transfer.error && <Notice tone="danger">{(transfer.error as Error).message}</Notice>}
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" onClick={() => setTransferOpen(false)}>
                    Cancel
                  </Button>
                  <Button variant="danger" disabled={newOwner.trim().length < 32} busy={transfer.isPending} onClick={() => transfer.mutate()}>
                    Offer ownership
                  </Button>
                </div>
              </Dialog>
            </>
          )}
        </>
      )}
    </Panel>
  );
}

function WebhooksPanel({ ws }: { ws: WorkspaceDto }) {
  const { network } = useWallet();
  const queryClient = useQueryClient();
  const [type, setType] = useState<"discord" | "generic">("discord");
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const hooks = useQuery({ queryKey: ["webhooks", network, ws.id], queryFn: () => get<Webhook[]>(network, `/workspaces/${ws.id}/webhooks`) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["webhooks", network, ws.id] });
  const add = useMutation({
    mutationFn: () => send<{ signingSecret: string | null }>(network, "POST", `/workspaces/${ws.id}/webhooks`, { type, url }),
    onSuccess: (r) => {
      setSecret(r.signingSecret);
      setUrl("");
      void refresh();
    },
  });
  const del = useMutation({ mutationFn: (hookId: string) => send(network, "DELETE", `/workspaces/${ws.id}/webhooks/${hookId}`), onSuccess: refresh });
  const test = useMutation({
    mutationFn: (hookId: string) => send<{ state: string; responseCode: number | null; error: string | null }>(network, "POST", `/workspaces/${ws.id}/webhooks/${hookId}/test`),
    onSettled: refresh,
  });
  return (
    <Panel className="grid gap-4">
      <h2 className="text-lg font-medium">Notifications to Discord or your server</h2>
      <p className="text-sm text-muted">OpenCall posts campaign events to up to five destinations. URLs are stored encrypted and shown masked.</p>
      {hooks.data?.map((h) => (
        <div key={h.id} className="grid gap-2 rounded-xl border border-line px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <Badge>{h.type}</Badge> <span className="font-mono text-xs">{h.maskedUrl}</span>
            </span>
            <span className="flex gap-1">
              <Button variant="secondary" busy={test.isPending && test.variables === h.id} onClick={() => test.mutate(h.id)}>
                Test webhook
              </Button>
              <Button variant="ghost" onClick={() => del.mutate(h.id)}>
                Delete
              </Button>
            </span>
          </div>
          {h.deliveries.slice(0, 3).map((d) => (
            <p key={d.id} className="text-xs text-muted">
              {d.eventType} · {d.state}
              {d.responseCode ? ` · HTTP ${d.responseCode}` : ""}
              {d.lastError ? ` · ${d.lastError}` : ""} · {local(d.updatedAt)}
            </p>
          ))}
        </div>
      ))}
      {test.data && test.variables && <p className="text-sm text-muted">Test result: {test.data.state}{test.data.responseCode ? ` (HTTP ${test.data.responseCode})` : ""}{test.data.error ? `: ${test.data.error}` : ""}</p>}
      <form
        className="grid gap-2 sm:grid-cols-[140px_1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <Field label="Type">
          {(id) => (
            <Select id={id} value={type} onChange={(e) => setType(e.target.value as typeof type)}>
              <option value="discord">Discord</option>
              <option value="generic">HTTPS (signed)</option>
            </Select>
          )}
        </Field>
        <Field label="Webhook URL">{(id) => <Input id={id} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />}</Field>
        <Button type="submit" variant="secondary" busy={add.isPending} disabled={!url.startsWith("https://")}>
          Add
        </Button>
      </form>
      {add.error && <p className="text-sm text-danger">{(add.error as Error).message}</p>}
      {secret && (
        <Notice tone="lime" title="Signing secret (shown once)">
          <span className="block break-all font-mono text-xs">{secret}</span>
          The <code>x-opencall-signature</code> header is <code>t=timestamp,v1=hex</code>, where hex is HMAC-SHA256 of <code>timestamp.body</code> with this secret. <CopyButton value={secret} label="Copy secret" />
        </Notice>
      )}
    </Panel>
  );
}

function DangerPanel({ ws, network }: { ws: WorkspaceDto; network: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const archive = useMutation({
    mutationFn: () => send(network as "devnet", "PATCH", `/workspaces/${ws.id}`, { status: ws.status === "active" ? "archived" : "active", version: ws.version }),
    onSuccess: () => {
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["workspace"] });
    },
  });
  return (
    <Panel className="grid gap-3">
      <h2 className="text-lg font-medium">{ws.status === "active" ? "Archive community" : "Restore community"}</h2>
      <p className="text-sm text-muted">Archiving stops new requests and campaigns. Existing vaults stay on-chain and every participant can still refund, claim and redeem.</p>
      <Button variant={ws.status === "active" ? "danger" : "secondary"} className="justify-self-start" onClick={() => setOpen(true)}>
        {ws.status === "active" ? "Archive community" : "Restore community"}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={ws.status === "active" ? "Archive community" : "Restore community"}>
        {archive.error && <Notice tone="danger">{(archive.error as Error).message}</Notice>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button variant={ws.status === "active" ? "danger" : "primary"} busy={archive.isPending} onClick={() => archive.mutate()}>
            Confirm
          </Button>
        </div>
      </Dialog>
    </Panel>
  );
}
