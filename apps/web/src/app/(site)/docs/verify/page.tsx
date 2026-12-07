import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import { Prose } from "@/components/prose";

export const metadata: Metadata = pageMeta("Verify a campaign", "Check a campaign's signed rules, its Ed25519 signature and its on-chain binding yourself.", "/docs/verify");

const script = `// Node 20+. npm install tweetnacl bs58
const nacl = require("tweetnacl");
const bs58 = require("bs58").default ?? require("bs58");
const { createHash } = require("crypto");

const API = "https://YOUR-OPENCALL-HOST/api/v1/devnet";
const id = process.argv[2]; // campaign ID from the campaign URL

(async () => {
  const { data } = await (await fetch(\`\${API}/campaigns/\${id}/brief\`)).json();
  const hash = createHash("sha256").update(data.canonicalBrief, "utf8").digest("hex");
  console.log("hash matches:", hash === data.sha256);
  console.log("message names hash:", data.signedMessage.includes(hash));
  const ok = nacl.sign.detached.verify(
    new TextEncoder().encode(data.signedMessage),
    bs58.decode(data.signature),
    bs58.decode(data.signer),
  );
  console.log("signature valid:", ok, "signer:", data.signer);
  console.log("creation transaction:", data.receipt?.creationSignature);
})();`;

export default function Verify() {
  return (
    <Prose title="Verify a campaign" lead="You do not have to trust OpenCall's page. These checks use only public data.">
      <h2>What is signed</h2>
      <p>
        Before a vault exists, the authority signs a brief: the question, YES and NO conditions, sources, source policy, postponement rule, schedule, funding target, collateral mint, program,
        network and their own address. OpenCall serialises it with RFC 8785 canonical JSON and hashes it with SHA-256. The wallet signs a short message that names that hash.
      </p>
      <h2>How it is bound to the chain</h2>
      <p>
        The transaction that creates the PREDICT vault includes a memo of the form <code>opencall:brief:v1:&lt;campaign ID&gt;:&lt;hash&gt;</code>. Anyone can open that transaction on a
        Solana explorer and compare the memo with the hash.
      </p>
      <h2>Check it yourself</h2>
      <ol className="ml-5 grid list-decimal gap-2">
        <li>On the campaign page, download the signed brief. It includes the canonical text, its hash, the signed message, the signature and the signer.</li>
        <li>Hash the canonical text with SHA-256 and compare it with the published hash.</li>
        <li>Verify the Ed25519 signature of the signed message against the signer&apos;s public key.</li>
        <li>Open the creation transaction and check that its memo carries the same hash, and that the signer created the vault.</li>
        <li>Compare the vault&apos;s on-chain close times, target and authority with the brief.</li>
      </ol>
      <pre className="overflow-x-auto rounded-xl border border-line bg-panel p-4 text-xs leading-relaxed text-ink">
        <code>{script}</code>
      </pre>
      <h2>What this proves, and what it does not</h2>
      <p>
        It proves the authority committed to these exact rules before money arrived, and that the vault belongs to them. It does not prove the authority will follow the rules: PREDICT does not
        read the brief, and resolution is the authority&apos;s choice alone.
      </p>
      <p>
        OpenCall also checks every published campaign against its brief and quarantines any whose on-chain values do not match.
      </p>
    </Prose>
  );
}
