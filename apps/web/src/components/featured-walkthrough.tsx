import Link from "next/link";
import { Panel } from "./ui";

const campaign = "220734d2-a7d8-467f-8ade-2f5ee5485ca4";
const refund = "8fb1f49e-8de6-4280-9b2d-100ac89cac8c";
const receipts = [
  ["Create one vault", "hoeP2gSJ6Atw2j7QRe5gTyYWhQUdorEt7t9SFCdePAQGnbknPAgqhzQDaqJBSb73Ee8xBNwsJsTqJwu4R7BTUdZ"],
  ["Wallet A commits 6 tUSDC", "5dyM9Q6aCTWnMsZ9SSL8XukrXM7ZyfK15qe8TswFwZVnRumvoepKR8AsbEzxeuS7pSqExQhJapZmSFAhc2YEG1yK"],
  ["Wallet B commits 5 tUSDC", "UEkDSHAZbTfxJTdshAezRXkXSWfKU5NZgfParmqYeMnoJUjxXVVdNxyxquYV8XqLSDKo283m4qt3jbX3UHWArmv"],
  ["Keeper launches trading", "2vbcVDMxAxW6Xxx73WHiVKRcbMuVucwFLU8BgsMGQVAdV2sWx7Hqu3YKQECUErfCEo66maKL2oLWCFX1SwXohToR"],
  ["Trader buys YES", "2nTUgxxhfwZQvdHPPViCckJwCoZ7hwoBHeqdfEoEhCRRFkxaYLc3tMgrnaFCZ2swQLbFoYBUzwyh12GSTvR1TBZA"],
  ["Authority resolves", "5F1EApM7W371M7E3kRr9DzXg4wSkJ8S9z1LFoC7jPmobhhJzeMDXqiBKYJBXAB1KGKT8ZuPBZsns7kQrNSFQk2rf"],
  ["Trader claims winnings", "2KD91BajGXpX29fsBXp74qQRTDFD6s1oK3H2MATUYToH7y9BUnn42pG79QXpi1UgpLPa5KvJbmBjdUDTqEaEfBXx"],
];

export function FeaturedWalkthrough() {
  return <Panel className="grid gap-4">
    <h2 className="text-xl font-medium">One question, from request to settlement</h2>
    <p className="text-sm text-muted">The operator problem: my community wants a market, but I do not want to fund the entire opening pool myself. This historical devnet QA walkthrough demonstrates the mechanism; its question and wallets are team operated. It is not an outside operator pilot. The 108-second captioned video follows historical QA receipts; the separate phone recording shows a fresh wallet trading on the live showcase.</p>
    <video className="w-full rounded-xl border border-line" controls preload="metadata" aria-label="Captioned 108-second devnet QA walkthrough">
      <source src="/devnet-walkthrough.webm" type="video/webm" />
      <a href="/devnet-walkthrough.webm">Watch the captioned QA walkthrough</a>
    </video>
    <details className="grid gap-3 text-sm">
      <summary className="cursor-pointer py-2 underline">Fresh 390 px wallet: starter kit, quote, signing and finalized trade</summary>
      <video className="mx-auto mt-3 max-h-[680px] max-w-full rounded-xl border border-line" controls preload="none" aria-label="Fresh phone wallet onboarding and real devnet trade">
        <source src="/devnet-phone-trade.webm" type="video/webm" />
        <a href="/devnet-phone-trade.webm">Watch the phone trade recording</a>
      </video>
      <p className="mt-3 text-muted">Recorded 8 December 2026 at 13:05 UTC on web/API release 247ece2. Paid 1 tUSDC, received 1.727392 YES, fee 0.02 tUSDC. <Link className="underline" href="/devnet/evidence/YZQhPNVWPeS7xYrj6iB5a4AHhkeGPpFP2tNPvZp6QvrTuDye8fHd4fC7FDcCbr5PUMAsKRhRFuhb94wHxafxkMa">Finalized receipt</Link>. Controlled QA, not outside usage.</p>
    </details>
    <div className="flex flex-wrap gap-4 text-sm underline">
      <Link href={`/devnet/c/opencall-demo/campaigns/${campaign}`}>Completed campaign and rules</Link>
      <a href={`/api/v1/devnet/campaigns/${campaign}/brief`}>Authority-signed brief</a>
      <Link href="/devnet/c/showcase/campaigns/c178ac6e-fba0-4ba8-a33f-50b95d98d273">Try the separate live showcase</Link>
    </div>
    <ol className="grid gap-2 text-sm sm:grid-cols-2">
      {receipts.map(([label, signature], i) => <li key={signature}><Link className="underline" href={`/devnet/evidence/${signature}`}>{i + 1}. {label}</Link></li>)}
    </ol>
    <h3 className="font-medium">What Solana does here</h3>
    <p className="text-sm text-muted">OpenCall manages requests, moderation, signed briefs, transaction preparation and indexing. PREDICT executes commitments, vault custody, launch, trading and payouts on Solana. Two wallets pool 11 tUSDC in one vault; their 6 YES / 5 NO split sets the opening price. Anyone can trigger an eligible launch, as the keeper receipt shows. Contributors can claim liquidity positions. The named authority controls resolution; the signed brief does not enforce its rules on-chain.</p>
    <p className="text-sm text-muted">Separate underfunded QA campaign: <Link className="underline" href={`/devnet/c/opencall-demo/campaigns/${refund}`}>campaign</Link> and <Link className="underline" href="/devnet/evidence/Bp1bVaougjTkMxC2HcYN6q4bSbeq4Z5tG9ZHSrzmmLKHbXgk8WAQ61jCnG33kTFpUQQnLVDHb7x67diBf8Jvvne">2 tUSDC refund receipt</Link>. This refund is not part of the settled market above. All tokens have no monetary value.</p>
  </Panel>;
}
