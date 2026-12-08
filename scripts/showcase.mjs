// Opens the devnet showcase: a community run by the OpenCall team, so a visitor always finds one
// market open for trading and one campaign open for funding. Every step goes through the public
// API with real wallet signatures. A platform operator then labels the community "staff", so its
// activity is reported separately from community use.
//
// Usage: node scripts/showcase.mjs
//   E2E_API, E2E_ORIGIN, E2E_WALLETS_DIR as for scripts/devnet-e2e.mjs. authority.json must be on
//   the API's OPS_WALLET_ALLOWLIST. committer1.json and committer2.json fund the live market's
//   opening pool; they need devnet SOL and the deployment's test collateral.
//   SHOWCASE_SLUG    Community URL, default "showcase".
import fs from "node:fs";
import { Keypair } from "@solana/web3.js";
import { createClient } from "./devnet-client.mjs";

if (fs.existsSync(".env")) process.loadEnvFile(".env");

const API = process.env.E2E_API ?? "http://localhost:4000/api/v1/devnet";
const ORIGIN = process.env.E2E_ORIGIN ?? "http://localhost:3000";
const WALLETS = process.env.E2E_WALLETS_DIR;
if (!WALLETS) throw new Error("Set E2E_WALLETS_DIR to a folder of devnet keypair files.");
const SLUG = process.env.SHOWCASE_SLUG ?? "showcase";

const note = (step, data = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), step, ...data }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const load = (n) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(`${WALLETS}/${n}.json`, "utf8"))));
const Client = createClient({ api: API, origin: ORIGIN, note });

const secs = (iso) => Math.floor(Date.parse(iso) / 1000);

/** Request, approval, signed brief and vault for one campaign that ends trading at its event cutoff. */
async function open(team, ws, spec) {
  const commit = spec.commitSecs;
  const now = Math.floor(Date.now() / 1000);
  const market = secs(spec.cutoff) - now - commit - 60;
  const request = await team.call("POST", `/workspaces/${ws.id}/requests`, {
    question: spec.question,
    context: spec.context,
    category: spec.category,
    sources: spec.sources,
    excerpt: "",
    proposedYes: spec.yes,
    proposedNo: spec.no,
    eventCutoff: spec.cutoff,
  });
  await team.call("POST", `/requests/${request.id}/decision`, {
    decision: "approve",
    reason: "Submitted by the OpenCall team for the devnet showcase. Clear, public source.",
    revision: request.revision ?? 1,
  });
  const draft = await team.call("POST", `/workspaces/${ws.id}/campaigns`, { requestId: request.id });
  await team.call("PATCH", `/campaigns/${draft.id}`, {
    requestId: request.id,
    question: spec.question,
    onChainName: spec.name,
    yesCondition: spec.yes,
    noCondition: spec.no,
    eventCutoff: spec.cutoff,
    displayTimeZone: "UTC",
    sources: spec.sources,
    sourcePolicy: spec.sourcePolicy,
    postponementRule: spec.postponementRule,
    authority: team.wallet,
    minTotalRaw: spec.minTotalRaw,
    commitDurationSecs: commit,
    marketDurationSecs: market,
  });
  const preview = await team.call("GET", `/campaigns/${draft.id}/brief/preview`);
  await team.call("POST", `/campaigns/${draft.id}/brief/sign`, { brief: preview.brief, signature: team.signText(preview.message) });
  await team.op({ action: "CREATE_VAULT", campaignId: draft.id }, `CREATE_VAULT ${spec.name}`);
  for (let i = 0; i < 30; i++) {
    const c = await team.call("GET", `/campaigns/${draft.id}`);
    if (c.publication === "published") break;
    await sleep(3000);
  }
  note("published", { id: draft.id, question: spec.question, warnings: preview.warnings });
  return draft.id;
}

async function main() {
  const team = new Client("team", load("authority"));
  const alice = new Client("committer1", load("committer1"));
  const bob = new Client("committer2", load("committer2"));
  for (const c of [team, alice, bob]) await c.login();

  const ws = await team.call("POST", "/workspaces", {
    name: "OpenCall Showcase",
    slug: SLUG,
    description:
      "Run by the OpenCall team on devnet so anyone can try funding and trading with test tokens. Its activity is labelled as team-run and is not counted as community use.",
  });
  await team.call("POST", `/ops/workspaces/${ws.id}/classification`, {
    classification: "staff",
    reason: "Showcase community operated by the OpenCall team for visitors and judges.",
  });
  note("workspace", { id: ws.id, slug: SLUG, classification: "staff" });

  const live = await open(team, ws, {
    question: "Will the Solana Perps and Prediction Markets hackathon announce its winners by 16 December 2026, 00:00 UTC?",
    name: "Hackathon winners by 16 Dec",
    context: "The official event page says judging runs through 15 December and winners are announced there.",
    category: "community",
    sources: ["https://hackathons.solana.com/hackathons/perps-and-prediction-markets"],
    yes: "The official event page, or an official Solana Foundation channel, names the winners before the cutoff.",
    no: "No official announcement of the winners is published before the cutoff.",
    sourcePolicy: "The official event page is the primary source. If it is unavailable, official Solana Foundation posts on X are the fallback.",
    postponementRule: "If the announcement is postponed past the cutoff, the market resolves NO.",
    cutoff: "2026-12-16T00:00:00.000Z",
    commitSecs: 120,
    minTotalRaw: "20000000",
  });
  await alice.op({ action: "COMMIT", campaignId: live, side: "yes", amountRaw: "12000000" }, "COMMIT yes 12");
  await bob.op({ action: "COMMIT", campaignId: live, side: "no", amountRaw: "10000000" }, "COMMIT no 10");

  const funding = await open(team, ws, {
    question: "Will PREDICT issue #12, liquidity deposits exceeding Solana's compute limit, be closed on GitHub by 31 December 2026?",
    name: "PREDICT issue 12 closed by 31 Dec",
    context: "Issue #12 reports that some later liquidity deposits exceed the 1.4M compute unit limit. OpenCall surfaces this limit to liquidity providers.",
    category: "technology",
    sources: ["https://github.com/sparkfun-labs/pm-amm/issues/12"],
    yes: "Issue #12 in sparkfun-labs/pm-amm shows as closed on GitHub at any time before the cutoff.",
    no: "Issue #12 is still open at the cutoff, or has been deleted without being closed.",
    sourcePolicy: "The GitHub issue page and its timeline are the only source.",
    postponementRule: "There is no postponement: the state of the issue at the cutoff decides the outcome.",
    cutoff: "2026-12-31T23:59:00.000Z",
    commitSecs: 7 * 86_400 - 600,
    minTotalRaw: "250000000",
  });

  for (let i = 0; i < 60; i++) {
    const c = await team.call("GET", `/campaigns/${live}`);
    if (c.state === "live") break;
    if (i % 6 === 0) note("waiting for keeper launch", { state: c.state });
    await sleep(10_000);
  }
  for (const c of [alice, bob]) await c.op({ action: "CLAIM_COMMITTER", campaignId: live }, `CLAIM_COMMITTER ${c.name}`);
  note("done", {
    live: `${ORIGIN}/devnet/c/${SLUG}/campaigns/${live}`,
    funding: `${ORIGIN}/devnet/c/${SLUG}/campaigns/${funding}`,
  });
}

main().catch((e) => {
  note("FAILED", { message: e.message, body: e.body });
  process.exitCode = 1;
});
