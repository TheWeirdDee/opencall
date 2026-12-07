// Devnet end-to-end run through the OpenCall API, in one community: a campaign that is requested,
// approved, signed, funded, launched by the keeper, traded, resolved and claimed, and alongside it a
// campaign that misses its funding target and is refunded. Every transaction is prepared by the
// API, checked against the allowed programs, signed locally with a real devnet key and broadcast
// through the API. Exits non-zero if any step fails.
//
// Usage: pnpm test:devnet
//   E2E_API          API base including network, default http://localhost:4000/api/v1/devnet
//   E2E_ORIGIN       Origin the API trusts (APP_ORIGIN), default http://localhost:3000
//   E2E_WALLETS_DIR  Folder with authority.json, committer1.json, committer2.json, trader.json and receiver.json
//                    (Solana CLI keypair files). Keys never leave this machine.
//   E2E_MINT_AUTHORITY=1  The deployment's collateral mint is a test mint whose mint authority is
//                    faucet.json (the starter-kit key) if present, otherwise authority.json: the
//                    script mints test collateral to each participant. Otherwise each wallet
//                    must already hold at least 10 units of the collateral (for example mUSDC).
//   E2E_COMMUNITY_NAME, E2E_COMMUNITY_SLUG  Name and URL of the community the run creates.
//   E2E_OUT          Where to write the JSON evidence log, default ./e2e-devnet-<time>.json
import fs from "node:fs";
import crypto from "node:crypto";
import { Keypair, Transaction, Connection, PublicKey, SystemProgram, sendAndConfirmTransaction } from "@solana/web3.js";
import * as spl from "@solana/spl-token";
import bs58 from "bs58";
import nacl from "tweetnacl";

if (fs.existsSync(".env")) process.loadEnvFile(".env");

const API = process.env.E2E_API ?? "http://localhost:4000/api/v1/devnet";
const ORIGIN = process.env.E2E_ORIGIN ?? "http://localhost:3000";
const RPC = process.env.DEVNET_RPC_PRIMARY || "https://api.devnet.solana.com";
const WALLETS = process.env.E2E_WALLETS_DIR;
if (!WALLETS) throw new Error("Set E2E_WALLETS_DIR to a folder of devnet keypair files.");
const MINT_AUTHORITY = process.env.E2E_MINT_AUTHORITY === "1";
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const COMPUTE = "ComputeBudget111111111111111111111111111111";
const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

const load = (n) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(`${WALLETS}/${n}.json`, "utf8"))));
const who = { authority: load("authority"), alice: load("committer1"), bob: load("committer2"), trader: load("trader"), receiver: load("receiver") };
const minter = fs.existsSync(`${WALLETS}/faucet.json`) ? load("faucet") : who.authority;
const conn = new Connection(RPC, "confirmed");
const log = [];
const t0 = Date.now();
const note = (step, data = {}) => {
  const line = { at: new Date().toISOString(), s: ((Date.now() - t0) / 1000).toFixed(1), step, ...data };
  log.push(line);
  console.log(JSON.stringify(line));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Client {
  constructor(name, kp) {
    this.name = name;
    this.kp = kp;
    this.wallet = kp.publicKey.toBase58();
    this.cookie = "";
    this.csrf = "";
  }
  async call(method, path, body, headers = {}) {
    const safeRetry = method === "GET" || path.startsWith("/operations/");
    let res;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(API + path, {
      method,
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(method !== "GET" ? { origin: ORIGIN, "x-csrf-token": this.csrf } : {}),
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        break;
      } catch (error) {
        if (!safeRetry || attempt >= 4) throw error;
        await sleep(1500);
      }
    }
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) if (c.startsWith("oc_") || c.includes("devnet")) this.cookie = c.split(";")[0];
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
    if (!res.ok) {
      const err = new Error(`${this.name} ${method} ${path} -> ${res.status} ${json?.error?.code ?? ""}: ${json?.error?.message ?? text.slice(0, 300)}`);
      err.status = res.status;
      err.body = json;
      throw err;
    }
    return json.data;
  }
  signText(message) {
    return bs58.encode(nacl.sign.detached(new TextEncoder().encode(message), this.kp.secretKey));
  }
  async login() {
    const ch = await this.call("POST", "/auth/challenge", { wallet: this.wallet, origin: ORIGIN });
    const v = await this.call("POST", "/auth/verify", { challengeId: ch.challengeId, wallet: this.wallet, signature: this.signText(ch.message) });
    this.csrf = v.csrfToken;
    note("login", { who: this.name, wallet: this.wallet });
  }
  async op(input, label) {
    const prepared = await this.call("POST", "/operations/prepare", input, { "idempotency-key": crypto.randomUUID() });
    const tx = Transaction.from(Buffer.from(prepared.transaction, "base64"));
    if (tx.feePayer?.toBase58() !== this.wallet) throw new Error("fee payer mismatch");
    const allowed = new Set([prepared.programId, COMPUTE, ATA_PROGRAM, MEMO]);
    if (!tx.instructions.every((ix) => allowed.has(ix.programId.toBase58()))) throw new Error("unexpected instruction");
    tx.partialSign(this.kp);
    let operation = await this.call("POST", `/operations/${prepared.operationId}/broadcast`, { signedTransaction: tx.serialize().toString("base64") });
    const deadline = Date.now() + 90_000;
    while (["signed", "broadcast", "broadcast_unknown"].includes(operation.status) && Date.now() < deadline) {
      await sleep(2000);
      operation = await this.call("GET", `/operations/${operation.id}`);
    }
    note("operation", { who: this.name, label: label ?? input.action, status: operation.status, signature: operation.signature, error: operation.error ?? undefined });
    if (!["confirmed", "finalized"].includes(operation.status)) throw new Error(`${label ?? input.action} ended ${operation.status}: ${operation.error ?? ""}`);
    return operation;
  }
}

