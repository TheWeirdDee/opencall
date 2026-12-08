"use client";

// Resolution queue and the authority's resolution desk.
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import bs58 from "bs58";
import { COPY, type CampaignDto, type CampaignSummaryDto } from "@opencall/shared";
import { get, send } from "@/lib/api";
import { duration, short, utc } from "@/lib/format";
import { useOperation } from "@/lib/operations";
import { OperationStatus } from "../operation-status";
import { declined, useWallet } from "../providers";
import { Badge, Button, Dialog, Empty, ErrorState, Field, Loading, Notice, PageHeader, Panel, StateBadge, Textarea, cx } from "../ui";
import { useOperatorWorkspace } from "./shell";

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
