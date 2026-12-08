"use client";

// Campaign list, brief drafting, vault creation and distribution.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import bs58 from "bs58";
import { AMOUNT_ERROR, LIMITS, MIN_TRADING_WINDOW_SECS, formatUnits, parseUnits, utf8Length, type Brief, type CampaignDraft, type CampaignDto, type CampaignSummaryDto, type RequestDto } from "@opencall/shared";
import { ApiError, get, send } from "@/lib/api";
import { duration, local, short, toLocalInput, utc } from "@/lib/format";
import { useOperation } from "@/lib/operations";
import { OperationStatus } from "../operation-status";
import { declined, useUnit, useWallet } from "../providers";
import { Address, Badge, Button, CopyButton, Dialog, Empty, ErrorState, Field, Input, LinkButton, Loading, Notice, PageHeader, Panel, Select, Stat, StateBadge, Textarea, cx } from "../ui";
import { useOperatorWorkspace } from "./shell";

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
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["campaign", network, id] });
      // Move the operator on to the next step instead of leaving them at a button that still looks active.
      setTimeout(() => document.getElementById("create-vault")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
    },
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
          {c.publication !== "draft" && c.briefHash === preview.hash ? (
            <Notice tone="lime" title="Brief signed">
              Next step: create the PREDICT vault below. Change a field and review the brief again only if you need different rules.
            </Notice>
          ) : (
            <>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                I have read the rules. Signing records them publicly. The on-chain program does not enforce them, and I alone will resolve this market.
              </label>
              {sign.error && <Notice tone="danger">{(sign.error as Error).message}</Notice>}
              {wallet && wallet.address !== preview.brief.authority && <Notice tone="amber">The connected wallet is not the authority named in this brief.</Notice>}
              <Button disabled={!confirmed || !wallet || sign.isSuccess} busy={sign.isPending} onClick={() => sign.mutate()} className="justify-self-start">
                Sign brief
              </Button>
            </>
          )}
        </Panel>
      )}

      {c.publication === "signed" && (
        <Panel id="create-vault" className="grid scroll-mt-28 gap-4">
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
        <Empty
          title="No approved requests yet."
          action={
            <span className="flex flex-wrap justify-center gap-2">
              <LinkButton href={`/${network}/c/${slug}/requests/new`}>Post a request</LinkButton>
              <LinkButton variant="secondary" href={`/${network}/app/${slug}/requests`}>
                Review requests
              </LinkButton>
            </span>
          }
        >
          A market starts from a question someone asked. Post a request (or have a member post one), approve it under Requests, then come back here to commission it.
        </Empty>
      )}
    </div>
  );
}