async function fund() {
  const res = await fetch(`${API}/config`);
  const MINT = new PublicKey((await res.json()).data.collateralMint);
  note("config", { mint: MINT.toBase58() });
  const amounts = { alice: 50_000_000n, bob: 50_000_000n, trader: 50_000_000n };
  for (const [name, amount] of Object.entries(amounts)) {
    const owner = who[name].publicKey;
    const ata = await spl.getOrCreateAssociatedTokenAccount(conn, who.authority, MINT, owner);
    if (MINT_AUTHORITY && ata.amount < amount) {
      // Test collateral from a mint the authority controls, like a faucet would.
      await spl.mintTo(conn, who.authority, MINT, ata.address, minter, amount - ata.amount);
    } else if (!MINT_AUTHORITY && ata.amount < 10_000_000n) {
      throw new Error(`${name} (${owner.toBase58()}) needs at least 10 units of collateral; claim test funds first.`);
    }
  }
  for (const [name, kp] of Object.entries(who)) {
    let sol = await conn.getBalance(kp.publicKey);
    if (name !== "authority" && sol < 50_000_000) {
      const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: who.authority.publicKey, toPubkey: kp.publicKey, lamports: 100_000_000 - sol }));
      await sendAndConfirmTransaction(conn, tx, [who.authority]);
      sol = await conn.getBalance(kp.publicKey);
    }
    note("balance", { who: name, sol: sol / 1e9 });
  }
}

async function waitFor(client, id, predicate, label, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await client.call("GET", `/campaigns/${id}`).catch((e) => ({ error: e.message }));
    if (predicate(last)) return last;
    await sleep(5000);
  }
  throw new Error(`timed out waiting for ${label}; last state ${last?.state ?? JSON.stringify(last).slice(0, 300)}`);
}

