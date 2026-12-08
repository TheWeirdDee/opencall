"use client";

// Request queue and request review.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type CampaignDto, type RequestDto } from "@opencall/shared";
import { ApiError, get, send } from "@/lib/api";
import { local, short, utc } from "@/lib/format";
import { RequestRow, RequestStatus } from "../lists";
import { useWallet } from "../providers";
import { Address, Badge, Button, Empty, LinkButton, ErrorState, Field, Input, Loading, Notice, PageHeader, Panel, Tabs, Textarea } from "../ui";
import { useOperatorWorkspace } from "./shell";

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
      <PageHeader title="Requests" actions={<LinkButton href={`/${network}/c/${slug}/requests/new`}>Post a request</LinkButton>}>
        Approve clear, resolvable questions. Declines need a reason the requester can read. Requests come from your community page; you can post one yourself.
      </PageHeader>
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
