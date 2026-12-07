import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import { Prose } from "@/components/prose";

export const metadata: Metadata = pageMeta("Market risks", "What can go wrong in a community prediction market, and what OpenCall can and cannot do about it.", "/docs/risks");

export default function Risks() {
  return (
    <Prose title="Market risks" lead="Read this before committing or trading. On devnet the tokens have no value, but the mechanics are the same." updated="7 December 2026">
      <h2>Resolution depends on one wallet</h2>
      <p>
        The market authority resolves every market alone. PREDICT has no dispute process and no reversal. The authority&apos;s signed brief records the rules they promised, but the program does
        not enforce them. If the authority resolves wrongly, or never resolves, OpenCall cannot change the outcome.
      </p>

      <h2>Liquidity can lose value</h2>
      <p>
        A commitment becomes a liquidity position after launch. As prices move toward the final outcome, a liquidity position usually ends up holding more of the losing token. Swap fees may not
        cover that loss.
      </p>

      <h2>Launch is not guaranteed</h2>
      <p>
        A vault launches only if PREDICT accepts it: the funding target must be met and the launch must happen before the launch window closes. If it does not launch, you can refund your
        commitment. Network fees are not refunded.
      </p>

      <h2>Prices move between quote and execution</h2>
      <p>
        Quotes come from the latest market state OpenCall could read. Another trade can land first. Your transaction fails rather than filling below the minimum shown, but network fees may still
        be charged.
      </p>

      <h2>Software and infrastructure</h2>
      <ul>
        <li>The PREDICT program and OpenCall are new software and may contain bugs. Neither has a public audit that OpenCall can point to.</li>
        <li>Solana RPC providers can be slow or unavailable. When data cannot be verified, OpenCall pauses financial actions rather than guessing.</li>
        <li>The devnet faucet and devnet itself can be reset or rate-limited.</li>
      </ul>

      <h2>Not financial advice</h2>
      <p>OpenCall does not recommend any market, outcome or position. Prediction markets may be restricted where you live. You are responsible for checking whether you may take part.</p>
    </Prose>
  );
}