/** Request, approval, signed brief and vault: everything up to an open, published campaign. */
async function openCampaign(A, requester, supporter, wsId, { question, name, minTotalRaw, commit, market, yes, no }) {
  const cutoff = new Date(Date.now() + (commit + market + 120) * 1000).toISOString();
  const sources = ["https://github.com/TheWeirdDee/opencall"];
  const request = await requester.call("POST", `/workspaces/${wsId}/requests`, {
    question,
    context: "Automated end-to-end check of the OpenCall lifecycle on devnet.",
    category: "community",
    sources,
    excerpt: "",
    proposedYes: yes,
    proposedNo: no,
    eventCutoff: cutoff,
  });
  await supporter.call("PUT", `/requests/${request.id}/support`);
  await A.call("POST", `/requests/${request.id}/decision`, { decision: "approve", reason: "Clear and checkable.", revision: request.revision ?? 1 });
  note("request approved", { id: request.id, question });

  const draft = await A.call("POST", `/workspaces/${wsId}/campaigns`, { requestId: request.id });
  const id = draft.id;
  await A.call("PATCH", `/campaigns/${id}`, {
    requestId: request.id,
    question,
    onChainName: name,
    yesCondition: yes,
    noCondition: no,
    eventCutoff: cutoff,
    displayTimeZone: "UTC",
    sources,
    sourcePolicy: "The run log in the repository is the only source. If it is unavailable, resolve NO.",
    postponementRule: "If the run is cancelled before trading ends, the authority resolves NO.",
    authority: A.wallet,
    minTotalRaw,
    commitDurationSecs: commit,
    marketDurationSecs: market,
  });
  const preview = await A.call("GET", `/campaigns/${id}/brief/preview`);
  await A.call("POST", `/campaigns/${id}/brief/sign`, { brief: preview.brief, signature: A.signText(preview.message) });
  note("brief signed", { id, hash: preview.hash, warnings: preview.warnings });

  await A.op({ action: "CREATE_VAULT", campaignId: id }, `CREATE_VAULT ${name}`);
  const campaign = await waitFor(A, id, (c) => c.publication === "published", "publication", 60_000).catch(async (e) => {
    note("publish recovery", { reason: e.message });
    await A.call("POST", `/campaigns/${id}/publish`, {});
    return waitFor(A, id, (c) => c.publication === "published", "publication", 60_000);
  });
  note("published", { id, state: campaign.state });
  return id;
}

