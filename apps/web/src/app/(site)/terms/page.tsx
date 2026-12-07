import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import Link from "next/link";
import { REPOSITORY } from "@/components/chrome";
import { Prose } from "@/components/prose";

export const metadata: Metadata = pageMeta("Terms", "The terms for using OpenCall, a community prediction market tool on Solana.", "/terms");

export default function Terms() {
  return (
    <Prose title="Terms of use" lead="Plain terms for an experimental, open source application." updated="7 December 2026">
      <h2>What this service is</h2>
      <p>
        OpenCall is open source software, published under the MIT licence at <a href={REPOSITORY}>GitHub</a>. The hosted version runs on Solana devnet with test tokens that have no monetary
        value. Mainnet transactions are disabled.
      </p>

      <h2>No guarantees</h2>
      <p>
        The service is provided as is, without warranty and without any uptime or support commitment. It may change, reset or stop at any time. Devnet itself may be reset by Solana, which removes
        all devnet state.
      </p>

      <h2>Your responsibilities</h2>
      <ul>
        <li>You control your wallet and approve every transaction yourself. Read what you sign.</li>
        <li>Do not submit questions about private individuals, violence, or anything unlawful. Moderators and operators may hide such content.</li>
        <li>Do not attempt to disrupt the service, other users, or the underlying programs.</li>
        <li>Check that taking part in prediction markets is lawful where you are.</li>
      </ul>

      <h2>Markets and outcomes</h2>
      <p>
        Each market is resolved by its named authority, not by OpenCall. OpenCall does not guarantee that any market launches, trades, resolves correctly or resolves at all. See{" "}
        <Link href="/docs/risks">market risks</Link>.
      </p>

      <h2>Moderation</h2>
      <p>
        Community owners and moderators decide which requests to approve within their community. Platform operators may hide content from listings. Hiding never affects on-chain funds: refunds and
        claims remain available from direct campaign links.
      </p>
    </Prose>
  );
}
