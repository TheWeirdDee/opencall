# Devnet verification

Verified on 7 December 2026, approximately 13:02 to 13:15 WAT (12:02 to 12:15 UTC). This is controlled automated QA using test collateral. It is not organic adoption, a security audit, a mainnet test, or an uptime measurement.

The run used a local OpenCall stack (API, keeper, indexer and database on the developer's machine) against the real PREDICT program on Solana devnet. Every transaction below is a real devnet transaction and can be checked on Solana Explorer. The campaign IDs belong to that local database, so they do not exist on the public deployment.

The local run completed in 787.8 seconds, including real commitment and trading windows. All six swap directions, liquidity deposit, withdrawal, pair redemption, a transferred holding, an underfunded refund, authority resolution and collateral payouts succeeded.

Local campaign IDs: funded `faaf15bd-3989-4ce3-a01b-8d105e2bd194`, refunded `3fc375db-85b5-420a-a1e4-dc1b86b2bfb1`.

## On the public deployment

The public app at https://opencall-app.vercel.app was populated the same day using the OpenCall devnet client against the production API (release `c41b05a`). That run covered request, signed brief, vault creation, two commits, keeper launch, two LP claims, three swaps (`usdcToYes`, `usdcToNo`, `noToUsdc`), authority resolution, residual and winnings claims, and an underfunded refund. Its campaigns are in the [OpenCall Demo community](https://opencall-app.vercel.app/devnet/c/opencall-demo), labelled QA, and every decoded transaction is on the [evidence page](https://opencall-app.vercel.app/devnet/evidence). The remaining actions (three more swap directions, LP deposit and withdrawal, pair redemption, a transferred holding) were verified in the local run below.

The public deployment's [showcase community](https://opencall-app.vercel.app/devnet/c/showcase) is run by the OpenCall team so visitors can trade and commit. It is labelled as team-run and reported separately from community activity.

## On-chain receipts (local run)

The table below records the local run's transactions (all six swap directions, liquidity deposit and withdrawal, pair redemption, and the full claim and refund set). The public deployment's three-swap subset is on the [evidence page](https://opencall-app.vercel.app/devnet/evidence).

| Action | Confirmed devnet transaction |
|---|---|
| CREATE_VAULT OpenCall QA run (authority) | [Explorer](https://explorer.solana.com/tx/4HWXAkFACc3aRfnAFv3JtHgmXmGSb1cPz2aU5re1kZoUrxi1msrDqStKLA3m9ZopLAYKF65zXadTiYf3wJLfwoRr?cluster=devnet) |
| CREATE_VAULT OpenCall QA refund (authority) | [Explorer](https://explorer.solana.com/tx/3gcNLsMKxeZ79HzPomKa9BHGjxPKcgDg5VXfFSmiDGtmEnrxSD58pNbkz9V3TVMPPuF4fHnBpRG6ixuSfxQHWn9w?cluster=devnet) |
| COMMIT yes 6 (alice) | [Explorer](https://explorer.solana.com/tx/28FtZX3YRkWpWVq9BQ9MrNZQwp971UjyVTVzw9y5CCeJMhEV61P6EaeKNxRC94XZ2kPEYwPARutYdWaqZSGtdABJ?cluster=devnet) |
| COMMIT no 5 (bob) | [Explorer](https://explorer.solana.com/tx/eiSxdWi1BMTggQmkKSEtsdmgELQeSC274VMQ2ae1fzQ1FsMKkJCQsvvKK7m3i9YLqaPmP6osCd5tCHECV6SYuxw?cluster=devnet) |
| COMMIT yes 2 (underfunded) (alice) | [Explorer](https://explorer.solana.com/tx/nAKv5arL2JbwPwf3DTzD5Pk41Awi7yvtS59oyQqAdkaHdytEwdYgYkK9Wjbsv4VV2MX85j1J6dWs9EFAT8Y2msA?cluster=devnet) |
| REFUND alice (alice) | [Explorer](https://explorer.solana.com/tx/34c5BLYR4knNLfUY1kTgXmBgG9NrkXfqkucaHFRiMt21rsmUUtFx3ZZRgNEjvn7xwo8Bzims7BAHgGU4cJeezkbh?cluster=devnet) |
| CLAIM_COMMITTER alice (alice) | [Explorer](https://explorer.solana.com/tx/NZdyFJmbz7penWdjx4SYWZNLnZjrKyv5uC2TTpeAEhoECDhMkXeqSHE77euajuUXebvQQW6aBvnMcmtca4mABkL?cluster=devnet) |
| CLAIM_COMMITTER bob (bob) | [Explorer](https://explorer.solana.com/tx/eD4AwLEtKPw93XGV1iLFmsQ34C19kJgnGxAu99GEovm51TdmmaRAzTKgqBgiKsmgC2SE9ffpUUy4G9SvCsCCS8E?cluster=devnet) |
| SWAP usdcToYes (trader) | [Explorer](https://explorer.solana.com/tx/2fQZRUqpAbWaH8HTEbyPDZLV4vwTU73TP7QNoaxoCANzkssEXRU6pgbm2P7Kba4kBFNzrWpTPz2tf4TCgPk8gJ6Q?cluster=devnet) |
| SWAP usdcToNo (trader) | [Explorer](https://explorer.solana.com/tx/2tQAjrmiFoYB8VorxDb5vdAvrkxFFuZhitUD3RLwouhJ2jTjCojbAdcSPyVeCJwKKUbN6VLDYWtqtcWdrkKvkmKw?cluster=devnet) |
| SWAP yesToUsdc (trader) | [Explorer](https://explorer.solana.com/tx/TkyZHRUsuYfikfbar21LGcRcp36ymLFoULigedFqeNgjZaqzJcdQAcVGgJf6TSFxtEzJizKyim4gaAEfvDDzorG?cluster=devnet) |
| SWAP noToUsdc (trader) | [Explorer](https://explorer.solana.com/tx/4Gwt2tVya9cqoRzaPSRqjjRDspV82xtCCt9tzL5L2bZPJ7v5UeXSaXymKKVqRZ8jwMmHPyAwFGp42fm5G7cBvH5X?cluster=devnet) |
| SWAP yesToNo (trader) | [Explorer](https://explorer.solana.com/tx/VL3Zjg81Yjw7QHjVPLFBF1sXftQiwkfbfeNhUSiDnhPtHCToyXQwZ2MPaex9RTEsmjWYXTGakW21FscP5rpFWYm?cluster=devnet) |
| SWAP noToYes (trader) | [Explorer](https://explorer.solana.com/tx/6vsSjQsKHLopa8EUHKuJiCW9heogWP8M6MkHGPwNu2xkZoE1k9FRx6BN7QPTU7Mdhmkwd2n2qgtg5S5ansSRDJq?cluster=devnet) |
| DEPOSIT_LP (trader) | [Explorer](https://explorer.solana.com/tx/43KA6UDECXVXFCyUiAcG3Nrq83f5ibumZMNyHAWVC6hroAqmPDtKs3rTLfYboWqCxuhTWdz9bhm57jZ9R7NjaLTG?cluster=devnet) |
| WITHDRAW_LP (alice) | [Explorer](https://explorer.solana.com/tx/4LXrQX8XL5A6mEcTAAxXjhw2a7P3xrHGZTQDHZupZQxEeyPk18XpPXnTQ5P2grVF2ZGKUuEY7C9ECzpTJohLEsk9?cluster=devnet) |
| REDEEM_PAIR (trader) | [Explorer](https://explorer.solana.com/tx/2bX1f6zMqfzv7KYToJMEjGhB2VYbvPUNg8uQwzkLRex5S6ipUfnLjBh2foEArrBV2y4bkqT8F615sECGvhFQPiAR?cluster=devnet) |
| RESOLVE (authority) | [Explorer](https://explorer.solana.com/tx/2JuMUzVd3mwg5gMEtkWET2ebcbXHs9isr1utXuAxm4che5uyb6TJTApEZCUpBqAkXZea4QPevQFuLXM5jEA3SNPo?cluster=devnet) |
| CLAIM_RESIDUALS trader (trader) | [Explorer](https://explorer.solana.com/tx/4vg8FyACUBCyNRnDMzKa1N4qhvSXS451JmCprpSHSdENAu49C8Rshjqs6TRP1BsCjsXwo5mnFKBJJFmwc1Rp316Y?cluster=devnet) |
| CLAIM_WINNINGS trader (trader) | [Explorer](https://explorer.solana.com/tx/uQy5HCXaRZ1pGvWKwTGK9byX9YsCSnQXvw9hsEUd9hGGGNC6fo3ZwUoJ3nbfSELKBwjoeCKj2NsVE24CmhFWnfr?cluster=devnet) |
| CLAIM_RESIDUALS alice (alice) | [Explorer](https://explorer.solana.com/tx/qt8vCWQ59AUySjr4BBw8JfWvqgMFXE2YyWAU7kk8jsrXhe2QEdofBN7geZgvaxDJZJNgBKPboNsWuWJgFokCLvt?cluster=devnet) |
| CLAIM_WINNINGS alice (alice) | [Explorer](https://explorer.solana.com/tx/3uP6uRyostQBRHH6GPGWnGQ2E7mFwwGCebZ2mh1n3QmLg4jRQykfAKtCJzK7YR3i8j99eo2mksGgNiwyYKbfLYPX?cluster=devnet) |
| CLAIM_RESIDUALS bob (bob) | [Explorer](https://explorer.solana.com/tx/4PcxfqeWGp1UeXyNLUBsvuBRBVQUFW4Duso35Qud1cRYX3WWT2dwU5bBPaPAjNG7WebHaffX7PCMG2fiHofRNFTV?cluster=devnet) |
| CLAIM_WINNINGS bob (bob) | [Explorer](https://explorer.solana.com/tx/5TvKVcZpfTXHA16rKzQQKqB1SHxTREtBhg4W6hTqBCcAhh3PaMht6sztsPmRuUkCqrxjPi6eMGCybKbC6JrtnZuf?cluster=devnet) |
| CLAIM_WINNINGS receiver (receiver) | [Explorer](https://explorer.solana.com/tx/4zfzFNsETDsT864cckA3ni9HvPvMHjungFBLmNwqi1XDpBGaFN7VbWAtUDtKCuahJpsHZiACf84aJpoGFPCvGqQH?cluster=devnet) |
| Permissionless keeper launch | [Explorer](https://explorer.solana.com/tx/RAu8jETQX7G6uNwp96Hd7RLoLwNJXjas9S7Tmg3pL2yiHTUuCvQH1umWAvbcWcD1TdYtNtR5gQ7FtwRWmcMA7KP?cluster=devnet) |

## Quote checks

Amounts below are raw token units with six decimals. Outputs differed slightly from previews as the pool accrued with time; every actual output exceeded its signed minimum.

| Direction | Preview output | Actual output |
|---|---:|---:|
| usdcToYes | 6542573 | 6541653 |
| usdcToNo | 5044225 | 5042948 |
| yesToUsdc | 277260 | 277254 |
| noToUsdc | 212742 | 212738 |
| yesToNo | 324978 | 324961 |
| noToYes | 193197 | 193191 |

## Assertions and limitations

- The underfunded campaign returned exactly 2,000,000 raw collateral units and marked the commitment claimed.
- LP withdrawal burned the requested share amount; pair redemption returned exactly the paired collateral amount.
- A wallet with no campaign trading history received 100,000 raw YES tokens by an ordinary SPL transfer; its portfolio discovered that holding and it later claimed settlement.
- Every winnings claim increased collateral by exactly its pre-claim winning-token balance and left no winning tokens.
- The first attempt lost its HTTP connection during a local server reload. That failed attempt was not counted as a successful run. The successful run used safe retries for reads and idempotent operation endpoints.
- Deposit liquidity succeeded for this market. This does not establish that every pool can deposit within protocol compute limits.
- These receipts prove this controlled devnet scenario; they do not establish all failure-path, independent-wallet-extension, load, restore or public-deployment requirements.

## Reproduce

Follow the isolated-wallet instructions in [README.md](../README.md#devnet-lifecycle-and-showcase) and run `pnpm test:devnet`. Exact output amounts will vary with pool state and chain time. Private keys, local database files and full local logs are ignored and are not included here.
