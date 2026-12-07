import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import Link from "next/link";
import { Prose } from "@/components/prose";

export const metadata: Metadata = pageMeta("For members", "Ask questions, commit opening liquidity, trade, refund and claim on OpenCall.", "/docs/members");

export default function Members() {
  return (
    <Prose title="For members" lead="Ask, fund, trade and claim.">
      <h2>Ask a question</h2>
      <p>
        On a community page choose <strong>Request a market</strong>. Write a question that resolves YES or NO, set the event cutoff, add one to five https sources and say exactly what makes the
        answer YES and what makes it NO. Support and comment on other requests to show moderators what matters.
      </p>
      <h2>Commit opening liquidity</h2>
      <p>
        While a campaign is funding, pick a side and commit. Your side shapes the opening price. Your commitment is not a purchase of outcome tokens: after launch it becomes a liquidity position.
        Claim it from the campaign page.
      </p>
      <h2>Refunds</h2>
      <p>If the target is missed, or the vault was funded but not launched in time, choose Refund on the campaign page. You get your full commitment back. Network fees are not refunded.</p>
      <h2>Trade</h2>
      <p>
        On a live market choose a direction, enter an amount and request a quote. You see the estimated output, the minimum you accept, the fee and the price impact. Quotes expire after 15
        seconds. If the price moves past your minimum, the trade fails instead of filling worse.
      </p>
      <h2>Settlement</h2>
      <p>
        After the authority resolves, winning tokens redeem for collateral through Claim winnings. Liquidity providers claim their residual tokens. Members can submit evidence for the authority
        before resolution.
      </p>
      <p>
        Track everything in <Link href="/devnet/portfolio">Portfolio</Link> and <Link href="/devnet/activity">Activity</Link>.
      </p>
    </Prose>
  );
}
