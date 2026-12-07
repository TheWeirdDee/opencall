"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useWallet } from "@/components/providers";
import { Badge, Button, Empty, ErrorState, Field, Input, Loading, Notice, PageHeader, Panel } from "@/components/ui";
import { get, send } from "@/lib/api";
import { local } from "@/lib/format";

interface Overview {
  services: { name: string; status: string; detail?: string | null; checkedAt?: string | null }[] | Record<string, unknown>;
  jobs: { id: string; type: string; campaignId: string | null; state: string; attempts: number; lastError: string | null; runAfter: string }[];
  openOperations: { id: string; action: string; status: string; updatedAt: string }[];
  deadDeliveries: { id: string; eventKey: string; attempts: number; lastError: string | null }[];
  campaigns: { id: string; question: string; publication: string; lifecycle: string; quarantineReason: string | null; lastVerifiedAt: string | null }[];
  indexGaps: number;
  writePolicy: { paused: boolean; reason: string | null; updatedAt: string | null };
  reports: { id: string; targetType: string; targetId: string; reason: string; createdAt: string }[];
}

export default function OpsPage() {
  const { network, me, setChooserOpen } = useWallet();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const query = useQuery({ queryKey: ["ops", network, me?.wallet], queryFn: () => get<Overview>(network, "/ops/overview"), enabled: !!me?.isPlatformOperator, refetchInterval: 30_000 });
  const act = useMutation({
    mutationFn: (input: { path: string; body?: Record<string, unknown> }) => send(network, "POST", input.path, { reason, ...input.body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["ops"] }),
  });
  if (!me) return <Empty title="Connect a platform operator wallet." action={<Button onClick={() => setChooserOpen(true)}>Connect wallet</Button>} />;
  if (!me.isPlatformOperator) return <Empty title="This page is for platform operators." />;
  const o = query.data;
  const reasonOk = reason.trim().length >= 5;
  return (
    <div className="grid gap-6">
      <PageHeader title={`Operations · ${network}`}>Every action here needs a reason and is written to the audit log. Nothing here can move user funds.</PageHeader>
      <Field label="Reason for the next action">{(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="At least 5 characters" />}</Field>
      {act.error && <Notice tone="danger">{(act.error as Error).message}</Notice>}
      {query.isLoading ? (
        <Loading />
      ) : query.error || !o ? (
        <ErrorState error={query.error} retry={() => query.refetch()} />
      ) : (
        <>
          <Panel className="grid gap-3">
            <h2 className="font-medium">Write policy</h2>
            <p className="text-sm text-muted">
              {o.writePolicy.paused ? `Paused: ${o.writePolicy.reason}` : "New transactions allowed (subject to deployment configuration)."}
              {o.writePolicy.updatedAt ? ` Updated ${local(o.writePolicy.updatedAt)}.` : ""}
            </p>
            <Button variant={o.writePolicy.paused ? "secondary" : "danger"} disabled={!reasonOk} busy={act.isPending} className="justify-self-start" onClick={() => act.mutate({ path: "/ops/write-policy", body: { paused: !o.writePolicy.paused } })}>
              {o.writePolicy.paused ? "Resume new transactions" : "Pause new transactions"}
            </Button>
            <p className="text-xs text-faint">Pausing blocks new commitments, launches and trades in OpenCall. Refunds and claims stay available.</p>
          </Panel>
          <Panel className="grid gap-2 text-sm">
            <h2 className="font-medium">Services</h2>
            <pre className="overflow-auto rounded-xl border border-line bg-canvas p-3 text-xs">{JSON.stringify(o.services, null, 2)}</pre>
            <p className="text-muted">Index gaps open: {o.indexGaps}</p>
          </Panel>
          <Panel className="grid gap-2 text-sm">
            <h2 className="font-medium">Keeper jobs</h2>
            {o.jobs.length ? (
              o.jobs.map((j) => (
                <div key={j.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2">
                  <span>
                    {j.type} <Badge tone={j.state === "done" ? "lime" : j.state === "failed" || j.state === "dead" ? "danger" : "neutral"}>{j.state}</Badge> · {j.attempts} attempts · next {local(j.runAfter)}
                    {j.lastError && <span className="block text-amber">{j.lastError}</span>}
                  </span>
                  {j.state !== "done" && (
                    <Button variant="secondary" disabled={!reasonOk} onClick={() => act.mutate({ path: `/ops/jobs/${j.id}/retry` })}>
                      Requeue
                    </Button>
                  )}
                </div>
              ))
            ) : (
              <p className="text-muted">No jobs.</p>
            )}
          </Panel>
          <Panel className="grid gap-2 text-sm">
            <h2 className="font-medium">Campaigns</h2>
            {o.campaigns.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2">
                <span className="min-w-0">
                  {c.question} · <span className="text-muted">{c.publication} / {c.lifecycle}</span>
                  {c.quarantineReason && <span className="block text-danger">{c.quarantineReason}</span>}
                  <span className="block text-xs text-faint">verified {c.lastVerifiedAt ? local(c.lastVerifiedAt) : "never"}</span>
                </span>
                <Button variant="secondary" disabled={!reasonOk} onClick={() => act.mutate({ path: `/ops/campaigns/${c.id}/reconcile` })}>
                  Reconcile from chain
                </Button>
              </div>
            ))}
          </Panel>
          <Panel className="grid gap-2 text-sm">
            <h2 className="font-medium">Unsettled operations ({o.openOperations.length})</h2>
            {o.openOperations.map((op) => (
              <p key={op.id} className="text-muted">
                {op.action} · {op.status} · {local(op.updatedAt)}
              </p>
            ))}
            <h2 className="mt-3 font-medium">Dead webhook deliveries ({o.deadDeliveries.length})</h2>
            {o.deadDeliveries.map((d) => (
              <p key={d.id} className="text-muted">
                {d.eventKey} · {d.attempts} attempts · {d.lastError}
              </p>
            ))}
            <h2 className="mt-3 font-medium">Reports ({o.reports.length})</h2>
            {o.reports.map((r) => (
              <p key={r.id} className="text-muted">
                {r.targetType} {r.targetId.slice(0, 8)} · {r.reason} · {local(r.createdAt)}
              </p>
            ))}
          </Panel>
        </>
      )}
    </div>
  );
}
