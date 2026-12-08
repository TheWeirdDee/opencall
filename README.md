# OpenCall

OpenCall helps communities request, collectively fund, launch and trade their own prediction markets on Solana.

A community operator collects market requests, publishes a signed market brief, and lets members commit opening liquidity through a PREDICT commitment vault. The same campaign page becomes a live pm-AMM market after an eligible launch, then handles resolution, claims and refunds. Participants sign their own transactions. Everything runs on Solana devnet with test tokens that have no monetary value.

- **Live app:** https://opencall-app.vercel.app
- **Try it now:** https://opencall-app.vercel.app/devnet/try
- **Open showcase campaigns:** https://opencall-app.vercel.app/devnet/c/showcase
- **Public evidence:** https://opencall-app.vercel.app/devnet/evidence
- **API description (OpenAPI):** https://opencall-app.vercel.app/api/v1/openapi.json

**For judges, two clicks:** [try a 1 tUSDC trade](https://opencall-app.vercel.app/devnet/try) on a live market, then [see one question go from request to settlement](https://opencall-app.vercel.app/devnet/evidence) in recorded, Explorer-linked transactions. The build each service runs is listed on [Status](https://opencall-app.vercel.app/status).

## Try it in three minutes

1. Open [/devnet/try](https://opencall-app.vercel.app/devnet/try) and create a test wallet in your browser, or connect a Wallet Standard wallet set to devnet.
2. Sign in. The wallet signs a message; nothing moves.
3. The wallet receives a one-time starter kit: 0.05 devnet SOL for fees and 100 tUSDC test tokens.
4. Open the [showcase community](https://opencall-app.vercel.app/devnet/c/showcase):
   - **Live market:** buy or sell YES and NO, swap between them, add liquidity or redeem pairs. Quotes show the fee, minimum received and price impact before you sign.
   - **Funding campaign:** commit opening liquidity to one side. If it misses its target when commitments close, every committer can claim a refund.
5. Follow each transaction on the campaign page, in [Activity](https://opencall-app.vercel.app/devnet/activity) and on the [evidence page](https://opencall-app.vercel.app/devnet/evidence), with Solana Explorer links.

To try the operator side, use **Create a community** on the home page. From there you can collect a request, approve it, sign a brief and create a vault.

## The problem

A community with an audience has questions it wants to trade on, but a question is not a funded market. Operators collect suggestions in chats and polls, then either list the market somewhere else or provide all the opening liquidity themselves. A thin market makes trading expensive and discourages participation. Requesting, funding, sharing, trading and settling usually happen in different places.

Most markets stay small. A [CNBC analysis](https://longbridge.com/en/news/291550906) reports that about 70% of closed Polymarket markets in its sample had under $10,000 in volume. [Polymarket](https://help.polymarket.com/en/articles/13364541-how-are-markets-created) and [Kalshi](https://help.kalshi.com/en/articles/13823833-suggesting-a-new-market) both take market suggestions rather than open listings, so "request a market" is already a familiar step. OpenCall turns that request into a funded market whose contributors can claim liquidity positions.

**Who it is for:** community leads (Discord servers, newsletters, DAOs, clubs) who want branded markets for their audience; members who want a market nobody has listed; analysts who want verifiable on-chain records.

## How it works

1. **Request.** Members submit a YES or NO question with a cutoff, sources and proposed conditions. Moderators approve or decline it, with a reason.
2. **Publish the rules.** The market authority signs a canonical brief (RFC 8785, SHA-256, Ed25519). The vault creation transaction carries the brief hash in a memo, so the rules cannot quietly change.
3. **Commit opening liquidity.** Members commit test collateral to a PREDICT binary commitment vault. The YES/NO split sets the opening price. A commitment becomes a liquidity position, not an outcome-token purchase.
4. **Launch and trade.** A durable keeper launches eligible vaults, a step anyone can trigger. The same URL becomes a pm-AMM market with all six swap directions, liquidity deposit and withdrawal, and pair redemption.
5. **Resolve and settle.** The named authority resolves after trading ends, citing reviewed evidence and a signed rationale. Holders claim winnings, and liquidity providers claim residual tokens. Underfunded campaigns refund.

## Why Solana and PREDICT's pm-AMM

- **Small commitments make sense.** Fees are a fraction of a cent, so a member can commit a few dollars.
- **Launch is permissionless.** PREDICT's `launchVaultMarket` can be called by anyone once a vault is eligible. OpenCall's keeper does it automatically, and any user can do it from the page if the keeper is down.
- **Positions live in the user's wallet.** YES and NO are ordinary SPL tokens, and liquidity positions are program accounts owned by the wallet. OpenCall never takes custody.
- **pm-AMM fits small markets with an end date.** An order book needs market makers that a niche question rarely has. LMSR needs someone to fund a subsidy they expect to lose, which is the cost OpenCall shares. A constant-product AMM's liquidity providers lose value faster and faster as expiry nears. A parimutuel pool has no price to exit at. pm-AMM scales liquidity with the square root of time remaining, keeping the LP's expected loss rate steady. The commitment vault in front of it turns many small commitments into opening liquidity. See [How it works](https://opencall-app.vercel.app/docs/how-it-works).

## What was built during the hackathon

Everything in this repository is new work for the Solana Perps and Prediction Markets hackathon: the web app, API, PREDICT adapter, keeper, indexer, data model, tests and docs. The repository was created on 7 December 2026. Its first commits import work done before that date in large batches, so the history does not show day-by-day progress.

Reused, with attribution in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md):

- the deployed PREDICT program and its `@pm-amm/sdk` 0.2.0
- the pm-AMM quote math, ported from PREDICT's MIT-licensed helper
- open-source libraries (Next.js, Fastify, Drizzle, Solana web3.js and others)

OpenCall does not deploy its own on-chain program.

## Evidence

[108-second captioned QA walkthrough](https://opencall-app.vercel.app/devnet-walkthrough.webm) · [Fresh phone-wallet trade recording](https://opencall-app.vercel.app/devnet-phone-trade.webm). These are controlled devnet demonstrations, not outside adoption.

Start with the [featured public walkthrough](https://opencall-app.vercel.app/devnet/evidence): one QA campaign, its signed brief, two deposits, keeper launch, trade and settlement. The refund is a separate campaign. [Operator pilot guide and sample questions](docs/operator-pilot.md). [Release acceptance and recording script](docs/submission-release.md).

- **Full lifecycle on devnet.** Create vault, commit on both sides, keeper launch, LP claim, all six swap directions, LP deposit and withdrawal, pair redemption, transferred-token discovery, an underfunded refund, authority resolution, winnings and residual claims. Run by `pnpm test:devnet` and recorded with Explorer links in [docs/devnet-verification.md](docs/devnet-verification.md).
- **On the live deployment:** an earlier QA run's resolved and refunded campaigns, labelled QA, and the team-run showcase campaigns, labelled as run by the OpenCall team. The landing page and `/stats` report community, team and QA activity separately.
- **Fee check.** Decoded swaps show the 2% fee on the collateral leg, split equally between the PREDICT DAO and the market creator. Direct YES/NO swaps pay no collateral fee.

**Traction, honestly:** as of 8 December 2026 there is no organic usage yet. Every transaction so far comes from the OpenCall team's QA runs or showcase campaigns. No operator pilot or user interviews have been completed.

## Tests

| Suite | Command | Count | Covers |
|---|---|---:|---|
| Unit | `pnpm test:unit` | 41 | Units and rounding, brief canonicalization, lifecycle rules (property-based), quote math, transaction verification, SSRF checks, decoding of recorded devnet transactions |
| Database | `pnpm test:db` | 36 | Auth, communities, requests, briefs, pagination, analytics, operation reconciliation, wallet-sent transaction checks, keeper job leases, webhook retry and dead-letter |
| Security | `pnpm test:security` | 30 + secret scan | CSRF and origin, cross-network sessions, tenant isolation, roles, invitations, uploads, CSV injection, starter-kit abuse limits per visitor address |
| Browser | `pnpm test:e2e` | 10 per viewport | Public routes, test-wallet sign-in, error states, axe accessibility, delayed/failed collateral configuration and embed headers (desktop and mobile); one skips when no campaign exists |
| Devnet | `pnpm test:devnet` | full lifecycle | Real transactions on devnet; see above |

CI runs lint, typecheck, unit, database, security, the production build and the browser suite on every push.

## Known limitations

- **Resolution is centralised.** The authority wallet named in the brief resolves the market. PREDICT has no dispute process; the signed brief is a public commitment, not something the program enforces.
- **Upstream risk.** PREDICT's program has a single upgrade authority and no third-party audit. New preparations and keeper launches require the live program ID, owner and deployment slot to match an explicit approval stored in PostgreSQL. Missing approval, a mismatch or an unverifiable deployment blocks new writes, including after restarts. This detects upgrades; it does not establish that the approved program is safe.
- **Test token.** The live deployment uses an OpenCall test token (tUSDC, mint `2tbPE7oL8RxS1gK6J8sRHaAicepHBDKgK2rpAfPJg9XW`), not PREDICT's mUSDC. The PREDICT faucet hit its global daily cap during the build, and the starter kit needs a mint OpenCall controls. The program, fees and lifecycle are the same; wallets funded from the PREDICT faucet need tUSDC to take part. Set `DEVNET_COLLATERAL_MINT` to use mUSDC instead.
- **Liquidity deposits** can exceed Solana's compute limit on some pools ([upstream issue #12](https://github.com/sparkfun-labs/pm-amm/issues/12)). OpenCall simulates first and shows the limit instead of failing on-chain.
- **Infrastructure.** The deployment uses the public devnet RPC endpoint. A local logical backup/restore drill on 8 December restored 40 tables and 980 rows with matching counts, then reindexed three campaigns against real devnet. This was an isolated development copy, not a production disaster-recovery rehearsal.
- **Load.** On 8 December 2026, `scripts/loadtest.mjs` ran read traffic against the live deployment with 8 concurrent clients for 45 seconds per phase. Pages: 1,537 requests, 34 per second, all succeeded, p50 225 ms, p95 347 ms. API direct: 738 requests, all succeeded, p50 461 ms, p95 647 ms. The same test found that browser requests through the web proxy were rate-limited by the proxy's address rather than the visitor's. The web proxy now forwards the visitor's address under a shared secret (`WEB_PROXY_SECRET`), so the 300-requests-per-minute limit and starter-kit allowances apply per visitor. This is a small read test, not a capacity figure.
- **Mainnet** transactions are disabled (`MAINNET_WRITES_ENABLED=false`). Enabling them would first need legal review and an independent security review.

## Architecture

```mermaid
flowchart LR
  U[Wallet] -->|signs| W[Next.js web]
  W -->|/api/v1 proxy| A[Fastify API]
  A --> DB[(PostgreSQL)]
  A -->|prepare, simulate, verify, relay| S[Solana devnet / PREDICT]
  K[Keeper] -->|permissionless launch| S
  K --> DB
  I[Indexer] -->|read and decode| S
  I --> DB
  I --> N[Notifications and webhooks]
```

- `apps/web`: landing page, docs, participant, operator and public pages.
- `apps/api`: authentication, communities, briefs, unsigned transaction preparation and relay, evidence and analytics.
- `packages/pm-amm`: PREDICT adapter, instruction builders, quotes, transaction verification and decoding.
- `packages/core`: chain projection, operations, keeper jobs, ingestion, notifications and analytics.
- `packages/db`: Drizzle schema and migrations. `packages/shared`: DTOs, schemas, lifecycle rules and copy.
- `workers/keeper`, `workers/indexer`: persistent processes.

Every financial action follows one path. The API builds and simulates the transaction, and the browser checks the programs and fee payer. The wallet signs, and the API verifies the signed message matches what it prepared before relaying it. The API saves the signature before sending and reconciles the result from the chain. A lost response is reconciled before a new signature is ever requested.

## Run locally

Use Node 22.12–24 and pnpm 11.5.0.

```sh
pnpm install --frozen-lockfile
cp .env.example .env
pnpm infra:up
```

Keep the infrastructure terminal open if it starts embedded PostgreSQL. In another terminal:

```sh
pnpm db:migrate
pnpm dev
```

Open http://localhost:3000. The API listens on port 4000. Browsing needs no wallet.

Configure a dedicated funded `DEVNET_KEEPER_KEYPAIR_SECRET` for automatic launches; without it, anyone can launch an eligible campaign from its page. The optional `DEVNET_FAUCET_KEYPAIR_SECRET` must be the mint authority of `DEVNET_COLLATERAL_MINT` and hold devnet SOL; without it, onboarding uses the PREDICT faucet, which funds only mUSDC. Never commit credentials.

## Verify

```sh
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm test:db
pnpm test:security
pnpm build
```

Database and security tests start an isolated temporary PostgreSQL. With the app running, `pnpm exec playwright install chromium` then `pnpm test:e2e`. `node scripts/loadtest.mjs <web origin> <api origin>` sends read-only traffic to a running deployment.

### Devnet lifecycle and showcase

`pnpm test:devnet` and `pnpm showcase` need isolated funded test wallets. Set `E2E_WALLETS_DIR` to an ignored directory of Solana CLI keypair files: `authority.json`, `committer1.json`, `committer2.json`, `trader.json` and `receiver.json`. For a test mint you control, set `E2E_MINT_AUTHORITY=1` and add its authority as `faucet.json`. Never use wallets that hold real funds. `E2E_API` and `E2E_ORIGIN` point the scripts at a deployment.

`pnpm showcase` creates the team-run showcase community: one market that trades until its event cutoff, and one campaign open for funding. The authority wallet must be in the API's `OPS_WALLET_ALLOWLIST`, so the community can be labelled as team-run.

## Deployment

- **Web:** deploy separately, with `API_INTERNAL_URL` set at build time and `NEXT_PUBLIC_APP_URL` set to its public origin.
- **Backend:** one Docker image runs `SERVICE=api`, `SERVICE=keeper` or `SERVICE=indexer`. The API applies migrations before it starts listening. `WORKER_NETWORKS` chooses which networks the workers serve. Keep keeper credentials in the keeper only, and faucet credentials in the API only.
- **Monitoring:** check API `/healthz` and `/readyz`, web `/status`, and `/devnet/ops` for allowlisted operator wallets. Watch heartbeats, RPC failures, queues and the keeper's SOL balance.

No independent security audit, organic traction or production uptime is claimed.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), [SECURITY.md](SECURITY.md), [CONTRIBUTING.md](CONTRIBUTING.md) and [LICENSE](LICENSE).
