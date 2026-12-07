# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Setup

```
pnpm install --frozen-lockfile
cp .env.example .env
pnpm infra:up
pnpm db:migrate
pnpm dev
```

`pnpm infra:up` uses Docker Compose when available, otherwise an embedded
PostgreSQL in `.data/`. The keeper stays off locally until you set
`DEVNET_KEEPER_KEYPAIR_SECRET` to a disposable devnet key.

## Before opening a pull request

```
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm test:db
pnpm test:security
```

## Rules

- No mock data in running code paths. Fixtures belong in isolated tests only.
- Never commit keys, `.env` files or wallet files. `pnpm test:security` scans
  tracked files, history and the browser bundle.
- Financial actions go through the prepare, verify, sign, follow path in
  `apps/web/src/lib/operations.ts`. Do not add a second signing path.
- User-facing copy: short sentences, no em dashes, no invented numbers.
