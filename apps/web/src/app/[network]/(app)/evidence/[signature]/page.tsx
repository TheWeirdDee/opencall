import type { Metadata } from "next";
import Link from "next/link";
import { formatUnits, type ChainEventDto, type Network } from "@opencall/shared";
import { CopyButton, Notice, PageHeader, Panel } from "@/components/ui";
import { serverGet } from "@/lib/api";
import { local, utc } from "@/lib/format";

interface Receipt {
  signature: string;
  slot: number;
  blockTime: string | null;
  status: string;
  finality: string;
  feeLamports: number | null;
  events: ChainEventDto[];
  explorerUrl: string;
}

type Params = Promise<{ network: Network; signature: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { signature } = await params;
  return { title: `Transaction ${signature.slice(0, 8)}…`, robots: { index: false } };
}

export default async function ReceiptPage({ params }: { params: Params }) {
  const { network, signature } = await params;
  const receipt = await serverGet<Receipt>(network, `/evidence/${signature}`, 30);
  return (
    <div className="grid max-w-4xl gap-6">
      <PageHeader eyebrow={<Link href={`/${network}/evidence`}>Public evidence</Link>} title="Transaction receipt">
        <span className="break-all font-mono text-sm">{signature}</span> <CopyButton value={signature} label="Copy transaction signature" />
      </PageHeader>
      {!receipt ? (
        <Notice tone="amber">Transaction data is not available from RPC yet, or it does not belong to a public OpenCall campaign on {network}.</Notice>
      ) : (
        <>
          <Panel className="grid gap-3 text-sm">
            <dl className="grid gap-2 sm:grid-cols-[160px_1fr]">
              <dt className="text-muted">Network</dt>
              <dd>{network}</dd>
              <dt className="text-muted">Status</dt>
              <dd>
                {receipt.status}, {receipt.finality}
              </dd>
              <dt className="text-muted">Slot</dt>
              <dd className="num">{receipt.slot}</dd>
              <dt className="text-muted">Block time</dt>
              <dd>{receipt.blockTime ? `${utc(receipt.blockTime)} (${local(receipt.blockTime)})` : "Unavailable"}</dd>
              <dt className="text-muted">Network fee</dt>
              <dd className="num">{receipt.feeLamports !== null ? `${formatUnits(BigInt(receipt.feeLamports), 9)} SOL` : "Unavailable"}</dd>
            </dl>
            <a href={receipt.explorerUrl} target="_blank" rel="noopener noreferrer" className="justify-self-start underline">
              View on explorer
            </a>
          </Panel>
          {receipt.events.map((e) => (
            <Panel key={`${e.type}-${e.actor}`} className="grid gap-2 text-sm">
              <h2 className="font-medium">{e.type.replace("_", " ")}</h2>
              <dl className="grid gap-2 sm:grid-cols-[160px_1fr]">
                <dt className="text-muted">Campaign</dt>
                <dd>{e.question}</dd>
                <dt className="text-muted">Signer</dt>
                <dd className="break-all font-mono">{e.actor}</dd>
                <dt className="text-muted">Input (raw)</dt>
                <dd className="num">{e.inputRaw ?? "—"}</dd>
                <dt className="text-muted">Output (raw)</dt>
                <dd className="num">{e.outputRaw ?? "—"}</dd>
                <dt className="text-muted">Fees to DAO / creator (raw)</dt>
                <dd className="num">
                  {e.feeDaoRaw ?? "unknown"} / {e.feeCreatorRaw ?? "unknown"}
                </dd>
                <dt className="text-muted">Labels</dt>
                <dd>
                  {e.classification === "qa" ? "Automated QA run. " : e.classification === "staff" ? "Campaign run by the OpenCall team. " : ""}
                  {e.attributed ? "Submitted through OpenCall." : "Submitted outside OpenCall."}
                </dd>
              </dl>
            </Panel>
          ))}
        </>
      )}
    </div>
  );
}
