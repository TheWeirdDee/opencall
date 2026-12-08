"use client";

// Creating a community and the operator overview.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { workspaceCreateSchema, type CampaignSummaryDto, type RequestDto, type WorkspaceDto } from "@opencall/shared";
import { get, send } from "@/lib/api";
import { RequestRow } from "../lists";
import { useWallet } from "../providers";
import { Button, CopyButton, Empty, Field, Input, LinkButton, Notice, PageHeader, Stat, Textarea } from "../ui";
import { useOperatorWorkspace } from "./shell";

export function NewCommunity() {
  const { network, me, ensureSession, setChooserOpen } = useWallet();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ name: "", slug: "", description: "", accent: "#D3F36C", qa: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [slugEdited, setSlugEdited] = useState(false);
  const create = useMutation({
    mutationFn: async () => {
      const parsed = workspaceCreateSchema.safeParse(form);
      if (!parsed.success) {
        setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
        throw new Error("Check the highlighted fields.");
      }
      setErrors({});
      await ensureSession();
      return send<WorkspaceDto>(network, "POST", "/workspaces", parsed.data);
    },
    onSuccess: async (ws) => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      router.push(`/${network}/app/${ws.slug}`);
    },
  });
  const slugify = (name: string) =>
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
  return (
    <div className="grid max-w-2xl gap-6">
      <PageHeader title="Create a community">
        A community collects market requests from its members. Owners and moderators decide which requests become funded campaigns.
      </PageHeader>
      {network === "mainnet" && <Notice tone="amber">Communities can be created on mainnet, but transactions are disabled there. Use devnet to publish campaigns.</Notice>}
      <form
        className="grid gap-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field label="Community name" error={errors.name}>
          {(id) => (
            <Input
              id={id}
              value={form.name}
              maxLength={80}
              onChange={(e) => setForm({ ...form, name: e.target.value, slug: slugEdited ? form.slug : slugify(e.target.value) })}
              aria-invalid={!!errors.name}
              required
            />
          )}
        </Field>
        <Field label="Address" hint={`opencall.app/${network}/c/${form.slug || "your-community"}`} error={errors.slug}>
          {(id, d) => (
            <Input
              id={id}
              value={form.slug}
              aria-describedby={d}
              aria-invalid={!!errors.slug}
              onChange={(e) => {
                setSlugEdited(true);
                setForm({ ...form, slug: e.target.value.toLowerCase() });
              }}
            />
          )}
        </Field>
        <Field label="Description (optional)" error={errors.description}>
          {(id) => <Textarea id={id} value={form.description} maxLength={1000} onChange={(e) => setForm({ ...form, description: e.target.value })} />}
        </Field>
        <label className="flex items-start gap-3 text-sm text-muted">
          <input type="checkbox" className="mt-1" checked={form.qa} onChange={(e) => setForm({ ...form, qa: e.target.checked })} />
          This community is for QA or automated testing. Label its campaigns and activity as QA.
        </label>
        <Field label="Accent colour" hint="Must stay readable on the dark background." error={errors.accent}>
          {(id) => (
            <div className="flex items-center gap-3">
              <input type="color" aria-label="Pick accent colour" value={form.accent} onChange={(e) => setForm({ ...form, accent: e.target.value.toUpperCase() })} className="h-11 w-14 rounded-lg border border-line bg-transparent" />
              <Input id={id} value={form.accent} maxLength={7} onChange={(e) => setForm({ ...form, accent: e.target.value })} className="max-w-36" />
            </div>
          )}
        </Field>
        {create.error && <Notice tone="danger">{(create.error as Error).message}</Notice>}
        {me ? (
          <Button type="submit" busy={create.isPending} className="justify-self-start">
            Create community
          </Button>
        ) : (
          <Button onClick={() => setChooserOpen(true)} className="justify-self-start">
            Connect wallet to create
          </Button>
        )}
      </form>
    </div>
  );
}

/* --------------------------------------------------------------- overview */

export function Overview({ slug }: { slug: string }) {
  const { network, me } = useWallet();
  const ws = useOperatorWorkspace(slug);
  const requests = useQuery({ queryKey: ["ws-requests", network, ws?.id, me?.wallet], queryFn: () => get<RequestDto[]>(network, `/workspaces/${ws!.id}/requests`), enabled: !!ws });
  const campaigns = useQuery({ queryKey: ["ws-campaigns", network, ws?.id, me?.wallet], queryFn: () => get<CampaignSummaryDto[]>(network, `/workspaces/${ws!.id}/campaigns`), enabled: !!ws });
  if (!ws) return null;
  const pending = requests.data?.filter((r) => r.status === "submitted" || r.status === "in_review") ?? [];
  const approved = requests.data?.filter((r) => r.status === "approved" && !r.campaigns.length) ?? [];
  const needsResolution = campaigns.data?.filter((c) => c.state === "trading_ended" || c.state === "resolution_pending") ?? [];
  const drafts = campaigns.data?.filter((c) => c.publication === "draft" || c.publication === "signed" || c.publication === "creation_pending") ?? [];
  const base = `/${network}/app/${ws.slug}`;
  return (
    <div className="grid gap-8">
      <PageHeader title="Overview" />
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Requests to review" value={requests.isLoading ? "…" : pending.length} />
        <Stat label="Approved, not commissioned" value={requests.isLoading ? "…" : approved.length} />
        <Stat label="Unpublished drafts" value={campaigns.isLoading ? "…" : drafts.length} />
        <Stat label="Awaiting resolution" value={campaigns.isLoading ? "…" : needsResolution.length} />
      </dl>
      <section className="grid gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium">Review queue</h2>
          <span className="flex gap-2">
            <LinkButton variant="secondary" href={`${base}/requests`}>
              Review requests
            </LinkButton>
            <LinkButton href={`${base}/campaigns/new`}>Commission a market</LinkButton>
          </span>
        </div>
        {pending.length ? (
          <ul className="grid gap-2">
            {pending.slice(0, 5).map((r) => (
              <RequestRow key={r.id} request={r} href={`${base}/requests/${r.id}`} />
            ))}
          </ul>
        ) : (
          <Empty title="Start by collecting questions from your community." action={<CopyButton value={typeof window !== "undefined" ? `${window.location.origin}/${network}/c/${ws.slug}/requests/new` : ""} label="Copy request link for members" />} />
        )}
      </section>
      {needsResolution.length > 0 && (
        <Notice tone="amber" title="Markets waiting for resolution">
          {needsResolution.length} market{needsResolution.length === 1 ? "" : "s"} ended and must be resolved by the authority wallet. <Link href={`${base}/resolution`} className="underline">Open resolution</Link>
        </Notice>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- requests */
