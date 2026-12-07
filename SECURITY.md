# Security policy

OpenCall runs on Solana devnet with test tokens. Mainnet transactions are disabled.

## Reporting a vulnerability

Report privately through a GitHub security advisory:
https://github.com/TheWeirdDee/opencall/security/advisories/new

Do not open a public issue for a vulnerability. Include the affected route or
package, steps to reproduce, and the request ID shown with any error. Never send a
private key or seed phrase; nobody working on OpenCall will ask for one.

There is no bug bounty and no guaranteed response time.

## Scope

In scope: this repository's web app, API, keeper and indexer, and the deployment
built from it. Out of scope: the PREDICT program and SDK (report those upstream),
Solana itself, wallets, and RPC providers.

## Design notes for reviewers

- Wallet sign-in uses one-time challenges bound to origin, network and expiry.
  Sessions are HttpOnly cookies scoped per network; only a token hash is stored.
- State-changing requests need a matching Origin and a CSRF token.
- The browser re-checks every prepared transaction before signing: fee payer,
  and an allowlist of programs (PREDICT, compute budget, associated token, memo).
- The keeper holds only its own low-balance payer key. It can launch eligible
  vaults, which is permissionless; it cannot move participant funds or resolve.
- Webhook URLs and secrets are encrypted at rest; outbound delivery refuses
  private, loopback and link-local addresses.
- Uploaded logos are size-limited, checked by content, and re-encoded.
