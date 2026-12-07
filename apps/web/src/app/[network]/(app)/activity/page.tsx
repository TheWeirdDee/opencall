"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { COPY, type OperationDto } from "@opencall/shared";
import { useWallet } from "@/components/providers";
import { Address, Badge, Button, Empty, ErrorState, Loading, PageHeader } from "@/components/ui";
import { get } from "@/lib/api";
import { local } from "@/lib/format";
import { messageFor } from "@/lib/operations";

const LABELS: Record<string, string> = {
  CREATE_VAULT: "Create vault",
  COMMIT: "Commit liquidity",
  LAUNCH: "Launch market",
  CLAIM_COMMITTER: "Claim liquidity position",
  REFUND: "Refund",
  SWAP: "Trade",
  DEPOSIT_LP: "Add liquidity",
  WITHDRAW_LP: "Withdraw liquidity",
  REDEEM_PAIR: "Redeem pairs",
  CLAIM_RESIDUALS: "Claim LP residuals",
  RESOLVE: "Resolve market",
  CLAIM_WINNINGS: "Claim winnings",
};

export default function ActivityPage() {
  const { network, me, setChooserOpen } = useWallet();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["private", "operations", network, me?.wallet],
    queryFn: () => get<OperationDto[]>(network, "/operations"),
    enabled: !!me,
    refetchInterval: (q) => (q.state.data?.some((o) => ["signed", "broadcast", "broadcast_unknown"].includes(o.status)) ? 4000 : 30_000),
  });
  if (!me) return <Empty title={COPY.connect} action={<Button onClick={() => setChooserOpen(true)}>Connect wallet</Button>} />;
  return (
    <div className="grid gap-8">
      <PageHeader
        title="Activity"
        actions={
          <Button variant="secondary" onClick={() => queryClient.invalidateQueries({ queryKey: ["private", "operations"] })}>
            Refresh status
          </Button>
        }
      >
        Transactions this wallet signed through OpenCall on {network}. Status comes from Solana, not from the wallet.
      </PageHeader>
      {query.isLoading ? (
        <Loading />
      ) : query.error ? (
        <ErrorState error={query.error} retry={() => query.refetch()} />
      ) : !query.data?.length ? (
        <Empty title={COPY.noHistory} />
      ) : (
        <ul className="grid gap-2">
          {query.data.map((op) => {
            const ok = ["confirmed", "finalized"].includes(op.status);
            const failed = ["confirmed_failed", "expired_unlanded", "rejected", "mismatch"].includes(op.status);
            return (
              <li key={op.id} className="grid gap-2 rounded-xl border border-line px-4 py-3 text-sm sm:grid-cols-[1fr_auto] sm:items-center">
                <div className="grid gap-1">
                  <p className="font-medium">{LABELS[op.action] ?? op.action}</p>
                  <p className="text-muted">{messageFor(op)}</p>
                  <p className="text-xs text-faint">{local(op.createdAt)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={ok ? "lime" : failed ? "danger" : "amber"}>{op.status.replace("_", " ")}</Badge>
                  {op.signature && <Address network={network} address={op.signature} tx />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
