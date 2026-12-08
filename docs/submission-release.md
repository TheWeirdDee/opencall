# Submission release acceptance

Source changes do not prove that the submission deployment has updated. Do not mark these checks complete without observing the public deployment.

## Release and phone check

1. Deploy the pushed commit to web, API, keeper and indexer. Vercel supplies the web commit through `VERCEL_GIT_COMMIT_SHA` at build time; other web builds must set `RELEASE_SHA`. API and workers use `RELEASE_SHA` or `RAILWAY_GIT_COMMIT_SHA`. Rebuild the web app when its release changes.
2. Open `/status`. Record the full web and API revisions and the keeper/indexer revisions from their heartbeats. Older workers display no revision until redeployed. Healthy heartbeats alone do not prove version alignment.
3. At 390 px, in a new browser context, delay `/api/v1/devnet/config`. The form must show configuration unavailable without guessing mUSDC; quote and commit must remain disabled. Return the live tUSDC configuration, then verify the unit changes to tUSDC. Repeat with a config error. Financial preparation must refuse to proceed while configuration is absent.
4. On the exact public deployment, create a fresh test wallet, sign in, receive the starter kit, get a small quote, sign a trade and open its finalized receipt. Record URL, UTC time, all component revisions and signature. Check tUSDC through onboarding, balance, quote, signing review and receipt. This fresh public trade remains an acceptance task until recorded; historical receipts are not a new run.
5. Embed `/devnet/embed/[campaign ID]` in an iframe served from a different origin. Verify the frame renders. Its response must have `frame-ancestors *` and no `X-Frame-Options: DENY`; ordinary pages must retain DENY.

## 110-second recording script

| Time | Show and say |
|---|---|
| 0–12 s | Operator's actual question and problem: “My community wants this market, but I don't want to fund the entire opening pool myself.” Attribute only with permission; otherwise identify this as a team QA demonstration. |
| 12–28 s | Original request, approval, signed brief and authority. Show exact outcome rules and source. |
| 28–48 s | Two wallets' commitments into one vault. Explain that the split sets the opening price and commitments become LP positions. |
| 48–63 s | Keeper's permissionless launch receipt; same campaign URL now shows trading. |
| 63–87 s | Fresh wallet, tUSDC quote, fee and minimum output, signature, finalized trade receipt. |
| 87–100 s | Settlement and winnings receipts. Caption historical receipts with their original date and campaign if the featured live campaign has not ended. |
| 100–110 s | Separate underfunded campaign and refund receipt. Finish with Try, Evidence and repo URLs; devnet/test-token label remains visible. |

OpenCall handles requests, signed metadata, preparation and indexing; the existing PREDICT Solana program executes vaults, commitments, launch, trading and payouts. Keep this boundary explicit. Upload the recording to a publicly accessible host and check playback in a signed-out browser. Add the real URL at the top of Evidence and README. No published video is claimed by this repository yet.

## Local verification on 8 December 2026

Lint, typecheck, all 41 unit tests and the production build passed. Six new Playwright checks passed across desktop and phone viewports: delayed configuration, failed configuration, and framing headers. These use a recorded public team showcase campaign fixture and issue no financial transactions. They do not replace the exact-release public phone trade or a browser embedding check from another origin.

## Remaining evidence and production gates

- Outside operator pilot and approved feedback: not yet completed; use [operator-pilot.md](operator-pilot.md).
- Published narrated video and exact-release fresh phone trade: pending.
- Durable program approval is implemented in `program_approvals`. Preparation and keeper launches verify the live program against the persisted ID, owner and deployment slot. Missing approval, mismatches and RPC verification failures block new writes. The downtime-upgrade regression test passes. Migration `0005` and an explicit devnet approval must be deployed before enabling this release. Set `DEVNET_APPROVED_PROGRAM_SLOT` on the API service to the reviewed slot; migration persists that explicit approval. For later manual review use `pnpm exec tsx scripts/approve-program.ts devnet EXPECTED_SLOT OPERATOR REASON` in the target environment. This does not enable mainnet.
- 50 concurrent browse / 10 quotes per second, sustained RPC failure/failover, and backup/restore with chain reindex: pending; the earlier eight-client read sample does not satisfy them.
- Dated controlled webhook delivery/signature/opt-out evidence and controlled browser auth/operation recovery: pending.
- Mainnet remains disabled pending the independent, legal and operational gates described in the README.

The marketing navbar is sticky, matching the app navbar. Local Chromium checks at 1280 px and 390 px confirmed its top remains at 0 after scrolling 1500 px. Anchor offsets account for the header.
