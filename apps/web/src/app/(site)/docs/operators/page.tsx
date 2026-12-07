import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import Link from "next/link";
import { Prose } from "@/components/prose";

export const metadata: Metadata = pageMeta("For community operators", "Set up a community, review requests, sign a brief, publish a vault and resolve the market.", "/docs/operators");

export default function Operators() {
  return (
    <Prose title="For community operators" lead="From an empty community to a resolved market.">
      <h2>Create the community</h2>
      <p>
        <Link href="/devnet/app/new">Create a community</Link> with a name, an address and an accent colour. The wallet that creates it becomes the owner. Upload a logo and add moderators from
        Settings. Invitations are single-use links that expire after seven days and can be locked to one wallet.
      </p>
      <h2>Collect and review requests</h2>
      <p>
        Share your community&apos;s request link. In the operator area, open <strong>Requests</strong> to approve clear questions or decline them with a reason the requester sees. OpenCall flags
        similar questions with the same cutoff. Revisions are kept.
      </p>
      <h2>Draft and sign the brief</h2>
      <ul>
        <li>Open an approved request and choose <strong>Commission this request</strong>. This creates a private draft.</li>
        <li>Fill in the source policy and the postponement rule, set the funding target, the commitment window and the trading window, and name the authority wallet.</li>
        <li>
          Choose <strong>Review market brief</strong> to see the exact rules, the planned close times and the SHA-256 hash, then <strong>Sign brief</strong> with the authority wallet.
        </li>
      </ul>
      <p>Any edit after signing returns the draft to unsigned, so the old signature can never publish new terms.</p>
      <h2>Publish</h2>
      <p>
        <strong>Create commitment vault</strong> sends one transaction from the authority wallet. It creates the PREDICT vault and carries the brief hash in a memo. OpenCall publishes the campaign
        only after it verifies that transaction on-chain.
      </p>
      <h2>Launch</h2>
      <p>
        When commitments close and the target is met, OpenCall&apos;s keeper submits the launch. Launch is permissionless, so anyone can also launch from the campaign page. If the target is missed
        or the window passes, committers refund.
      </p>
      <h2>Resolve</h2>
      <p>
        After trading ends, open <strong>Resolution</strong>. Review evidence members submitted, choose YES or NO, write a rationale and sign. If reviewed evidence argues the other way, you must
        acknowledge it first. Resolution is final.
      </p>
      <h2>Measure</h2>
      <p>
        <strong>Analytics</strong> shows the funnel from request to resolution, funding success, volume and fees from indexed transactions, with CSV export. Connect Discord or a signed HTTPS
        webhook in Settings to announce campaign events.
      </p>
    </Prose>
  );
}
