import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import type { Network } from "@opencall/shared";
import { serverGet } from "@/lib/api";

export const metadata: Metadata = pageMeta("Status", "Live checks of the OpenCall API, database, Solana RPC and background services.", "/status");
export const dynamic = "force-dynamic";

// The commit this web build came from: set by the deploy command (RELEASE_SHA) or by Vercel's Git builds.
const WEB_SHA = /^[0-9a-f]{7,40}$/.test(process.env.NEXT_PUBLIC_WEB_RELEASE_SHA ?? "") ? process.env.NEXT_PUBLIC_WEB_RELEASE_SHA! : "";

interface Status {
  network: Network;
  release: string;
  database: boolean;
  rpc: { healthy: boolean; slot: number | null };
  writesPaused: string | null;
  services: { service: string; healthy: boolean; lastOk: string | null; release?: string | null }[];
}

function Row({ label, ok, detail }: { label: string; ok: boolean | null | "disabled"; detail?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-3 text-sm">
      <dt>{label}</dt>
      <dd className="flex items-center gap-2">
        <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${ok === null || ok === "disabled" ? "bg-faint" : ok ? "bg-lime" : "bg-danger"}`} />
        <span className={ok === false ? "text-danger" : "text-muted"}>{ok === "disabled" ? "Disabled" : ok === null ? "Unknown" : ok ? "Operational" : "Degraded"}</span>
        {detail && <span className="break-all text-faint">· {detail}</span>}
      </dd>
    </div>
  );
}

export default async function StatusPage() {
  const networks: Network[] = ["devnet", "mainnet"];
  const results = await Promise.all(networks.map((n) => serverGet<Status>(n, "/status", 0)));
  const checkedAt = new Date().toISOString().replace("T", " ").slice(0, 19);
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-8">
      <header className="grid gap-3 border-b border-line pb-8">
        <h1 className="font-display text-5xl tracking-tight">Status</h1>
        <p className="text-muted">Live checks made when this page loaded, at {checkedAt} UTC. No history or uptime figures are claimed.</p>
      </header>
      <p className="break-all text-sm text-muted">
        Web release:{" "}
        {WEB_SHA ? (
          <a className="font-mono underline" href={`https://github.com/TheWeirdDee/opencall/commit/${WEB_SHA}`} target="_blank" rel="noopener noreferrer">
            {WEB_SHA.slice(0, 7)}
          </a>
        ) : (
          "not recorded for this build"
        )}
      </p>
      {networks.map((network, i) => {
        const s = results[i];
        return (
          <section key={network} className="grid gap-2" aria-labelledby={`status-${network}`}>
            <h2 id={`status-${network}`} className="text-xl font-medium capitalize">
              {network}
            </h2>
            {!s ? (
              <dl>
                <Row label="OpenCall API" ok={false} detail="Not reachable" />
              </dl>
            ) : (
              <dl>
                <Row label="OpenCall API" ok={true} detail={`release ${s.release}`} />
                <Row label="Database" ok={s.database} />
                <Row label="Solana RPC" ok={s.rpc.healthy} detail={s.rpc.slot ? `slot ${s.rpc.slot}` : undefined} />
                {s.services.map((svc) => (
                  <Row key={svc.service} label={svc.service[0].toUpperCase() + svc.service.slice(1)} ok={svc.healthy} detail={svc.release ? `release ${svc.release}` : svc.lastOk ? `revision unknown; last success ${svc.lastOk.replace("T", " ").slice(0, 19)} UTC` : "revision unknown; no heartbeat yet"} />
                ))}
                <Row
                  label="New transactions"
                  ok={network === "mainnet" ? "disabled" : !s.writesPaused}
                  detail={network === "mainnet" ? "Disabled by configuration" : typeof s.writesPaused === "string" ? s.writesPaused : s.writesPaused ? "Paused by operators" : "Accepted"}
                />
              </dl>
            )}
          </section>
        );
      })}
    </div>
  );
}
