import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import Link from "next/link";
import { Prose } from "@/components/prose";

export const metadata: Metadata = pageMeta("Getting started", "Create a test wallet, get test tokens and take part in a devnet campaign in a few minutes.", "/docs/getting-started");

export default function GettingStarted() {
  return (
    <Prose title="Getting started" lead="Everything here happens on Solana devnet with test tokens that have no value.">
      <h2>1. Get a wallet</h2>
      <p>
        Open <Link href="/devnet/try">Try on devnet</Link>. Either create a test wallet, which keeps a disposable key in this browser only, or connect a Solana wallet that supports the
        Wallet Standard and is set to devnet.
      </p>
      <h2>2. Verify the wallet</h2>
      <p>OpenCall asks you to sign a short message. It proves you control the wallet and does not move funds. Your session lasts up to 24 hours and ends after 30 minutes idle.</p>
      <h2>3. Get test funds</h2>
      <p>
        The first time a wallet signs in on devnet, OpenCall sends it a starter kit: a little devnet SOL for network fees and test collateral to commit and trade with. Each wallet gets one
        kit, and kits are limited per network address and per day. If the kit is not sent automatically, press <strong>Get starter kit</strong> on the Try page. Test tokens have no value.
      </p>
      <h2>4. Take part</h2>
      <ul>
        <li>
          <strong>Funding campaign:</strong> choose a side and commit. A commitment is liquidity, not a bet.
        </li>
        <li>
          <strong>Live market:</strong> request a quote, review the minimum you will receive, and sign the trade.
        </li>
        <li>
          <strong>Ended market:</strong> claim winnings, your liquidity position or a refund, whichever the page offers.
        </li>
      </ul>
      <p>
        Every transaction appears in <Link href="/devnet/activity">Activity</Link> with its Solana status, and your positions in <Link href="/devnet/portfolio">Portfolio</Link>.
      </p>
      <h2>Run your own community</h2>
      <p>
        Read the <Link href="/docs/operators">operator guide</Link>, then <Link href="/devnet/app/new">create a community</Link>.
      </p>
    </Prose>
  );
}
