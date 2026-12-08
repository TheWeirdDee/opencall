"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CATEGORIES, COPY, requestFieldsSchema, type CampaignSummaryDto, type CommentDto, type RequestDto, type WorkspaceDto } from "@opencall/shared";
import { ApiError, get, send } from "@/lib/api";
import { cutoffFromInput, short, toLocalInput, utc } from "@/lib/format";
import { CampaignCard, RequestRow, RequestStatus } from "./lists";
import { useWallet } from "./providers";
import { Badge, Button, CopyButton, Empty, ErrorState, Field, Input, LinkButton, Loading, Notice, Panel, Select, Textarea } from "./ui";

export function useWorkspace(slug: string) {
  const { network, me } = useWallet();
  return useQuery({ queryKey: ["workspace", network, slug, me?.wallet], queryFn: () => get<WorkspaceDto>(network, `/workspaces/${slug}`) });
}

export function CommunityView({ slug }: { slug: string }) {
  const { network, me, ensureSession } = useWallet();
  const router = useRouter();
  const queryClient = useQueryClient();
  const workspace = useWorkspace(slug);
  const ws = workspace.data;
  const campaigns = useQuery({ queryKey: ["ws-campaigns", network, ws?.id], queryFn: () => get<CampaignSummaryDto[]>(network, `/workspaces/${ws!.id}/campaigns`), enabled: !!ws });
  const requests = useQuery({ queryKey: ["ws-requests", network, ws?.id, me?.wallet], queryFn: () => get<RequestDto[]>(network, `/workspaces/${ws!.id}/requests`), enabled: !!ws });
  const follow = useMutation({
    mutationFn: async () => {
      await ensureSession();
      return send(network, ws!.following ? "DELETE" : "PUT", `/follows/workspace/${ws!.id}`);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["workspace", network, slug] }),
  });

  // A renamed community keeps working at its old address; show the current one.
  useEffect(() => {
    if (ws && ws.slug !== slug) router.replace(`/${network}/c/${ws.slug}`);
  }, [ws, slug, network, router]);

  if (workspace.isLoading) return <Loading label="Loading community" />;
  if (workspace.error || !ws) return <ErrorState error={workspace.error} retry={() => workspace.refetch()} />;
  const url = typeof window !== "undefined" ? `${window.location.origin}/${network}/c/${ws.slug}` : "";

  return (
    <div className="grid gap-10">
      <header className="grid gap-5 border-b border-line pb-8" style={{ borderColor: `${ws.accent}55` }}>
        <div className="flex items-center gap-4">
          {ws.logoUrl ? (
            <img src={ws.logoUrl} alt="" width={64} height={64} className="rounded-2xl" />
          ) : (
            <div className="grid h-16 w-16 place-items-center rounded-2xl font-display text-3xl text-canvas" style={{ background: ws.accent }} aria-hidden>
              {ws.name.slice(0, 1)}
            </div>
          )}
          <div>
            <h1 className="font-display text-4xl tracking-tight sm:text-5xl">{ws.name}</h1>
            {ws.status === "archived" && <Badge tone="amber">Archived: not taking new requests</Badge>}
          </div>
        </div>
        {ws.description && <p className="max-w-2xl whitespace-pre-wrap text-muted">{ws.description}</p>}
        <dl className="flex flex-wrap gap-6 text-sm">
          <div>
            <dt className="text-faint">Requests</dt>
            <dd className="num text-ink">{ws.stats.requests}</dd>
          </div>
          <div>
            <dt className="text-faint">Published campaigns</dt>
            <dd className="num text-ink">{ws.stats.campaigns}</dd>
          </div>
          <div>
            <dt className="text-faint">Launched markets</dt>
            <dd className="num text-ink">{ws.stats.launched}</dd>
          </div>
          <div>
            <dt className="text-faint">Following wallets</dt>
            <dd className="num text-ink">{ws.stats.followers}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-2">
          {ws.status === "active" && <LinkButton href={`/${network}/c/${ws.slug}/requests/new`}>Request a market</LinkButton>}
          <Button variant="secondary" busy={follow.isPending} onClick={() => follow.mutate()}>
            {ws.following ? "Following" : "Follow community"}
          </Button>
          {url && <CopyButton value={url} label="Share community" />}
          {ws.role && (
            <LinkButton variant="ghost" href={`/${network}/app/${ws.slug}`}>
              Operator dashboard
            </LinkButton>
          )}
        </div>
        {follow.error && <p className="text-sm text-danger">{(follow.error as Error).message}</p>}
      </header>

      <section aria-labelledby="campaigns-title" className="grid gap-4">
        <h2 id="campaigns-title" className="text-xl font-medium">
          Campaigns
        </h2>
        {campaigns.isLoading ? (
          <Loading />
        ) : campaigns.error ? (
          <ErrorState error={campaigns.error} retry={() => campaigns.refetch()} />
        ) : campaigns.data?.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {campaigns.data.map((c) => (
              <CampaignCard key={c.id} network={network} campaign={c} />
            ))}
          </div>
        ) : (
          <Empty title="No published campaigns yet." />
        )}
      </section>

      <section aria-labelledby="requests-title" className="grid gap-4">
        <h2 id="requests-title" className="text-xl font-medium">
          Market requests
        </h2>
        {requests.isLoading ? (
          <Loading />
        ) : requests.error ? (
          <ErrorState error={requests.error} retry={() => requests.refetch()} />
        ) : requests.data?.length ? (
          <ul className="grid gap-2">
            {requests.data.map((r) => (
              <RequestRow key={r.id} request={r} href={`/${network}/c/${ws.slug}/requests/${r.id}`} />
            ))}
          </ul>
        ) : (
          <Empty title="No market requests yet. Ask the first question." action={ws.status === "active" && <LinkButton href={`/${network}/c/${ws.slug}/requests/new`}>Request a market</LinkButton>} />
        )}
      </section>
    </div>
  );
}

