import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import { REPOSITORY } from "@/components/chrome";
import { Prose } from "@/components/prose";

export const metadata: Metadata = pageMeta("Privacy", "What OpenCall stores, what is public on Solana, and how to ask for your data to be removed.", "/privacy");

export default function Privacy() {
  return (
    <Prose title="Privacy" lead="What OpenCall stores, why, and what is public by design." updated="7 December 2026">
      <h2>Public by design</h2>
      <p>
        Solana transactions are public. Anyone can see which wallet committed, traded or claimed on a campaign, with amounts and times. OpenCall&apos;s evidence pages decode these public
        transactions. OpenCall cannot hide or delete them.
      </p>

      <h2>What OpenCall stores</h2>
      <ul>
        <li>Your wallet address, and a display name if you choose one.</li>
        <li>Requests, comments, support, follows, evidence and reports you submit, with your wallet address.</li>
        <li>Communities you create or moderate, and audit records of moderator and operator actions.</li>
        <li>Session records: a hash of your session token, its expiry, and the time of your last request. The token itself lives in an HttpOnly cookie.</li>
        <li>Transactions you prepare and sign through OpenCall, so their status can be tracked.</li>
        <li>In-app notifications and your notification preferences.</li>
        <li>Community logos, re-encoded to strip metadata. Webhook URLs, encrypted at rest.</li>
      </ul>

      <h2>What OpenCall does not do</h2>
      <ul>
        <li>No advertising or third-party analytics trackers.</li>
        <li>No email address or phone number is collected.</li>
        <li>Private keys never reach OpenCall. A devnet test wallet key stays in your browser&apos;s local storage.</li>
      </ul>

      <h2>Services involved</h2>
      <p>
        The application is hosted on cloud infrastructure that keeps standard request logs, including IP addresses, for security and debugging. Solana RPC providers see the reads and transactions
        your browser and OpenCall&apos;s servers send. When OpenCall sends a devnet starter kit, it records the wallet address, the transaction and a salted hash of your IP address, used only
        to limit kits per network address.
      </p>

      <h2>Deletion</h2>
      <p>
        You can delete your comments. Requests are kept with their revision history so decisions remain explainable; ask for removal through support. On-chain data cannot be deleted by anyone.
      </p>

      <h2>Contact</h2>
      <p>
        Open an issue on <a href={`${REPOSITORY}/issues`}>GitHub</a>. For security reports, use <a href={`${REPOSITORY}/security/advisories/new`}>a private security advisory</a>.
      </p>
    </Prose>
  );
}
