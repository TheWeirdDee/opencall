/* global performance, AbortSignal */
// Read-path load test against a running deployment: pages a visitor opens and the public API reads
// behind them. Closed loop: each worker sends its next request when the previous one returns.
//
// Usage: node scripts/loadtest.mjs [web origin] [api base]
//   LOAD_WORKERS   concurrent workers per phase, default 8
//   LOAD_SECONDS   duration of each phase, default 45
// Only GET requests are sent; nothing is written and no wallet is used.
const WEB = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const API = (process.argv[3] ?? "http://localhost:4000").replace(/\/$/, "");
const WORKERS = Number(process.env.LOAD_WORKERS ?? 8);
const SECONDS = Number(process.env.LOAD_SECONDS ?? 45);

async function discover() {
  const list = await (await fetch(`${API}/api/v1/devnet/campaigns?limit=5`)).json();
  const c = list.data.find((x) => x.state === "live") ?? list.data[0];
  return {
    pages: ["/", "/devnet/explore", "/devnet/evidence", `/devnet/c/${c.workspaceSlug}`, `/devnet/c/${c.workspaceSlug}/campaigns/${c.id}`, "/docs/how-it-works"],
    api: ["/api/v1/devnet/stats", "/api/v1/devnet/campaigns?limit=20", `/api/v1/devnet/campaigns/${c.id}`, "/api/v1/devnet/evidence"],
  };
}

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

async function phase(name, base, paths) {
  const results = [];
  const end = Date.now() + SECONDS * 1000;
  let i = 0;
  await Promise.all(
    Array.from({ length: WORKERS }, async () => {
      while (Date.now() < end) {
        const path = paths[i++ % paths.length];
        const start = performance.now();
        let status = 0;
        try {
          const res = await fetch(base + path, { signal: AbortSignal.timeout(15_000), headers: { "cache-control": "no-cache" } });
          await res.arrayBuffer();
          status = res.status;
        } catch {
          status = -1;
        }
        results.push({ path, status, ms: performance.now() - start });
      }
    }),
  );
  const ms = results.map((r) => r.ms).sort((a, b) => a - b);
  const statuses = {};
  for (const r of results) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
  const ok = results.filter((r) => r.status >= 200 && r.status < 400).length;
  const summary = {
    phase: name,
    workers: WORKERS,
    seconds: SECONDS,
    requests: results.length,
    rps: +(results.length / SECONDS).toFixed(1),
    okRate: +((ok / results.length) * 100).toFixed(2),
    statuses,
    p50: Math.round(pct(ms, 50)),
    p95: Math.round(pct(ms, 95)),
    p99: Math.round(pct(ms, 99)),
    max: Math.round(ms[ms.length - 1]),
  };
  console.log(JSON.stringify(summary));
  return summary;
}

const targets = await discover();
await phase("web pages", WEB, targets.pages);
await phase("api direct", API, targets.api);
await phase("api via web proxy", WEB, targets.api);
