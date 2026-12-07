"use client";

import Link from "next/link";
import type { OperationState } from "@/lib/operations";
import { useWallet } from "./providers";
import { Address, Notice } from "./ui";

/** Live, announced status for one financial action. */
export function OperationStatus({ state }: { state: OperationState }) {
  const { network } = useWallet();
  if (state.phase === "idle" || !state.message) return null;
  const tone = state.phase === "failed" ? "danger" : state.phase === "confirmed" || state.phase === "finalized" ? "lime" : "neutral";
  return (
    <div aria-live="polite">
      <Notice tone={tone}>
        <p>{state.message}</p>
        {state.operation?.signature && (
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            Transaction <Address network={network} address={state.operation.signature} tx />
          </p>
        )}
        {state.phase === "pending" && (
          <p className="mt-1 text-xs">
            <Link href={`/${network}/activity`} className="underline">
              Track transaction
            </Link>
          </p>
        )}
      </Notice>
    </div>
  );
}
