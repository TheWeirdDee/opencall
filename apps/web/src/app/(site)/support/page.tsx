import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import Link from "next/link";
import { REPOSITORY } from "@/components/chrome";
import { Prose } from "@/components/prose";

export const metadata: Metadata = pageMeta("Support", "How to get help with OpenCall, report a problem or ask about a transaction.", "/support");

export default function Support() {
  return (
    <Prose title="Support" lead="OpenCall is maintained as an open source project. Support happens in public on GitHub, with no response-time commitment.">
      <h2>Something went wrong</h2>
      <ul>
        <li>
          Check the <Link href="/status">status page</Link> first. If Solana RPC or the indexer is degraded, OpenCall pauses financial actions until data can be verified.
        </li>
        <li>
          Look up your transaction in <Link href="/devnet/activity">Activity</Link> or on the <Link href="/devnet/evidence">evidence page</Link>. Every page shows a request ID with errors: include
          it in your report.
        </li>
        <li>
          Open an issue at <a href={`${REPOSITORY}/issues/new`}>github.com/TheWeirdDee/opencall/issues</a>. Never post a private key or seed phrase. Nobody from OpenCall will ever ask for one.
        </li>
      </ul>

      <h2>Security issues</h2>
      <p>
        Report vulnerabilities privately through a <a href={`${REPOSITORY}/security/advisories/new`}>GitHub security advisory</a>, not in a public issue.
      </p>

      <h2>Funds and outcomes</h2>
      <p>
        OpenCall cannot move, return or freeze funds, and cannot change a market&apos;s outcome. Refunds and claims are always available from the campaign page while the on-chain program allows
        them.
      </p>
    </Prose>
  );
}
