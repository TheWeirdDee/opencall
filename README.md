# OpenCall

Community-requested prediction markets on Solana. Members propose sourced questions, operators publish signed rules, and participants collectively fund a PREDICT commitment vault. One campaign page follows funding, trading, resolution, claims and refunds.

The current environment is **devnet with test collateral**. Mainnet financial actions are disabled by default. The named market authority resolves outcomes; the program does not enforce that authority's interpretation of the signed rules.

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

Open http://localhost:3000. The API listens on port 4000. Browsing needs no wallet. `/devnet/try` offers a disposable browser wallet whose key stays in that browser.

Configure a dedicated funded `DEVNET_KEEPER_KEYPAIR_SECRET` for automatic launches. Without it, eligible campaigns can be launched manually. Optional `DEVNET_FAUCET_KEYPAIR_SECRET` must control the configured test collateral mint and hold devnet SOL. Otherwise onboarding uses the upstream faucet, which funds only its supported mint. Configure RPC endpoints, app origin, session secret and encryption key in `.env`. Never commit credentials.

## Verify

```sh
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm test:db
pnpm test:security
pnpm build
```

Database and security tests use an isolated temporary PostgreSQL database. With the app running:

```sh
pnpm exec playwright install chromium
pnpm test:e2e
```

Browser checks do not replace live protocol verification.

### Actual devnet lifecycle

`pnpm test:devnet` requires isolated funded test wallets. Set `E2E_WALLETS_DIR` to an ignored directory containing Solana CLI keypair files: `authority.json`, `committer1.json`, `committer2.json`, `trader.json` and `receiver.json`. Give the authority test SOL for rent and participant funding; participants need the configured test collateral.

For a disposable mint you control, set `E2E_MINT_AUTHORITY=1` and provide its authority as `faucet.json` in that directory. Never use real-money wallets. The script loads root `.env`; `E2E_API`, `E2E_ORIGIN`, `E2E_OUT`, `E2E_COMMUNITY_NAME` and `E2E_COMMUNITY_SLUG` override defaults.

The run creates a labelled QA community, publishes two signed campaigns, verifies a failed-funding refund, waits for keeper launch, trades all six directions, checks LP withdrawal and pair redemption, discovers transferred tokens in another wallet, resolves the market and checks collateral payouts. Reproduced protocol compute limits on liquidity deposit are recorded as upstream limitations; other failures stop the run. Allow fifteen minutes for actual commitment and trading windows. Evidence logs and keys remain local and ignored.

The completed controlled run and its transaction links are recorded in [Devnet verification](docs/devnet-verification.md).

## Deployment

Deploy the web app separately with `API_INTERNAL_URL` set at build time and `NEXT_PUBLIC_APP_URL` set to its public origin. The API proxy destination is compiled into the web build.

The backend image supports `SERVICE=api`, `SERVICE=keeper` and `SERVICE=indexer`, each as a persistent process. Services need the database, RPC and encryption configuration; the API also needs session/origin settings. The API applies migrations before listening. Confine keeper credentials to its worker and faucet credentials to the API.

Check API `/healthz` and `/readyz`, web `/status`, and authenticated `/devnet/ops` for allowlisted operator wallets. Monitor heartbeats, RPC failures, queues and keeper SOL. Back up PostgreSQL and test restoration before relying on a deployment. No independent security audit, organic traction or production uptime is claimed.

## Structure

- `apps/web`: public pages, operator workflows, trading and portfolio.
- `apps/api`: authenticated metadata and unsigned transaction preparation.
- `packages/pm-amm`: PREDICT integration, quotes and transaction checks.
- `packages/core`: reconciliation, indexing, launch jobs and notifications.
- `workers`: persistent keeper and indexer.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), [SECURITY.md](SECURITY.md), [CONTRIBUTING.md](CONTRIBUTING.md) and [LICENSE](LICENSE) for dependencies, security and contribution information.
