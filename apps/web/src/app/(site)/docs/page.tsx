import type { Metadata } from "next";
import Link from "next/link";
import { Prose } from "@/components/prose";

export const metadata: Metadata = { title: "Docs" };

export default function Docs() {
  return (
    <Prose title="OpenCall docs" lead="Guides for community operators and members. OpenCall runs on Solana devnet with test tokens. Mainnet transactions are not enabled.">
      <ul>
        <li>
          <Link href="/docs/how-it-works">How it works</Link>: requests, signed briefs, commitments, launch, trading and settlement.
        </li>
        <li>
          <Link href="/docs/risks">Read market risks</Link>: what can go wrong, and what OpenCall can and cannot do about it.
        </li>
        <li>
          <Link href="/devnet/evidence">View public evidence</Link>: every confirmed transaction on a public campaign, decoded from the chain.
        </li>
        <li>
          <Link href="/devnet/try">Try on devnet</Link>: create a test wallet, get test tokens and use a real devnet campaign.
        </li>
      </ul>

      <h2>For community operators</h2>
      <ul>
        <li>Create a community, choose its address and accent colour, and share the request link with your members.</li>
        <li>Review requests. Approve clear questions that can be answered YES or NO from a public source. Decline others with a reason.</li>
        <li>Commission an approved request. Edit the rules, the funding target and the schedule, then review the exact brief.</li>
        <li>The authority wallet signs the brief and creates the PREDICT vault. That wallet alone can resolve the market later.</li>
        <li>After trading ends, review submitted evidence, write a rationale and resolve the market. Resolution is final.</li>
      </ul>

      <h2>For members</h2>
      <ul>
        <li>Ask a question, support requests you want to see, and follow a community for updates.</li>
        <li>Commit to a funding campaign. A commitment is opening liquidity, not a bet on YES or NO.</li>
        <li>After launch, trade YES and NO tokens. After resolution, claim winnings and your liquidity position.</li>
        <li>If a campaign does not launch, refund your commitment from the campaign page.</li>
      </ul>

      <h2>FAQ</h2>
      <h3>Does OpenCall hold my funds?</h3>
      <p>No. Every financial action is a Solana transaction that your wallet signs. Funds move between your wallet and PREDICT program accounts. OpenCall prepares and checks transactions but cannot sign for you.</p>
      <h3>Who decides the outcome?</h3>
      <p>The market authority named in the signed brief and stored on-chain. OpenCall shows their signed rules and the evidence they cite, but the program does not check that the outcome follows the rules.</p>
      <h3>Why is there no mainnet?</h3>
      <p>Mainnet transactions stay disabled until the product has been reviewed for real-money use. The mainnet pages exist so configuration can be tested, and they cannot sign anything.</p>
    </Prose>
  );
}
