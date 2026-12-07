"use client";

// Operator workspace: community setup, request review, campaign briefs, resolution and analytics.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import bs58 from "bs58";
import {
  AMOUNT_ERROR,
  COPY,
  LIMITS,
  MIN_TRADING_WINDOW_SECS,
  formatUnits,
  parseUnits,
  utf8Length,
  workspaceCreateSchema,
  type Brief,
  type CampaignDraft,
  type CampaignDto,
  type CampaignSummaryDto,
  type RequestDto,
  type WorkspaceDto,
} from "@opencall/shared";
import { ApiError, get, request, send } from "@/lib/api";
import { duration, local, short, toLocalInput, utc } from "@/lib/format";
import { useOperation } from "@/lib/operations";
import { useWorkspace } from "./community";
import { RequestRow, RequestStatus } from "./lists";
import { OperationStatus } from "./operation-status";
import { declined, useUnit, useWallet } from "./providers";
import { Address, Badge, Button, CopyButton, Dialog, Empty, ErrorState, Field, Input, LinkButton, Loading, Notice, PageHeader, Panel, Select, Stat, StateBadge, Tabs, Textarea, cx } from "./ui";

/* ------------------------------------------------------------------ shell */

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

export function RequestQueue({ slug }: { slug: string }) {
  const { network, me } = useWallet();
  const ws = useOperatorWorkspace(slug);
  const [tab, setTab] = useState<"open" | "approved" | "declined" | "reports">("open");
  const requests = useQuery({ queryKey: ["ws-requests", network, ws?.id, me?.wallet], queryFn: () => get<RequestDto[]>(network, `/workspaces/${ws!.id}/requests`), enabled: !!ws });
  const reports = useQuery({
    queryKey: ["ws-reports", network, ws?.id],
    queryFn: () => get<{ id: string; targetType: string; targetId: string; reason: string; createdAt: string; resolvedAt: string | null }[]>(network, `/workspaces/${ws!.id}/reports`),
    enabled: !!ws && tab === "reports",
  });
  if (!ws) return null;
  const rows = (requests.data ?? []).filter((r) => (tab === "open" ? ["submitted", "in_review"].includes(r.status) : r.status === tab));
  return (
    <div className="grid gap-6">
      <PageHeader title="Requests">Approve clear, resolvable questions. Declines need a reason the requester can read.</PageHeader>
      <Tabs
        label="Request status"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "open", label: "To review" },
          { id: "approved", label: "Approved" },
          { id: "declined", label: "Declined" },
          { id: "reports", label: "Reports" },
        ]}
      />
      {tab === "reports" ? (
        reports.isLoading ? (
          <Loading />
        ) : reports.data?.length ? (
          <ul className="grid gap-2">
            {reports.data.map((r) => (
              <li key={r.id} className="rounded-xl border border-line px-4 py-3 text-sm">
                <p>
                  {r.targetType} report · <span className="text-muted">{local(r.createdAt)}</span> {r.resolvedAt && <Badge>resolved</Badge>}
                </p>
                <p className="text-muted">{r.reason}</p>
                {r.targetType === "request" && (
                  <Link className="text-xs underline" href={`/${network}/app/${ws.slug}/requests/${r.targetId}`}>
                    Open request
                  </Link>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="No reports." />
        )
      ) : requests.isLoading ? (
        <Loading />
      ) : requests.error ? (
        <ErrorState error={requests.error} retry={() => requests.refetch()} />
      ) : rows.length ? (
        <ul className="grid gap-2">
          {rows.map((r) => (
            <RequestRow key={r.id} request={r} href={`/${network}/app/${ws.slug}/requests/${r.id}`} />
          ))}
        </ul>
      ) : (
        <Empty title="Nothing here." />
      )}
    </div>
  );
}

export function RequestReview({ slug, id }: { slug: string; id: string }) {
  const { network, me } = useWallet();
  const router = useRouter();
  const queryClient = useQueryClient();
  const ws = useOperatorWorkspace(slug);
  const req = useQuery({ queryKey: ["request", network, id, me?.wallet], queryFn: () => get<RequestDto>(network, `/requests/${id}`) });
  const [reason, setReason] = useState("");
  const [duplicateReason, setDuplicateReason] = useState("");
  const [needsDuplicateReason, setNeedsDuplicateReason] = useState(false);
  const [hideReason, setHideReason] = useState("");
  const decide = useMutation({
    mutationFn: (decision: "review" | "approve" | "decline") => send<RequestDto>(network, "POST", `/requests/${id}/decision`, { decision, reason, revision: req.data!.revision }),
    onSuccess: () => {
      setReason("");
      void queryClient.invalidateQueries();
    },
  });
  const commission = useMutation({
    mutationFn: () =>
      send<CampaignDto>(network, "POST", `/workspaces/${ws!.id}/campaigns`, { requestId: id, ...(needsDuplicateReason ? { duplicateReason } : {}) }),
    onSuccess: (campaign) => router.push(`/${network}/app/${slug}/campaigns/${campaign.id}`),
    onError: (e) => {
      if (e instanceof ApiError && e.code === "active_duplicate") setNeedsDuplicateReason(true);
    },
  });
  const hide = useMutation({
    mutationFn: (hidden: boolean) => send(network, "POST", `/requests/${id}/visibility`, { hidden, reason: hideReason }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
  if (req.isLoading || !ws) return <Loading />;
  if (req.error || !req.data) return <ErrorState error={req.error} retry={() => req.refetch()} />;
  const r = req.data;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <article className="grid min-w-0 content-start gap-5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Link href={`/${network}/app/${slug}/requests`} className="text-muted hover:text-ink">
            Requests
          </Link>
          <RequestStatus status={r.status} />
          <span className="text-faint">Revision {r.revision}</span>
        </div>
        <h1 className="font-display text-4xl leading-tight tracking-tight">{r.question}</h1>
        {r.duplicates.length > 0 && (
          <Notice tone="amber" title="Possible duplicate">
            {r.duplicates.map((d) => (
              <span key={d.id} className="block">
                <Link href={`/${network}/app/${slug}/requests/${d.id}`} className="underline">
                  {d.question}
                </Link>{" "}
                ({d.status})
              </span>
            ))}
          </Notice>
        )}
        <Panel className="grid gap-4 text-sm">
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-wide text-faint">Resolves YES if</dt>
              <dd className="mt-1 whitespace-pre-wrap">{r.proposedYes}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-faint">Resolves NO if</dt>
              <dd className="mt-1 whitespace-pre-wrap">{r.proposedNo}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-faint">Event cutoff</dt>
              <dd className="mt-1">{utc(r.eventCutoff)}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-faint">Requested by</dt>
              <dd className="mt-1">
                <Address network={network} address={r.author} /> · {r.supportCount} supporting
              </dd>
            </div>
          </dl>
          {r.context && <p className="whitespace-pre-wrap text-muted">{r.context}</p>}
          <div className="grid gap-1">
            {r.sources.map((s) => (
              <a key={s} href={s} target="_blank" rel="noopener noreferrer nofollow" className="break-all underline">
                {s}
              </a>
            ))}
          </div>
        </Panel>
        {r.revisions && r.revisions.length > 1 && (
          <Panel className="grid gap-2 text-sm">
            <h2 className="font-medium">Revision history</h2>
            {r.revisions.map((rev) => (
              <p key={rev.rev} className="text-muted">
                Revision {rev.rev} · {local(rev.createdAt)} · {rev.question}
              </p>
            ))}
          </Panel>
        )}
        {r.campaigns.length > 0 && (
          <Panel className="grid gap-2 text-sm">
            <h2 className="font-medium">Campaigns from this request</h2>
            {r.campaigns.map((c) => (
              <Link key={c.id} className="underline" href={`/${network}/app/${slug}/campaigns/${c.id}`}>
                {c.question} · {c.state}
              </Link>
            ))}
          </Panel>
        )}
      </article>
      <aside className="grid content-start gap-4">
        <Panel className="grid gap-3">
          <h2 className="font-medium">Decision</h2>
          <Field label="Reason (required to decline, shown to the requester)">{(fid) => <Textarea id={fid} value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />}</Field>
          {decide.error && <p className="text-sm text-danger">{(decide.error as Error).message}</p>}
          <div className="flex flex-wrap gap-2">
            {r.status !== "approved" && (
              <Button busy={decide.isPending && decide.variables === "approve"} onClick={() => decide.mutate("approve")}>
                Approve request
              </Button>
            )}
            {r.status === "submitted" && (
              <Button variant="secondary" onClick={() => decide.mutate("review")}>
                Mark in review
              </Button>
            )}
            {r.status !== "declined" && (
              <Button variant="danger" disabled={reason.trim().length < 3} onClick={() => decide.mutate("decline")}>
                Decline request
              </Button>
            )}
          </div>
        </Panel>
        {r.status === "approved" && (
          <Panel className="grid gap-3">
            <h2 className="font-medium">Draft market brief</h2>
            <p className="text-sm text-muted">Creates a private campaign draft from the approved revision. Nothing reaches the chain until the authority signs the brief and creates the vault.</p>
            {needsDuplicateReason && (
              <Field label="This request already has an active campaign. Why do you need another?">
                {(fid) => <Textarea id={fid} value={duplicateReason} onChange={(e) => setDuplicateReason(e.target.value)} />}
              </Field>
            )}
            {commission.error && !(commission.error instanceof ApiError && commission.error.code === "active_duplicate" && !duplicateReason) && (
              <p className="text-sm text-danger">{(commission.error as Error).message}</p>
            )}
            <Button busy={commission.isPending} disabled={ws.status !== "active" || (needsDuplicateReason && duplicateReason.trim().length < 5)} onClick={() => commission.mutate()}>
              Commission this request
            </Button>
          </Panel>
        )}
        <Panel className="grid gap-3">
          <h2 className="font-medium">Visibility</h2>
          <Field label="Reason (recorded in the audit log)">{(fid) => <Input id={fid} value={hideReason} onChange={(e) => setHideReason(e.target.value)} />}</Field>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={hideReason.trim().length < 3} busy={hide.isPending} onClick={() => hide.mutate(true)}>
              Hide from listings
            </Button>
            <Button variant="ghost" disabled={hideReason.trim().length < 3} onClick={() => hide.mutate(false)}>
              Restore
            </Button>
          </div>
          {hide.isSuccess && <p className="text-sm text-lime">Visibility updated.</p>}
        </Panel>
        {me && <p className="text-xs text-faint">Acting as {short(me.wallet)}. Every decision is recorded with your wallet.</p>}
      </aside>
    </div>
  );
}

/* -------------------------------------------------------------- campaigns */

export function CampaignList({ slug }: { slug: string }) {
  const { network, me } = useWallet();
  const ws = useOperatorWorkspace(slug);
  const campaigns = useQuery({ queryKey: ["ws-campaigns", network, ws?.id, me?.wallet], queryFn: () => get<CampaignSummaryDto[]>(network, `/workspaces/${ws!.id}/campaigns?limit=50`), enabled: !!ws });
  if (!ws) return null;
  return (
    <div className="grid gap-6">
      <PageHeader title="Campaigns" actions={<LinkButton href={`/${network}/app/${slug}/campaigns/new`}>Create campaign</LinkButton>}>
        Drafts are private to operators. Published campaigns are public and live on {network}.
      </PageHeader>
      {campaigns.isLoading ? (
        <Loading />
      ) : campaigns.error ? (
        <ErrorState error={campaigns.error} retry={() => campaigns.refetch()} />
      ) : campaigns.data?.length ? (
        <ul className="grid gap-2">
          {campaigns.data.map((c) => (
            <li key={c.id}>
              <Link href={`/${network}/app/${slug}/campaigns/${c.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line px-4 py-3 hover:border-line-strong">
                <span className="min-w-0">{c.question}</span>
                <span className="flex items-center gap-2">
                  <Badge tone={c.publication === "published" ? "lime" : c.publication === "quarantined" ? "danger" : "neutral"}>{c.publication}</Badge>
                  {c.publication === "published" && <StateBadge state={c.state} label={c.stateLabel} />}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="No campaigns yet. Approve a request, then commission it." />
      )}
    </div>
  );
}

type DraftForm = {
  question: string;
  onChainName: string;
  yesCondition: string;
  noCondition: string;
  eventCutoff: string;
  displayTimeZone: string;
  sources: string;
  sourcePolicy: string;
  postponementRule: string;
  authority: string;
  minTotal: string;
  commitMinutes: string;
  marketMinutes: string;
};

function toForm(draft: CampaignDraft): DraftForm {
  return {
    question: draft.question,
    onChainName: draft.onChainName,
    yesCondition: draft.yesCondition,
    noCondition: draft.noCondition,
    eventCutoff: toLocalInput(draft.eventCutoff),
    displayTimeZone: draft.displayTimeZone,
    sources: draft.sources.join("\n"),
    sourcePolicy: draft.sourcePolicy,
    postponementRule: draft.postponementRule,
    authority: draft.authority,
    minTotal: formatUnits(draft.minTotalRaw).replaceAll(",", ""),
    commitMinutes: String(Math.round(draft.commitDurationSecs / 60)),
    marketMinutes: String(Math.round(draft.marketDurationSecs / 60)),
  };
}

interface BriefPreview {
  brief: Brief;
  hash: string;
  message: string;
  warnings: string[];
}

export function CampaignManager({ slug, id }: { slug: string; id: string }) {
  const { network, me, wallet } = useWallet();
  const queryClient = useQueryClient();
  const router = useRouter();
  const campaign = useQuery({ queryKey: ["campaign", network, id, me?.wallet], queryFn: () => get<CampaignDto>(network, `/campaigns/${id}`), refetchInterval: 20_000 });
  const [form, setForm] = useState<DraftForm | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<BriefPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [hideReason, setHideReason] = useState("");
  const unit = useUnit();
  const operation = useOperation();

  const c = campaign.data;
  const draft = c?.draft as CampaignDraft | null | undefined;
  const values = form ?? (draft ? toForm(draft) : null);
  const set = (key: keyof DraftForm) => (e: { target: { value: string } }) => {
    setForm({ ...values!, [key]: e.target.value });
    setPreview(null);
  };

  const save = useMutation({
    mutationFn: async () => {
      const v = values!;
      const next: Record<string, string> = {};
      let minTotalRaw = "";
      try {
        minTotalRaw = parseUnits(v.minTotal).toString();
      } catch {
        next.minTotalRaw = AMOUNT_ERROR;
      }
      if (utf8Length(v.onChainName.trim()) > LIMITS.nameMaxBytes) next.onChainName = "The on-chain name must be 64 bytes or fewer.";
      if (Object.keys(next).length) {
        setErrors(next);
        throw new Error("Check the highlighted fields.");
      }
      const body: CampaignDraft = {
        ...draft!,
        question: v.question.trim(),
        onChainName: v.onChainName.trim(),
        yesCondition: v.yesCondition.trim(),
        noCondition: v.noCondition.trim(),
        eventCutoff: v.eventCutoff ? new Date(v.eventCutoff).toISOString() : draft!.eventCutoff,
        displayTimeZone: v.displayTimeZone,
        sources: v.sources.split(/\s+/).filter(Boolean),
        sourcePolicy: v.sourcePolicy.trim(),
        postponementRule: v.postponementRule.trim(),
        authority: v.authority.trim(),
        minTotalRaw,
        commitDurationSecs: Math.round(Number(v.commitMinutes) * 60),
        marketDurationSecs: Math.round(Number(v.marketMinutes) * 60),
      };
      return send<CampaignDto>(network, "PATCH", `/campaigns/${id}`, body);
    },
    onSuccess: (next) => {
      setErrors({});
      setForm(null);
      queryClient.setQueryData(["campaign", network, id, me?.wallet], next);
    },
    onError: (e) => {
      if (e instanceof ApiError && Array.isArray(e.details)) {
        setErrors(Object.fromEntries((e.details as { field: string; message: string }[]).map((d) => [d.field.split(".")[0], d.message])));
      }
    },
  });

  const review = useMutation({
    mutationFn: async () => {
      if (form) await save.mutateAsync();
      return get<BriefPreview>(network, `/campaigns/${id}/brief/preview`);
    },
    onSuccess: (p) => {
      setPreview(p);
      setConfirmed(false);
    },
    onError: (e) => {
      if (e instanceof ApiError && Array.isArray(e.details)) {
        setErrors(Object.fromEntries((e.details as { field: string; message: string }[]).map((d) => [d.field === "minTotalRaw" ? "minTotalRaw" : d.field, d.message])));
      }
    },
  });

  const sign = useMutation({
    mutationFn: async () => {
      if (!wallet) throw new Error("Connect the authority wallet.");
      if (wallet.address !== preview!.brief.authority) throw new Error("Connect the authority wallet named in this brief to sign it.");
      let signature: Uint8Array;
      try {
        signature = await wallet.signMessage(new TextEncoder().encode(preview!.message));
      } catch (e) {
        if (declined(e)) throw new Error("Signature declined. Nothing was signed.");
        throw e;
      }
      return send<{ hash: string }>(network, "POST", `/campaigns/${id}/brief/sign`, { brief: preview!.brief, signature: bs58.encode(signature) });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["campaign", network, id] }),
  });

  const publish = async () => {
    const result = await operation.run({ action: "CREATE_VAULT", campaignId: id });
    if (result?.signature && ["confirmed", "finalized"].includes(result.status)) {
      await send(network, "POST", `/campaigns/${id}/publish`, { signature: result.signature }).catch(() => {});
    }
    await queryClient.invalidateQueries({ queryKey: ["campaign", network, id] });
  };

  const recover = useMutation({
    mutationFn: () => send<{ published: boolean; pending?: boolean; reason?: string }>(network, "POST", `/campaigns/${id}/publish`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["campaign", network, id] }),
  });

  const discard = useMutation({
    mutationFn: () => send(network, "DELETE", `/campaigns/${id}`),
    onSuccess: () => router.push(`/${network}/app/${slug}/campaigns`),
  });

  const visibility = useMutation({
    mutationFn: (hidden: boolean) => send(network, "POST", `/campaigns/${id}/visibility`, { hidden, reason: hideReason }),
  });

  if (campaign.isLoading) return <Loading label="Loading campaign" />;
  if (campaign.error || !c) return <ErrorState error={campaign.error} retry={() => campaign.refetch()} />;

  const editable = c.publication === "draft" || c.publication === "signed";
  const publicHref = `/${network}/c/${slug}/campaigns/${id}`;

  if (!editable) {
    return (
      <div className="grid gap-6">
        <PageHeader
          eyebrow={<Link href={`/${network}/app/${slug}/campaigns`}>Campaigns</Link>}
          title={c.question}
          actions={<LinkButton href={publicHref}>Open public page</LinkButton>}
        >
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={c.publication === "published" ? "lime" : c.publication === "quarantined" ? "danger" : "amber"}>{c.publication}</Badge>
            {c.publication === "published" && <StateBadge state={c.state} label={c.stateLabel} />}
          </span>
        </PageHeader>
        {c.publication === "creation_pending" && (
          <Panel className="grid gap-3">
            <Notice tone="amber">The vault creation transaction was submitted. OpenCall publishes the campaign only after verifying it on-chain.</Notice>
            {c.creationSignature && <Address network={network} address={c.creationSignature} tx />}
            <Button variant="secondary" busy={recover.isPending} onClick={() => recover.mutate()} className="justify-self-start">
              Check publication again
            </Button>
            {recover.data && !recover.data.published && <p className="text-sm text-muted">{recover.data.reason ?? "Not confirmed yet."}</p>}
            {recover.error && <p className="text-sm text-danger">{(recover.error as Error).message}</p>}
          </Panel>
        )}
        {c.quarantineReason && <Notice tone="danger" title="Quarantined">{c.quarantineReason}</Notice>}
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Vault" value={<Address network={network} address={c.vaultAddress} />} />
          <Stat label="Market" value={<Address network={network} address={c.marketAddress} />} />
          <Stat label="Authority" value={<Address network={network} address={c.authority} />} />
          <Stat label="Brief hash" value={c.briefHash ? <span className="font-mono text-sm">{c.briefHash.slice(0, 16)}…</span> : "—"} />
        </dl>
        {c.publication === "published" && <DistributionPanel campaign={c} />}
        {c.keeper && (
          <Panel className="grid gap-1 text-sm">
            <h2 className="font-medium">Launch keeper</h2>
            <p className="text-muted">
              {c.keeper.state} · {c.keeper.attempts} attempt{c.keeper.attempts === 1 ? "" : "s"}
              {c.keeper.runAfter ? ` · next check ${local(c.keeper.runAfter)}` : ""}
            </p>
            {c.keeper.lastError && <p className="text-amber">{c.keeper.lastError}</p>}
          </Panel>
        )}
        {(c.state === "trading_ended" || c.state === "resolution_pending") && (
          <Notice tone="amber">
            Trading has ended. <Link className="underline" href={`/${network}/app/${slug}/resolution/${id}`}>Resolve this market</Link>
          </Notice>
        )}
        <Panel className="grid gap-3">
          <h2 className="font-medium">Listing visibility</h2>
          <p className="text-sm text-muted">Hiding removes the campaign from discovery. Direct links, refunds and claims keep working because the vault stays on-chain.</p>
          <Field label="Reason (recorded in the audit log)">{(fid) => <Input id={fid} value={hideReason} onChange={(e) => setHideReason(e.target.value)} />}</Field>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={hideReason.trim().length < 3} busy={visibility.isPending} onClick={() => visibility.mutate(true)}>
              Hide from discovery
            </Button>
            <Button variant="ghost" disabled={hideReason.trim().length < 3} onClick={() => visibility.mutate(false)}>
              Restore listing
            </Button>
          </div>
          {visibility.isSuccess && <p className="text-sm text-lime">Visibility updated.</p>}
        </Panel>
      </div>
    );
  }

  const v = values!;
  const step = c.publication === "signed" ? 3 : preview ? 2 : 1;
  return (
    <div className="grid gap-6">
      <PageHeader eyebrow={<Link href={`/${network}/app/${slug}/campaigns`}>Campaigns</Link>} title={c.publication === "signed" ? "Publish campaign" : "Campaign draft"}>
        Edit the rules, review the exact brief, sign it with the authority wallet, then create the PREDICT vault. Any edit after signing requires a new signature.
      </PageHeader>
      <ol className="flex flex-wrap gap-2 text-sm" aria-label="Progress">
        {["Edit rules", "Review brief", "Sign and publish"].map((label, i) => (
          <li key={label} aria-current={step === i + 1 ? "step" : undefined} className={cx("rounded-md border px-3 py-1", step === i + 1 ? "border-lime text-ink" : step > i + 1 ? "border-line text-muted" : "border-line text-faint")}>
            {i + 1}. {label}
          </li>
        ))}
      </ol>
      {network === "mainnet" && <Notice tone="amber">Mainnet transactions are disabled. This draft can be reviewed but not published.</Notice>}

      <form
        className="grid gap-5 lg:grid-cols-2"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="grid content-start gap-5">
          <Field label="Question" error={errors.question}>
            {(fid) => <Textarea id={fid} value={v.question} maxLength={240} onChange={set("question")} aria-invalid={!!errors.question} />}
          </Field>
          <Field label="On-chain name" hint={`${utf8Length(v.onChainName)} of 64 bytes. Stored in the PREDICT vault.`} error={errors.onChainName}>
            {(fid, d) => <Input id={fid} value={v.onChainName} onChange={set("onChainName")} aria-describedby={d} aria-invalid={!!errors.onChainName} />}
          </Field>
          <Field label="Resolves YES if" error={errors.yesCondition}>
            {(fid) => <Textarea id={fid} value={v.yesCondition} onChange={set("yesCondition")} aria-invalid={!!errors.yesCondition} />}
          </Field>
          <Field label="Resolves NO if" error={errors.noCondition}>
            {(fid) => <Textarea id={fid} value={v.noCondition} onChange={set("noCondition")} aria-invalid={!!errors.noCondition} />}
          </Field>
          <Field label="Sources" hint="One to five https links." error={errors.sources}>
            {(fid, d) => <Textarea id={fid} value={v.sources} onChange={set("sources")} aria-describedby={d} aria-invalid={!!errors.sources} />}
          </Field>
          <Field label="Source policy" hint="Which source wins, and what happens if it is unavailable." error={errors.sourcePolicy}>
            {(fid, d) => <Textarea id={fid} value={v.sourcePolicy} onChange={set("sourcePolicy")} aria-describedby={d} aria-invalid={!!errors.sourcePolicy} />}
          </Field>
          <Field label="Postponement or cancellation rule" error={errors.postponementRule}>
            {(fid) => <Textarea id={fid} value={v.postponementRule} onChange={set("postponementRule")} aria-invalid={!!errors.postponementRule} />}
          </Field>
        </div>
        <div className="grid content-start gap-5">
          <Field label="Event cutoff" hint={v.eventCutoff ? `${utc(new Date(v.eventCutoff))}` : "Your local time, stored in UTC."} error={errors.eventCutoff}>
            {(fid, d) => <Input id={fid} type="datetime-local" value={v.eventCutoff} onChange={set("eventCutoff")} aria-describedby={d} aria-invalid={!!errors.eventCutoff} />}
          </Field>
          <Field label="Display time zone" error={errors.displayTimeZone}>
            {(fid) => (
              <Select id={fid} value={v.displayTimeZone} onChange={set("displayTimeZone")}>
                {["UTC", Intl.DateTimeFormat().resolvedOptions().timeZone].filter((z, i, a) => a.indexOf(z) === i).map((z) => (
                  <option key={z}>{z}</option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={`Funding target (${unit})`} hint="Commitments must reach this total before the market can launch. Otherwise everyone can refund." error={errors.minTotalRaw}>
            {(fid, d) => <Input id={fid} inputMode="decimal" value={v.minTotal} onChange={set("minTotal")} aria-describedby={d} aria-invalid={!!errors.minTotalRaw} />}
          </Field>
          <Field label="Commitment window (minutes)" hint={`Between ${LIMITS.minCommitSecs / 60} minute and ${LIMITS.maxCommitSecs / 86_400} days. ${Number(v.commitMinutes) > 0 ? duration(Number(v.commitMinutes) * 60) : ""}`} error={errors.commitDurationSecs}>
            {(fid, d) => <Input id={fid} type="number" min={1} value={v.commitMinutes} onChange={set("commitMinutes")} aria-describedby={d} aria-invalid={!!errors.commitDurationSecs} />}
          </Field>
          <Field label="Trading window after commitments close (minutes)" hint={`At least ${MIN_TRADING_WINDOW_SECS / 60} minutes. ${Number(v.marketMinutes) > 0 ? duration(Number(v.marketMinutes) * 60) : ""}`} error={errors.marketDurationSecs}>
            {(fid, d) => <Input id={fid} type="number" min={10} value={v.marketMinutes} onChange={set("marketMinutes")} aria-describedby={d} aria-invalid={!!errors.marketDurationSecs} />}
          </Field>
          <Field label="Resolution authority wallet" hint="This wallet signs the brief, creates the vault and alone can resolve the market. It cannot be changed later." error={errors.authority}>
            {(fid, d) => <Input id={fid} value={v.authority} onChange={set("authority")} aria-describedby={d} aria-invalid={!!errors.authority} className="font-mono text-sm" />}
          </Field>
          {save.error && !Object.keys(errors).length && <Notice tone="danger">{(save.error as Error).message}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="secondary" busy={save.isPending} disabled={!form}>
              Save draft
            </Button>
            <Button type="button" busy={review.isPending} onClick={() => review.mutate()}>
              Review market brief
            </Button>
            {c.publication === "draft" && (
              <Button type="button" variant="ghost" onClick={() => setDiscardOpen(true)}>
                Discard draft
              </Button>
            )}
          </div>
          {review.error && <Notice tone="danger">{(review.error as Error).message}</Notice>}
        </div>
      </form>

      {preview && (
        <Panel className="grid gap-4" aria-labelledby="brief-title">
          <h2 id="brief-title" className="text-lg font-medium">
            Brief to sign
          </h2>
          {preview.warnings.map((w) => (
            <Notice key={w} tone="amber">
              {w}
            </Notice>
          ))}
          <dl className="grid gap-2 text-sm sm:grid-cols-[200px_1fr]">
            <dt className="text-muted">Network</dt>
            <dd>{preview.brief.network}</dd>
            <dt className="text-muted">Commitments close</dt>
            <dd>{utc(preview.brief.plannedCommitEnd)} (planned, set by the chain clock at creation)</dd>
            <dt className="text-muted">Trading ends</dt>
            <dd>{utc(preview.brief.plannedTradingEnd)}</dd>
            <dt className="text-muted">Funding target</dt>
            <dd className="num">{formatUnits(preview.brief.minTotalRaw)}</dd>
            <dt className="text-muted">Authority</dt>
            <dd className="break-all font-mono">{preview.brief.authority}</dd>
            <dt className="text-muted">Collateral mint</dt>
            <dd className="break-all font-mono">{preview.brief.collateralMint}</dd>
            <dt className="text-muted">SHA-256</dt>
            <dd className="break-all font-mono">{preview.hash}</dd>
          </dl>
          <details className="text-sm">
            <summary className="cursor-pointer text-muted">Exact message your wallet will show</summary>
            <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-canvas p-3 text-xs">{preview.message}</pre>
          </details>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            I have read the rules. Signing records them publicly. The on-chain program does not enforce them, and I alone will resolve this market.
          </label>
          {sign.error && <Notice tone="danger">{(sign.error as Error).message}</Notice>}
          {wallet && wallet.address !== preview.brief.authority && <Notice tone="amber">The connected wallet is not the authority named in this brief.</Notice>}
          <Button disabled={!confirmed || !wallet} busy={sign.isPending} onClick={() => sign.mutate()} className="justify-self-start">
            Sign brief
          </Button>
        </Panel>
      )}

      {c.publication === "signed" && (
        <Panel className="grid gap-4">
          <h2 className="text-lg font-medium">Create the PREDICT vault</h2>
          <p className="text-sm text-muted">
            The authority wallet signs one transaction that creates the vault on {network} with the brief hash in its memo. Commitments open immediately. Brief {c.briefHash?.slice(0, 12)}…, version {c.briefVersion}.
          </p>
          {me?.wallet !== c.authority && <Notice tone="amber">Sign in with the authority wallet {short(c.authority)} to create the vault.</Notice>}
          <OperationStatus state={operation} />
          <div className="flex flex-wrap gap-2">
            <Button busy={operation.busy} disabled={network === "mainnet" || me?.wallet !== c.authority} onClick={publish}>
              Create commitment vault
            </Button>
            {c.creationSignature && (
              <Button variant="secondary" busy={recover.isPending} onClick={() => recover.mutate()}>
                Check publication
              </Button>
            )}
          </div>
          {["confirmed", "finalized"].includes(operation.phase) && <LinkButton href={publicHref}>Open the public campaign</LinkButton>}
        </Panel>
      )}

      <Dialog open={discardOpen} onClose={() => setDiscardOpen(false)} title="Discard draft">
        <p className="text-sm text-muted">The draft is deleted. The approved request stays and can be commissioned again.</p>
        {discard.error && <Notice tone="danger">{(discard.error as Error).message}</Notice>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setDiscardOpen(false)}>
            Keep draft
          </Button>
          <Button variant="danger" busy={discard.isPending} onClick={() => discard.mutate()}>
            Discard
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

function DistributionPanel({ campaign }: { campaign: CampaignDto }) {
  const { network } = useWallet();
  const [embedOpen, setEmbedOpen] = useState(false);
  const check = useMutation({
    mutationFn: () => send<{ eligible: boolean; reason: string | null; queued: boolean; nextCheckAt: string | null }>(network, "POST", `/campaigns/${campaign.id}/launch-check`),
  });
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const link = `${origin}/${network}/c/${campaign.workspaceSlug}/campaigns/${campaign.id}`;
  const embed = `<iframe src="${origin}/${network}/embed/${campaign.id}" title="${campaign.question.replaceAll('"', "&quot;")}" width="420" height="260" style="border:0" loading="lazy"></iframe>`;
  return (
    <Panel className="grid gap-3">
      <h2 className="font-medium">Share and launch</h2>
      <div className="flex flex-wrap gap-2">
        <CopyButton value={link} label="Copy campaign link" />
        <Button variant="secondary" onClick={() => setEmbedOpen((o) => !o)}>
          Get embed code
        </Button>
        {["funding", "target_met", "eligible", "launch_pending", "launch_blocked"].includes(campaign.state) && (
          <Button variant="secondary" busy={check.isPending} onClick={() => check.mutate()}>
            Check launch status
          </Button>
        )}
      </div>
      {embedOpen && (
        <div className="grid gap-2">
          <pre className="overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-canvas p-3 text-xs">{embed}</pre>
          <CopyButton value={embed} label="Copy embed code" />
        </div>
      )}
      {check.data && (
        <p className="text-sm text-muted">
          {check.data.eligible ? (check.data.queued ? "Eligible. The launch keeper is queued." : "Eligible to launch.") : (check.data.reason ?? "Not eligible yet.")}
          {check.data.nextCheckAt ? ` Next check ${local(check.data.nextCheckAt)}.` : ""}
        </p>
      )}
      {check.error && <p className="text-sm text-danger">{(check.error as Error).message}</p>}
    </Panel>
  );
}

export function CommissionPicker({ slug }: { slug: string }) {
  const { network, me } = useWallet();
  const ws = useOperatorWorkspace(slug);
  const requests = useQuery({ queryKey: ["ws-requests", network, ws?.id, me?.wallet], queryFn: () => get<RequestDto[]>(network, `/workspaces/${ws!.id}/requests`), enabled: !!ws });
  if (!ws) return null;
  const approved = requests.data?.filter((r) => r.status === "approved") ?? [];
  return (
    <div className="grid gap-6">
      <PageHeader eyebrow={<Link href={`/${network}/app/${slug}/campaigns`}>Campaigns</Link>} title="Create campaign">
        Every campaign starts from an approved member request, so the public page can show where the question came from. Choose one to commission.
      </PageHeader>
      {requests.isLoading ? (
        <Loading />
      ) : approved.length ? (
        <ul className="grid gap-2">
          {approved.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
              <span className="min-w-0">
                {r.question}
                <span className="block text-xs text-faint">
                  Cutoff {utc(r.eventCutoff)} · {r.campaigns.length ? `${r.campaigns.length} campaign(s) already` : "not commissioned"}
                </span>
              </span>
              <LinkButton variant="secondary" href={`/${network}/app/${slug}/requests/${r.id}`}>
                Commission this request
              </LinkButton>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="No approved requests yet." action={<LinkButton href={`/${network}/app/${slug}/requests`}>Review requests</LinkButton>} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------- resolution */

interface EvidenceItem {
  id: string;
  author: string;
  sourceUrl: string;
  observedAt: string;
  summary: string;
  contentHash: string;
  proposedSide: "yes" | "no";
  status: "pending" | "approved" | "rejected";
  createdAt: string;
}
interface EvidenceList {
  evidence: EvidenceItem[];
  resolutions: { id: string; authority: string; side: string; rationale: string; resultingSignature: string | null; createdAt: string }[];
}

export function ResolutionQueue({ slug }: { slug: string }) {
  const { network, me } = useWallet();
  const ws = useOperatorWorkspace(slug);
  const campaigns = useQuery({
    queryKey: ["ws-campaigns", network, ws?.id, me?.wallet, "resolution"],
    queryFn: () => get<CampaignSummaryDto[]>(network, `/workspaces/${ws!.id}/campaigns?limit=50&state=live,trading_ended,resolution_pending,resolved`),
    enabled: !!ws,
  });
  if (!ws) return null;
  const rows = campaigns.data ?? [];
  return (
    <div className="grid gap-6">
      <PageHeader title="Resolution">Only the market&apos;s on-chain authority can resolve it, after trading ends. Resolution is final.</PageHeader>
      {campaigns.isLoading ? (
        <Loading />
      ) : rows.length ? (
        <ul className="grid gap-2">
          {rows.map((c) => (
            <li key={c.id}>
              <Link href={`/${network}/app/${slug}/resolution/${c.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line px-4 py-3 hover:border-line-strong">
                <span>{c.question}</span>
                <span className="flex items-center gap-2 text-sm text-muted">
                  {c.marketEndTs && <span>ends {utc(new Date(c.marketEndTs * 1000))}</span>}
                  <StateBadge state={c.state} label={c.stateLabel} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="No launched markets yet." />
      )}
    </div>
  );
}

export function ResolutionDesk({ slug, id }: { slug: string; id: string }) {
  const { network, me, wallet } = useWallet();
  const queryClient = useQueryClient();
  const campaign = useQuery({ queryKey: ["campaign", network, id, me?.wallet], queryFn: () => get<CampaignDto>(network, `/campaigns/${id}`), refetchInterval: 15_000 });
  const evidence = useQuery({ queryKey: ["evidence", network, id, me?.wallet], queryFn: () => get<EvidenceList>(network, `/campaigns/${id}/evidence`) });
  const [side, setSide] = useState<"yes" | "no" | null>(null);
  const [rationale, setRationale] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [context, setContext] = useState<{ message: string; conflicts: { id: string; sourceUrl: string; proposedSide: string }[] } | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [finalOpen, setFinalOpen] = useState(false);
  const operation = useOperation();

  const reviewEvidence = useMutation({
    mutationFn: (input: { id: string; status: "approved" | "rejected" }) => send(network, "PATCH", `/evidence/${input.id}/review`, { status: input.status }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["evidence", network, id] }),
  });
  const prepare = useMutation({
    mutationFn: () => send<{ message: string; conflicts: { id: string; sourceUrl: string; proposedSide: string }[] }>(network, "POST", `/campaigns/${id}/resolution-preview`, { side, rationale, evidenceIds: selected }),
    onSuccess: (ctx) => {
      setContext(ctx);
      setAcknowledged(false);
      setFinalOpen(true);
    },
  });
  const resolve = useMutation({
    mutationFn: async () => {
      if (!wallet) throw new Error("Connect the authority wallet.");
      let signature: Uint8Array;
      try {
        signature = await wallet.signMessage(new TextEncoder().encode(context!.message));
      } catch (e) {
        if (declined(e)) throw new Error("Signature declined. The market was not resolved.");
        throw e;
      }
      const intent = await send<{ id: string }>(network, "POST", `/campaigns/${id}/resolution-intent`, {
        side,
        rationale,
        evidenceIds: selected,
        signature: bs58.encode(signature),
        acknowledgedConflict: acknowledged,
      });
      setFinalOpen(false);
      return operation.run({ action: "RESOLVE", campaignId: id, resolutionIntentId: intent.id });
    },
    onSettled: () => queryClient.invalidateQueries(),
  });

  if (campaign.isLoading) return <Loading />;
  if (campaign.error || !campaign.data) return <ErrorState error={campaign.error} retry={() => campaign.refetch()} />;
  const c = campaign.data;
  const market = c.market;
  const ended = !!market && !!c.chainNow && c.chainNow >= market.endTs;
  const isAuthority = me?.wallet === market?.authority;
  const items = evidence.data?.evidence ?? [];

  return (
    <div className="grid gap-6">
      <PageHeader eyebrow={<Link href={`/${network}/app/${slug}/resolution`}>Resolution</Link>} title={c.question}>
        <span className="flex flex-wrap items-center gap-2">
          <StateBadge state={c.state} label={c.stateLabel} />
          {market && <span>Trading ends {utc(new Date(market.endTs * 1000))}</span>}
        </span>
      </PageHeader>
      {c.brief && (
        <Panel className="grid gap-3 text-sm">
          <h2 className="font-medium">Signed rules</h2>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-wide text-faint">Resolves YES if</dt>
              <dd className="mt-1 whitespace-pre-wrap">{String(c.brief.yesCondition)}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-faint">Resolves NO if</dt>
              <dd className="mt-1 whitespace-pre-wrap">{String(c.brief.noCondition)}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-faint">Source policy</dt>
              <dd className="mt-1 whitespace-pre-wrap">{String(c.brief.sourcePolicy)}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-faint">Postponement</dt>
              <dd className="mt-1 whitespace-pre-wrap">{String(c.brief.postponementRule)}</dd>
            </div>
          </dl>
        </Panel>
      )}

      <section className="grid gap-3" aria-labelledby="evidence-title">
        <h2 id="evidence-title" className="text-lg font-medium">
          Submitted evidence
        </h2>
        {evidence.isLoading ? (
          <Loading />
        ) : items.length ? (
          <ul className="grid gap-2">
            {items.map((e) => (
              <li key={e.id} className="grid gap-2 rounded-xl border border-line px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={e.proposedSide}>{e.proposedSide.toUpperCase()}</Badge>
                  <Badge tone={e.status === "approved" ? "lime" : e.status === "rejected" ? "danger" : "neutral"}>{e.status}</Badge>
                  <span className="text-faint">
                    {short(e.author)} · observed {utc(e.observedAt)}
                  </span>
                </div>
                <p className="whitespace-pre-wrap">{e.summary}</p>
                <a href={e.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="break-all underline">
                  {e.sourceUrl}
                </a>
                <div className="flex flex-wrap items-center gap-3">
                  {e.status === "pending" && (
                    <>
                      <Button variant="secondary" onClick={() => reviewEvidence.mutate({ id: e.id, status: "approved" })}>
                        Accept as reviewed
                      </Button>
                      <Button variant="ghost" onClick={() => reviewEvidence.mutate({ id: e.id, status: "rejected" })}>
                        Reject
                      </Button>
                    </>
                  )}
                  {isAuthority && (
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={selected.includes(e.id)} onChange={(ev) => setSelected(ev.target.checked ? [...selected, e.id] : selected.filter((x) => x !== e.id))} />
                      Cite in resolution
                    </label>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="No evidence submitted yet." />
        )}
      </section>

      {market?.resolved ? (
        <Notice tone="lime" title="Resolved">
          This market resolved {market.winningSide === 1 ? "YES" : market.winningSide === 2 ? "NO" : ""}. Winners can claim from the public campaign page.
        </Notice>
      ) : !market ? (
        <Notice>The market has not launched, so there is nothing to resolve.</Notice>
      ) : (
        <Panel className="grid gap-4">
          <h2 className="text-lg font-medium">Resolve market</h2>
          {!ended && <Notice tone="amber">Resolution opens when trading ends{c.chainNow ? `, in ${duration(market.endTs - c.chainNow)}` : ""}.</Notice>}
          {!isAuthority && <Notice tone="amber">Only the on-chain market authority can resolve this market. Authority: {short(market.authority)}.</Notice>}
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm text-muted">Outcome</legend>
            <div className="flex gap-2">
              {(["yes", "no"] as const).map((s) => (
                <label key={s} className={cx("flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-4", side === s ? (s === "yes" ? "border-yes text-yes" : "border-no text-no") : "border-line")}>
                  <input type="radio" name="side" value={s} checked={side === s} onChange={() => setSide(s)} className="sr-only" />
                  {s.toUpperCase()}
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Rationale (public)" hint="Explain how the signed rules and the evidence lead to this outcome.">
            {(fid, d) => <Textarea id={fid} value={rationale} maxLength={3000} onChange={(e) => setRationale(e.target.value)} aria-describedby={d} />}
          </Field>
          {prepare.error && <Notice tone="danger">{(prepare.error as Error).message}</Notice>}
          <Button disabled={!ended || !isAuthority || !side || rationale.trim().length < 10} busy={prepare.isPending} onClick={() => prepare.mutate()} className="justify-self-start">
            Review resolution
          </Button>
          <OperationStatus state={operation} />
          {["confirmed", "finalized"].includes(operation.phase) && <Notice tone="lime">Outcome confirmed on Solana.</Notice>}
          {resolve.error && <Notice tone="danger">{(resolve.error as Error).message}</Notice>}
        </Panel>
      )}

      <Dialog open={finalOpen} onClose={() => setFinalOpen(false)} title={`Resolve ${side?.toUpperCase()}?`}>
        <Notice tone="danger">{COPY.resolveConfirm(side === "yes" ? "YES" : "NO")} PREDICT has no dispute or reversal. Holders of the other outcome token receive nothing.</Notice>
        {context && context.conflicts.length > 0 && (
          <div className="grid gap-2 text-sm">
            <Notice tone="amber">Reviewed evidence argues for the other outcome:</Notice>
            {context.conflicts.map((cf) => (
              <a key={cf.id} href={cf.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="break-all underline">
                {cf.sourceUrl}
              </a>
            ))}
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />I reviewed the conflicting evidence and still choose {side?.toUpperCase()}.
            </label>
          </div>
        )}
        <p className="text-sm text-muted">You will sign a message recording your choice and rationale, then a transaction that resolves the market.</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setFinalOpen(false)}>
            Cancel
          </Button>
          <Button variant="danger" busy={resolve.isPending} disabled={!!context?.conflicts.length && !acknowledged} onClick={() => resolve.mutate()}>
            Resolve {side?.toUpperCase()}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

/* -------------------------------------------------------------- analytics */

interface Analytics {
  cohort: { basis: string; from: string | null; to: string | null };
  funnel: { requested: number; approved: number; published: number; launched: number; traded: number; resolved: number };
  conversion: { requestToLaunch: { numerator: number; denominator: number }; funding: { numerator: number; denominator: number; pending: number } };
  activity: { activeWallets: number; commitments: number; trades: number; directSwaps: number; volumeRaw: string; feeDaoRaw: string | null; feeCreatorRaw: string | null; unknownFeeTrades: number; feesComplete: boolean; refunds: number };
  operators: { withTwoOrMoreCampaigns: number; total: number; qa: boolean };
  coverage: { gaps: number; unfinalizedEvents: number; lastIndexedAt: string | null };
  campaigns: { id: string; question: string; state: string; committedRaw: string; trades: number; volumeRaw: string; wallets: number }[];
}

/** A fee total is a lower bound when some trades' fees could not be decoded. */
const feeValue = (raw: string | null, complete: boolean) => (raw === null ? "Unknown" : complete ? formatUnits(raw) : `At least ${formatUnits(raw)}`);
const feeHint = (unknown: number) => (unknown ? `${unknown} trade${unknown === 1 ? "" : "s"} with an unknown fee are not included.` : undefined);
const ratio = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}% (${n} of ${d})` : "No data yet");

export function AnalyticsView({ slug }: { slug: string }) {
  const { network } = useWallet();
  const ws = useOperatorWorkspace(slug);
  const [range, setRange] = useState<"all" | "30" | "7">("all");
  const [attribution, setAttribution] = useState<"all" | "app" | "external">("all");
  const params = new URLSearchParams({ attribution });
  if (range !== "all") params.set("from", new Date(Date.now() - Number(range) * 86_400_000).toISOString());
  const query = useQuery({ queryKey: ["analytics", network, ws?.id, range, attribution], queryFn: () => request<Analytics>(network, `/workspaces/${ws!.id}/analytics?${params}`), enabled: !!ws });
  const unit = useUnit();
  if (!ws) return null;
  const a = query.data?.data;
  return (
    <div className="grid gap-6">
      <PageHeader
        title="Analytics"
        actions={
          <a className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm hover:bg-raised" href={`/api/v1/${network}/workspaces/${ws.id}/analytics.csv?${params}`} download>
            Download CSV
          </a>
        }
      >
        Computed from indexed, confirmed {network} transactions. Unknown values are shown as unknown, never as zero.
      </PageHeader>
      <div className="flex flex-wrap gap-3">
        <label className="grid gap-1 text-sm">
          <span className="text-muted">Requests created</span>
          <Select value={range} onChange={(e) => setRange(e.target.value as typeof range)}>
            <option value="all">All time</option>
            <option value="30">Last 30 days</option>
            <option value="7">Last 7 days</option>
          </Select>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-muted">Transactions</span>
          <Select value={attribution} onChange={(e) => setAttribution(e.target.value as typeof attribution)}>
            <option value="all">All</option>
            <option value="app">Through OpenCall</option>
            <option value="external">Outside OpenCall</option>
          </Select>
        </label>
      </div>
      {query.isLoading ? (
        <Loading />
      ) : query.error || !a ? (
        <ErrorState error={query.error} retry={() => query.refetch()} />
      ) : (
        <>
          <p className="text-xs text-faint">
            {a.cohort.basis} As of {local(query.data!.meta.asOf)}. Last indexed {a.coverage.lastIndexedAt ? local(a.coverage.lastIndexedAt) : "never"}.
            {a.coverage.gaps > 0 ? ` ${a.coverage.gaps} index gap(s) open: totals may be incomplete.` : ""}
          </p>
          <section aria-labelledby="funnel" className="grid gap-3">
            <h2 id="funnel" className="font-medium">
              Request funnel
            </h2>
            <ol className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {(
                [
                  ["Requested", a.funnel.requested],
                  ["Approved", a.funnel.approved],
                  ["Published", a.funnel.published],
                  ["Launched", a.funnel.launched],
                  ["Traded", a.funnel.traded],
                  ["Resolved", a.funnel.resolved],
                ] as const
              ).map(([label, n]) => (
                <li key={label} className="rounded-xl border border-line p-4">
                  <p className="text-xs text-faint">{label}</p>
                  <p className="num text-2xl">{n}</p>
                </li>
              ))}
            </ol>
          </section>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Request to launch" value={ratio(a.conversion.requestToLaunch.numerator, a.conversion.requestToLaunch.denominator)} />
            <Stat label="Funding success" value={ratio(a.conversion.funding.numerator, a.conversion.funding.denominator)} hint={a.conversion.funding.pending ? `${a.conversion.funding.pending} still funding` : undefined} />
            <Stat label="Active wallets" value={a.activity.activeWallets} />
            <Stat label={`Trading volume (${unit})`} value={formatUnits(a.activity.volumeRaw)} hint={`${a.activity.trades} trades, ${a.activity.directSwaps} outcome-to-outcome`} />
            <Stat label="Commitments" value={a.activity.commitments} />
            <Stat label="Refunds" value={a.activity.refunds} />
            <Stat label={`Fees to DAO (${unit})`} value={feeValue(a.activity.feeDaoRaw, a.activity.feesComplete)} hint={feeHint(a.activity.unknownFeeTrades)} />
            <Stat label={`Fees to creator (${unit})`} value={feeValue(a.activity.feeCreatorRaw, a.activity.feesComplete)} hint={feeHint(a.activity.unknownFeeTrades)} />
            <Stat
              label="Repeat operators"
              value={a.operators.qa ? "Not counted" : ratio(a.operators.withTwoOrMoreCampaigns, a.operators.total)}
              hint={a.operators.qa ? "This is a QA workspace: its campaigns are tests." : "Wallets that published two or more campaigns here."}
            />
          </dl>
          {a.activity.commitments + a.activity.trades + a.activity.refunds === 0 && <Empty title="No confirmed activity in this date range." />}
          {a.campaigns.length > 0 && (
            <div className="overflow-x-auto rounded-card border border-line">
              <table className="w-full min-w-[640px] text-sm">
                <caption className="sr-only">Campaign metrics</caption>
                <thead className="text-left text-xs uppercase tracking-wide text-faint">
                  <tr>
                    <th className="px-4 py-3 font-normal">Campaign</th>
                    <th className="px-4 py-3 font-normal">State</th>
                    <th className="px-4 py-3 text-right font-normal">Committed</th>
                    <th className="px-4 py-3 text-right font-normal">Trades</th>
                    <th className="px-4 py-3 text-right font-normal">Volume</th>
                    <th className="px-4 py-3 text-right font-normal">Wallets</th>
                  </tr>
                </thead>
                <tbody>
                  {a.campaigns.map((c) => (
                    <tr key={c.id} className="border-t border-line">
                      <td className="max-w-72 truncate px-4 py-3">
                        <Link href={`/${network}/app/${slug}/campaigns/${c.id}`} className="underline decoration-line-strong">
                          {c.question}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-muted">{c.state.replaceAll("_", " ")}</td>
                      <td className="num px-4 py-3 text-right">{formatUnits(c.committedRaw)}</td>
                      <td className="num px-4 py-3 text-right">{c.trades}</td>
                      <td className="num px-4 py-3 text-right">{formatUnits(c.volumeRaw)}</td>
                      <td className="num px-4 py-3 text-right">{c.wallets}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- settings */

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