const emptyRequest = { question: "", context: "", category: "community" as (typeof CATEGORIES)[number], source: "", excerpt: "", proposedYes: "", proposedNo: "", eventCutoff: "" };

export function RequestForm({ slug, initial, requestId, revision }: { slug: string; initial?: typeof emptyRequest; requestId?: string; revision?: number }) {
  const { network, ensureSession, me } = useWallet();
  const router = useRouter();
  const queryClient = useQueryClient();
  const workspace = useWorkspace(slug);
  const [form, setForm] = useState(initial ?? emptyRequest);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<RequestDto | null>(null);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  const submit = useMutation({
    mutationFn: async (cutoffText: string) => {
      const cutoff = cutoffFromInput(cutoffText);
      const body = {
        question: form.question,
        context: form.context,
        category: form.category,
        sources: form.source
          .split(/\s+/)
          .map((s) => s.trim())
          .filter(Boolean),
        excerpt: form.excerpt,
        proposedYes: form.proposedYes,
        proposedNo: form.proposedNo,
        eventCutoff: cutoff.iso ?? "",
      };
      const parsed = requestFieldsSchema.safeParse(body);
      if (!parsed.success || cutoff.error) {
        const found: Record<string, string> = parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]));
        if (cutoff.error) found.eventCutoff = cutoff.error;
        setErrors(found);
        throw new Error("Check the highlighted fields.");
      }
      setErrors({});
      if (!requestId && !workspace.data) throw new Error(workspace.isError ? "This community could not be found. Check the link and try again." : "The community is still loading. Try again in a moment.");
      await ensureSession();
      return requestId
        ? send<RequestDto>(network, "PATCH", `/requests/${requestId}`, { ...parsed.data, revision })
        : send<RequestDto>(network, "POST", `/workspaces/${workspace.data!.id}/requests`, parsed.data);
    },
    onSuccess: (request) => {
      setDone(request);
      void queryClient.invalidateQueries();
      if (requestId) router.push(`/${network}/c/${slug}/requests/${request.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && Array.isArray(e.details)) {
        setErrors(Object.fromEntries((e.details as { field: string; message: string }[]).map((d) => [d.field.split(".")[0], d.message])));
      }
    },
  });

  if (done && !requestId) {
    return (
      <Panel className="grid gap-4">
        <Notice tone="lime">Request submitted for community review.</Notice>
        {done.duplicates.length > 0 && <Notice tone="amber">A similar question with the same cutoff already exists in this community. Moderators will see both.</Notice>}
        <div className="flex flex-wrap gap-2">
          <LinkButton href={`/${network}/c/${slug}/requests/${done.id}`}>View request</LinkButton>
          <LinkButton variant="secondary" href={`/${network}/c/${slug}`}>
            Back to community
          </LinkButton>
        </div>
      </Panel>
    );
  }

  return (
    <form
      className="grid max-w-2xl gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        // Read the field itself: browser autofill and some date pickers set it without an input event.
        const field = e.currentTarget.elements.namedItem("eventCutoff") as HTMLInputElement | null;
        const cutoffText = field?.value ?? form.eventCutoff;
        if (cutoffText !== form.eventCutoff) setForm((f) => ({ ...f, eventCutoff: cutoffText }));
        submit.mutate(cutoffText);
      }}
      noValidate
    >
      <Notice title="Example of a good request">
        <span className="grid gap-1">
          <span>
            <strong>Question:</strong> Will proposal 42 pass by 16 December 2026, 18:00 UTC?
          </span>
          <span>
            <strong>Source:</strong> the community&apos;s official governance results page, for example https://snapshot.box/#/s:yourdao.eth
          </span>
          <span>
            <strong>Resolves YES if:</strong> the results page shows proposal 42 as passed before the cutoff. <strong>NO if:</strong> it is rejected, withdrawn or still open at the cutoff.
          </span>
        </span>
      </Notice>
      <Field label="Question" hint="A binary question that can be answered YES or NO, naming the date. 10 to 240 characters." error={errors.question}>
        {(id, d) => <Input id={id} value={form.question} onChange={set("question")} maxLength={240} aria-describedby={d} aria-invalid={!!errors.question} required />}
      </Field>
      <Field label="Category" error={errors.category}>
        {(id) => (
          <Select id={id} value={form.category} onChange={set("category")}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c[0].toUpperCase() + c.slice(1)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Event cutoff" hint={`Entered in your local time and stored in UTC.${cutoffFromInput(form.eventCutoff).iso ? ` ${utc(cutoffFromInput(form.eventCutoff).iso!)}.` : ""}`} error={errors.eventCutoff}>
        {(id, d) => <Input id={id} name="eventCutoff" type="datetime-local" value={form.eventCutoff} onChange={set("eventCutoff")} aria-describedby={d} aria-invalid={!!errors.eventCutoff} required />}
      </Field>
      <Field label="Source URLs" hint="One to five https links, separated by spaces or new lines. OpenCall never fetches them." error={errors.sources}>
        {(id, d) => <Textarea id={id} value={form.source} onChange={set("source")} aria-describedby={d} aria-invalid={!!errors.sources} placeholder="https://" />}
      </Field>
      <Field label="Resolves YES if" error={errors.proposedYes}>
        {(id) => <Textarea id={id} value={form.proposedYes} onChange={set("proposedYes")} aria-invalid={!!errors.proposedYes} />}
      </Field>
      <Field label="Resolves NO if" error={errors.proposedNo}>
        {(id) => <Textarea id={id} value={form.proposedNo} onChange={set("proposedNo")} aria-invalid={!!errors.proposedNo} />}
      </Field>
      <Field label="Context (optional)" error={errors.context}>
        {(id) => <Textarea id={id} value={form.context} onChange={set("context")} maxLength={3000} />}
      </Field>
      <Field label="Quoted excerpt from the source (optional)" error={errors.excerpt}>
        {(id) => <Textarea id={id} value={form.excerpt} onChange={set("excerpt")} maxLength={500} />}
      </Field>
      <Notice>Avoid questions about private individuals, harm, or anything illegal. Moderators decline ambiguous questions.</Notice>
      {submit.error && <Notice tone="danger">{(submit.error as Error).message}</Notice>}
      <Button type="submit" busy={submit.isPending} className="justify-self-start">
        {requestId ? "Save revision" : me ? "Submit market request" : "Connect wallet and submit"}
      </Button>
    </form>
  );
}

export function RequestDetail({ slug, id }: { slug: string; id: string }) {
  const { network, me, ensureSession } = useWallet();
  const queryClient = useQueryClient();
  const request = useQuery({ queryKey: ["request", network, id, me?.wallet], queryFn: () => get<RequestDto>(network, `/requests/${id}`) });
  const comments = useQuery({ queryKey: ["comments", network, id], queryFn: () => get<CommentDto[]>(network, `/requests/${id}/comments`) });
  const [comment, setComment] = useState("");
  const [editing, setEditing] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["request", network, id] });
  const support = useMutation({
    mutationFn: async () => {
      await ensureSession();
      return send(network, request.data!.supported ? "DELETE" : "PUT", `/requests/${id}/support`);
    },
    onSuccess: refresh,
  });
  const follow = useMutation({
    mutationFn: async () => {
      await ensureSession();
      return send(network, request.data!.following ? "DELETE" : "PUT", `/follows/request/${id}`);
    },
    onSuccess: refresh,
  });
  const post = useMutation({
    mutationFn: async () => {
      await ensureSession();
      return send(network, "POST", `/requests/${id}/comments`, { body: comment });
    },
    onSuccess: () => {
      setComment("");
      void queryClient.invalidateQueries({ queryKey: ["comments", network, id] });
    },
  });
  const remove = useMutation({
    mutationFn: (commentId: string) => send(network, "DELETE", `/comments/${commentId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["comments", network, id] }),
  });
  const report = useMutation({
    mutationFn: async (target: { targetType: "request" | "comment"; targetId: string }) => {
      await ensureSession();
      return send(network, "POST", "/reports", { ...target, reason: "Reported from the request page for moderator review." });
    },
  });

  if (request.isLoading) return <Loading label="Loading request" />;
  if (request.error || !request.data) return <ErrorState error={request.error} retry={() => request.refetch()} />;
  const r = request.data;
  const isAuthor = me?.wallet === r.author;

  if (editing) {
    return (
      <div className="grid gap-6">
        <h1 className="text-2xl font-medium">Revise request</h1>
        <p className="text-sm text-muted">Revisions are kept. {r.status === "approved" ? "An approved request goes back for review." : ""}</p>
        <RequestForm
          slug={slug}
          requestId={r.id}
          revision={r.revision}
          initial={{ question: r.question, context: r.context, category: r.category as (typeof CATEGORIES)[number], source: r.sources.join("\n"), excerpt: r.excerpt, proposedYes: r.proposedYes, proposedNo: r.proposedNo, eventCutoff: toLocalInput(r.eventCutoff) }}
        />
      </div>
    );
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
      <article className="grid min-w-0 content-start gap-6">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Link href={`/${network}/c/${slug}`} className="text-muted hover:text-ink">
            Community
          </Link>
          <RequestStatus status={r.status} />
          <span className="text-faint">Revision {r.revision}</span>
        </div>
        <h1 className="font-display text-4xl leading-tight tracking-tight">{r.question}</h1>
        {r.status === "declined" && <Notice tone="danger">This request was declined: {r.decisionReason}.</Notice>}
        {r.duplicates.length > 0 && <Notice tone="amber">A similar request with the same cutoff exists in this community.</Notice>}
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
              <dt className="text-xs uppercase tracking-wide text-faint">Category</dt>
              <dd className="mt-1 capitalize">{r.category}</dd>
            </div>
          </dl>
          {r.context && <p className="whitespace-pre-wrap text-muted">{r.context}</p>}
          <div className="grid gap-1">
            <p className="text-xs uppercase tracking-wide text-faint">Sources</p>
            {r.sources.map((s) => (
              <a key={s} href={s} target="_blank" rel="noopener noreferrer nofollow" className="break-all underline">
                {s}
              </a>
            ))}
            {r.excerpt && <blockquote className="mt-2 border-l-2 border-line-strong pl-3 text-muted">{r.excerpt}</blockquote>}
          </div>
          <p className="text-xs text-faint">
            Requested by {short(r.author)} on {utc(r.createdAt)}
            {r.decidedAt ? `. Decided ${utc(r.decidedAt)}.` : "."}
          </p>
        </Panel>
        {r.campaigns.length > 0 && (
          <section className="grid gap-2">
            <h2 className="font-medium">Campaigns from this request</h2>
            {r.campaigns.map((c) => (
              <Link key={c.id} href={`/${network}/c/${slug}/campaigns/${c.id}`} className="rounded-xl border border-line px-4 py-3 hover:border-line-strong">
                {c.question} <span className="text-faint">· {c.state}</span>
              </Link>
            ))}
          </section>
        )}
        <section aria-labelledby="comments" className="grid gap-3">
          <h2 id="comments" className="font-medium">
            Comments
          </h2>
          {comments.data?.length === 0 && <p className="text-sm text-faint">No comments yet.</p>}
          <ul className="grid gap-2">
            {comments.data?.map((c) => (
              <li key={c.id} className="rounded-xl border border-line px-4 py-3 text-sm">
                <p className="text-xs text-faint">
                  {short(c.author)} · {utc(c.createdAt)}
                  {c.revision > 1 ? " · edited" : ""}
                </p>
                {c.removed ? <p className="mt-1 italic text-faint">This comment was removed.</p> : <p className="mt-1 whitespace-pre-wrap">{c.body}</p>}
                {!c.removed && me && (
                  <div className="mt-1 flex gap-2">
                    {me.wallet === c.author && (
                      <button type="button" className="text-xs text-muted underline" onClick={() => remove.mutate(c.id)}>
                        Delete
                      </button>
                    )}
                    {me.wallet !== c.author && (
                      <button type="button" className="text-xs text-muted underline" onClick={() => report.mutate({ targetType: "comment", targetId: c.id })}>
                        Report
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (comment.trim()) post.mutate();
            }}
          >
            <Field label="Add a comment">{(fid) => <Textarea id={fid} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} />}</Field>
            {post.error && <p className="text-sm text-danger">{(post.error as Error).message}</p>}
            <Button type="submit" variant="secondary" busy={post.isPending} className="justify-self-start">
              {me ? "Post comment" : COPY.connect}
            </Button>
          </form>
        </section>
      </article>
      <aside className="grid content-start gap-3">
        {me?.memberships.some((m) => m.slug === slug) && (
          <Panel className="grid gap-3 border-lime/40">
            <p className="font-medium">You run this community</p>
            <p className="text-sm text-muted">
              {r.status === "approved"
                ? "This request is approved. Commission it to create the market."
                : r.status === "declined"
                  ? "You declined this request."
                  : "Review it: approve it to turn it into a market, or decline it with a reason the requester can read."}
            </p>
            {r.status !== "declined" && (
              <Link
                href={`/${network}/app/${slug}/requests/${r.id}`}
                className="inline-flex min-h-11 items-center justify-center rounded-md bg-lime px-5 text-sm font-medium text-lime-ink"
              >
                {r.status === "approved" ? "Commission this request" : "Review this request"}
              </Link>
            )}
          </Panel>
        )}
        <Panel className="grid gap-3">
          <p className="num text-3xl">{r.supportCount}</p>
          <p className="text-sm text-muted">wallets support this request</p>
          <Button busy={support.isPending} variant={r.supported ? "secondary" : "primary"} onClick={() => support.mutate()}>
            {r.supported ? "Supported" : "Support request"}
          </Button>
          <Button variant="secondary" busy={follow.isPending} onClick={() => follow.mutate()}>
            {r.following ? "Following updates" : "Follow updates"}
          </Button>
          {isAuthor && r.status !== "declined" && (
            <Button variant="ghost" onClick={() => setEditing(true)}>
              Revise request
            </Button>
          )}
          {me && !isAuthor && (
            <button type="button" className="text-xs text-muted underline" onClick={() => report.mutate({ targetType: "request", targetId: r.id })}>
              {report.isSuccess ? "Reported. Moderators will review it." : "Report this request"}
            </button>
          )}
          {(support.error || follow.error) && <p className="text-sm text-danger">{((support.error ?? follow.error) as Error).message}</p>}
        </Panel>
      </aside>
    </div>
  );
}