async function main() {
  await fund();
  const A = new Client("authority", who.authority);
  const alice = new Client("alice", who.alice);
  const bob = new Client("bob", who.bob);
  const trader = new Client("trader", who.trader);
  const receiver = new Client("receiver", who.receiver);
  for (const c of [A, alice, bob, trader, receiver]) await c.login();

  const slug = process.env.E2E_COMMUNITY_SLUG ?? `e2e-${Date.now().toString(36)}`;
  const ws = await A.call("POST", "/workspaces", {
    name: process.env.E2E_COMMUNITY_NAME ?? "OpenCall QA Lab",
    slug,
    qa: true,
    description: "Devnet community whose campaigns are run end to end by the OpenCall lifecycle script.",
  });
  note("workspace", { id: ws.id, slug });

  const commit = 120;
  const market = 600;
  // Campaign 1 reaches its target, launches, trades, resolves YES and pays out.
  const id = await openCampaign(A, alice, bob, ws.id, {
    question: "Will the OpenCall QA market resolve YES in this devnet test run?",
    name: "OpenCall QA run",
    yes: "The QA authority resolves YES after trading ends, citing the run log.",
    no: "The QA authority resolves NO after trading ends, citing the run log.",
    minTotalRaw: "10000000",
    commit,
    market,
  });
  // Campaign 2 misses its funding target, so its committer takes a refund. It runs alongside 1.
  const refundId = await openCampaign(A, bob, alice, ws.id, {
    question: "Will this deliberately underfunded QA campaign reach its funding target?",
    name: "OpenCall QA refund",
    yes: "The campaign reaches its 1,000 unit funding target before commitments close.",
    no: "The campaign does not reach its funding target, and committers are refunded.",
    minTotalRaw: "1000000000",
    commit: 60,
    market,
  });

  await alice.op({ action: "COMMIT", campaignId: id, side: "yes", amountRaw: "6000000" }, "COMMIT yes 6");
  await bob.op({ action: "COMMIT", campaignId: id, side: "no", amountRaw: "5000000" }, "COMMIT no 5");
  await alice.op({ action: "COMMIT", campaignId: refundId, side: "yes", amountRaw: "2000000" }, "COMMIT yes 2 (underfunded)");
  note("funding", { state: (await A.call("GET", `/campaigns/${id}`)).state });

  await waitFor(A, refundId, (c) => c.state === "refund_available", "refund window", 300_000);
  const before = await alice.call("GET", `/campaigns/${refundId}/position?wallet=${alice.wallet}`);
  await alice.op({ action: "REFUND", campaignId: refundId }, "REFUND alice");
  const refunded = await alice.call("GET", `/campaigns/${refundId}/position?wallet=${alice.wallet}`);
  if (BigInt(refunded.collateralRaw) - BigInt(before.collateralRaw) !== 2_000_000n) throw new Error("refund did not return the full commitment");
  if (!refunded.commit?.claimed) throw new Error("the refunded commitment is not marked claimed");
  note("refunded", { campaign: refundId, committedYes: before.commit?.yesRaw, claimed: refunded.commit.claimed });

  let campaign = await waitFor(A, id, (c) => c.state === "live", "keeper launch", (commit + 300) * 1000);
  note("live", { state: campaign.state, market: campaign.market ?? campaign.marketPda });

  await alice.op({ action: "CLAIM_COMMITTER", campaignId: id }, "CLAIM_COMMITTER alice");
  await bob.op({ action: "CLAIM_COMMITTER", campaignId: id }, "CLAIM_COMMITTER bob");

  for (const [direction, amountRaw] of [["usdcToYes", "4000000"], ["usdcToNo", "2000000"], ["yesToUsdc", "500000"], ["noToUsdc", "500000"], ["yesToNo", "250000"], ["noToYes", "250000"]]) {
    const quote = await trader.call("POST", `/campaigns/${id}/quote`, { direction, amountRaw, slippageBps: 100, wallet: trader.wallet });
    note("quote", { direction, amountRaw, out: quote.estimatedOutRaw, min: quote.minOutRaw, fee: quote.feeRaw, impactBps: quote.priceImpactBps });
    const trade = await trader.op({ action: "SWAP", campaignId: id, quoteId: quote.quoteId }, `SWAP ${direction}`);
    if (BigInt(trade.postcondition?.outputRaw ?? "0") < BigInt(quote.minOutRaw)) throw new Error(`${direction}: received less than the signed minimum`);
    note("quote checked", { direction, quoted: quote.estimatedOutRaw, received: trade.postcondition.outputRaw });
  }

  // Exercise the upstream deposit path, including its documented compute limitation.
  try {
    await trader.op({ action: "DEPOSIT_LP", campaignId: id, amountRaw: "1000000" });
  } catch (error) {
    if (error.body?.error?.code !== "compute_limit") throw error;
    note("upstream limitation", { action: "DEPOSIT_LP", code: "compute_limit", message: error.message });
  }
  const lpBefore = await alice.call("GET", `/campaigns/${id}/position?wallet=${alice.wallet}`);
  const burned = BigInt(lpBefore.lp.sharesBits) / 4n;
  await alice.op({ action: "WITHDRAW_LP", campaignId: id, amountRaw: burned.toString() });
  const lpAfter = await alice.call("GET", `/campaigns/${id}/position?wallet=${alice.wallet}`);
  if (BigInt(lpBefore.lp.sharesBits) - BigInt(lpAfter.lp.sharesBits) !== burned) throw new Error("LP withdrawal did not burn the requested shares");
  const paired = await trader.call("GET", `/campaigns/${id}/position?wallet=${trader.wallet}`);
  const pair = (BigInt(paired.yesRaw) < BigInt(paired.noRaw) ? BigInt(paired.yesRaw) : BigInt(paired.noRaw)) / 4n;
  if (pair <= 0n) throw new Error("The trader has no pair to redeem");
  await trader.op({ action: "REDEEM_PAIR", campaignId: id, amountRaw: pair.toString() });
  const redeemed = await trader.call("GET", `/campaigns/${id}/position?wallet=${trader.wallet}`);
  if (BigInt(redeemed.collateralRaw) - BigInt(paired.collateralRaw) !== pair) throw new Error("Pair redemption paid the wrong collateral amount");

  // A plain SPL transfer must appear in the recipient's portfolio without an OpenCall trade.
  campaign = await A.call("GET", `/campaigns/${id}`);
  const yesMint = new PublicKey(campaign.market.yesMint);
  const recipientAta = await spl.getOrCreateAssociatedTokenAccount(conn, who.authority, yesMint, who.receiver.publicKey);
  await spl.transfer(conn, who.authority, spl.getAssociatedTokenAddressSync(yesMint, who.trader.publicKey), recipientAta.address, who.trader, 100_000n);
  const received = await receiver.call("GET", "/portfolio");
  if (!received.positions.some((p) => p.campaign.id === id && BigInt(p.position?.yesRaw ?? "0") >= 100_000n)) throw new Error("Transferred outcome tokens are missing from the recipient portfolio");
  note("transferred holding discovered", { wallet: receiver.wallet, campaign: id });

  const ev = await bob.call("POST", `/campaigns/${id}/evidence`, {
    sourceUrl: "https://github.com/TheWeirdDee/opencall",
    observedAt: new Date().toISOString(),
    summary: "The run completed funding, launch, all swap directions and liquidity checks. Resolution and payout checks follow.",
    proposedSide: "yes",
  });
  await A.call("PATCH", `/evidence/${ev.id}/review`, { status: "approved", reason: "Matches the run log." });
  note("evidence reviewed", { id: ev.id });

  campaign = await waitFor(A, id, (c) => ["trading_ended", "resolution_pending"].includes(c.state), "trading end", (market + 120) * 1000);
  note("trading ended", { state: campaign.state });

  const rationale = "The named QA authority resolves YES as specified in the signed QA brief. Funding, launch, trades and liquidity actions are confirmed; settlement checks follow this resolution.";
  const rp = await A.call("POST", `/campaigns/${id}/resolution-preview`, { side: "yes", rationale, evidenceIds: [ev.id] });
  const intent = await A.call("POST", `/campaigns/${id}/resolution-intent`, { side: "yes", rationale, evidenceIds: [ev.id], signature: A.signText(rp.message) });
  await A.op({ action: "RESOLVE", campaignId: id, resolutionIntentId: intent.id });
  campaign = await waitFor(A, id, (c) => c.state === "resolved", "resolved", 60_000);
  note("resolved", { winner: campaign.winner ?? campaign.winningSide });

  for (const c of [trader, alice, bob, receiver]) {
    const pos = await c.call("GET", `/campaigns/${id}/position?wallet=${c.wallet}`);
    note("position", { who: c.name, yes: pos.yesRaw, no: pos.noRaw, pendingYes: pos.lp?.pendingYesRaw, pendingNo: pos.lp?.pendingNoRaw });
    if (pos.lp && (pos.lp.pendingYesRaw !== "0" || pos.lp.pendingNoRaw !== "0")) {
      await c.op({ action: "CLAIM_RESIDUALS", campaignId: id }, `CLAIM_RESIDUALS ${c.name}`);
    }
    const claimable = await c.call("GET", `/campaigns/${id}/position?wallet=${c.wallet}`);
    if (BigInt(claimable.yesRaw) > 0n) {
      await c.op({ action: "CLAIM_WINNINGS", campaignId: id }, `CLAIM_WINNINGS ${c.name}`);
      const after = await c.call("GET", `/campaigns/${id}/position?wallet=${c.wallet}`);
      if (BigInt(after.collateralRaw) - BigInt(claimable.collateralRaw) !== BigInt(claimable.yesRaw)) throw new Error(`${c.name}: settlement paid the wrong collateral amount`);
      if (BigInt(after.yesRaw) !== 0n) throw new Error(`${c.name}: winning tokens remain after claim`);
    }
  }

  await sleep(20_000);
  const history = await A.call("GET", `/campaigns/${id}/history`);
  if (!history.events?.length) throw new Error("The completed campaign has no indexed transaction history");
  const stats = await A.call("GET", "/stats");
  note("done", {
    campaign: id,
    refundCampaign: refundId,
    slug,
    url: `${ORIGIN}/devnet/c/${slug}/campaigns/${id}`,
    refundUrl: `${ORIGIN}/devnet/c/${slug}/campaigns/${refundId}`,
    stats,
    historyCount: history.events.length,
  });
}

main()
  .catch((e) => {
    note("FAILED", { message: e.message, body: e.body });
    process.exitCode = 1;
  })
  .finally(() => {
    const out = process.env.E2E_OUT ?? `e2e-devnet-${t0}.json`;
    fs.writeFileSync(out, JSON.stringify(log, null, 2));
    console.log("evidence:", out);
  });
