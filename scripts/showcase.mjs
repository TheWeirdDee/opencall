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
//   SHOWCASE_SET     "initial" (default) or "more": a second set of campaigns in the same community.
//   trader.json places a few trades on the second set's live markets.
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

/** Wait for the keeper to launch a campaign, then turn both seed commitments into LP positions. */
async function launchAndClaim(team, committers, id) {
  for (let i = 0; i < 60; i++) {
    const c = await team.call("GET", `/campaigns/${id}`);
    if (c.state === "live") break;
    if (i % 6 === 0) note("waiting for keeper launch", { id, state: c.state });
    await sleep(10_000);
  }
  for (const c of committers) await c.op({ action: "CLAIM_COMMITTER", campaignId: id }, `CLAIM_COMMITTER ${c.name}`);
}

async function trade(trader, id, direction, amountRaw) {
  const quote = await trader.call("POST", `/campaigns/${id}/quote`, { direction, amountRaw, slippageBps: 100, wallet: trader.wallet });
  await trader.op({ action: "SWAP", campaignId: id, quoteId: quote.quoteId }, `SWAP ${direction}`);
}

/** The first set: one market that trades until its cutoff and one campaign open for funding. */
async function initial(team, ws, { alice, bob }) {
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
  await launchAndClaim(team, [alice, bob], live);
  return { live: [live], funding: [funding] };
}

/** The second set: two more markets trading now, and one small campaign a visitor can fund to launch. */
async function more(team, ws, { alice, bob, trader }) {
  const fed = await open(team, ws, {
    question: "Will the US Federal Reserve announce a cut to the federal funds target range between 8 and 31 December 2026 (UTC)?",
    name: "Fed rate cut in December 2026",
    context: "The FOMC holds its final scheduled meeting of 2026 in December. Prediction markets are often used to share expectations about rate decisions.",
    category: "other",
    sources: ["https://www.federalreserve.gov/newsevents/pressreleases.htm"],
    yes: "A Federal Reserve press release dated between 8 December 2026 and the cutoff announces a lower federal funds target range.",
    no: "No Federal Reserve press release in that period announces a lower target range, including if the range is held or raised.",
    sourcePolicy: "Federal Reserve press releases on federalreserve.gov are the only source. The release date in UTC decides timing.",
    postponementRule: "If a meeting is moved, only announcements published before the cutoff count.",
    cutoff: "2026-12-31T23:59:00.000Z",
    commitSecs: 120,
    minTotalRaw: "15000000",
  });
  await alice.op({ action: "COMMIT", campaignId: fed, side: "no", amountRaw: "9000000" }, "COMMIT no 9");
  await bob.op({ action: "COMMIT", campaignId: fed, side: "yes", amountRaw: "7000000" }, "COMMIT yes 7");

  const btc = await open(team, ws, {
    question: "Will Bitcoin's CoinGecko USD price at 31 December 2026, 00:00 UTC be higher than at 8 December 2026, 00:00 UTC?",
    name: "BTC higher on 31 Dec than 8 Dec",
    context: "A simple direction market on Bitcoin over the rest of December, settled from one public price history.",
    category: "crypto",
    sources: ["https://www.coingecko.com/en/coins/bitcoin/historical_data"],
    yes: "CoinGecko's historical USD price for 31 December 2026 is higher than its historical USD price for 8 December 2026.",
    no: "The 31 December 2026 price is equal to or lower than the 8 December 2026 price.",
    sourcePolicy: "CoinGecko's Bitcoin historical data page (daily snapshot at 00:00 UTC) is the only source.",
    postponementRule: "If CoinGecko has no snapshot for either date, the market resolves NO.",
    cutoff: "2026-12-31T00:00:00.000Z",
    commitSecs: 120,
    minTotalRaw: "15000000",
  });
  await alice.op({ action: "COMMIT", campaignId: btc, side: "yes", amountRaw: "8000000" }, "COMMIT yes 8");
  await bob.op({ action: "COMMIT", campaignId: btc, side: "no", amountRaw: "8000000" }, "COMMIT no 8");

  const sol = await open(team, ws, {
    question: "Will SOL's CoinGecko USD price at 15 December 2026, 00:00 UTC be higher than at 8 December 2026, 00:00 UTC?",
    name: "SOL higher on 15 Dec than 8 Dec",
    context: "A one-week direction market on SOL. Its small funding target lets a visitor with a starter kit help launch it.",
    category: "crypto",
    sources: ["https://www.coingecko.com/en/coins/solana/historical_data"],
    yes: "CoinGecko's historical USD price for 15 December 2026 is higher than its historical USD price for 8 December 2026.",
    no: "The 15 December 2026 price is equal to or lower than the 8 December 2026 price.",
    sourcePolicy: "CoinGecko's Solana historical data page (daily snapshot at 00:00 UTC) is the only source.",
    postponementRule: "If CoinGecko has no snapshot for either date, the market resolves NO.",
    cutoff: "2026-12-15T00:00:00.000Z",
    commitSecs: 2 * 86_400,
    minTotalRaw: "20000000",
  });
  await alice.op({ action: "COMMIT", campaignId: sol, side: "yes", amountRaw: "5000000" }, "COMMIT yes 5");

  for (const id of [fed, btc]) await launchAndClaim(team, [alice, bob], id);
  await trade(trader, fed, "usdcToNo", "2000000");
  await trade(trader, btc, "usdcToYes", "2000000");
  await trade(trader, btc, "usdcToNo", "1000000");
  return { live: [fed, btc], funding: [sol] };
}

async function main() {
  const team = new Client("team", load("authority"));
  const alice = new Client("committer1", load("committer1"));
  const bob = new Client("committer2", load("committer2"));
  const trader = new Client("trader", load("trader"));
  for (const c of [team, alice, bob, trader]) await c.login();

  // Reuse the showcase community when it exists, so later sets join the same team-run community.
  const existing = await team.call("GET", `/workspaces/${SLUG}`).catch(() => null);
  const ws =
    existing ??
    (await team.call("POST", "/workspaces", {
      name: "OpenCall Showcase",
      slug: SLUG,
      description:
        "Run by the OpenCall team on devnet so anyone can try funding and trading with test tokens. Its activity is labelled as team-run and is not counted as community use.",
    }));
  await team.call("POST", `/ops/workspaces/${ws.id}/classification`, {
    classification: "staff",
    reason: "Showcase community operated by the OpenCall team for visitors and judges.",
  });
  note("workspace", { id: ws.id, slug: SLUG, classification: "staff", reused: !!existing });

  const set = process.env.SHOWCASE_SET ?? "initial";
  const made = await (set === "more" ? more : initial)(team, ws, { alice, bob, trader });
  const link = (id) => `${ORIGIN}/devnet/c/${SLUG}/campaigns/${id}`;
  note("done", { set, live: made.live.map(link), funding: made.funding.map(link) });
}

main().catch((e) => {
  note("FAILED", { message: e.message, body: e.body });
  process.exitCode = 1;
});
