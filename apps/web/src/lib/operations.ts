"use client";

// One path for every financial action: prepare on the server, check it in the browser,
// sign in the wallet, then follow the chain until the outcome is known.
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { ComputeBudgetProgram, Transaction } from "@solana/web3.js";
import { COPY, MEMO_PROGRAM_ID, type OperationDto, type PrepareInput, type PreparedDto } from "@opencall/shared";
import { declined, useWallet } from "@/components/providers";
import { ApiError, get, send } from "./api";

const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

export type Phase =
  | "idle"
  | "preparing"
  | "awaiting_signature"
  | "submitting"
  | "confirmed"
  | "finalized"
  | "pending"
  | "failed";

export interface OperationState {
  phase: Phase;
  message: string | null;
  operation: OperationDto | null;
  prepared: PreparedDto | null;
}

const TERMINAL_FAIL = ["confirmed_failed", "expired_unlanded", "rejected", "mismatch"];

/** Refuse to sign anything other than the instructions OpenCall said it prepared. */
function checkPrepared(prepared: PreparedDto, wallet: string) {
  const transaction = Transaction.from(Buffer.from(prepared.transaction, "base64"));
  if (transaction.feePayer?.toBase58() !== wallet || prepared.feePayer !== wallet) {
    throw new Error("The prepared transaction is for a different wallet. Reload and try again.");
  }
  const allowed = new Set([prepared.programId, ComputeBudgetProgram.programId.toBase58(), ATA_PROGRAM, MEMO_PROGRAM_ID]);
  if (!transaction.instructions.every((ix) => allowed.has(ix.programId.toBase58()))) {
    throw new Error("The prepared transaction contains an unexpected instruction. It was not signed.");
  }
  return transaction;
}

export function messageFor(operation: OperationDto): string {
  switch (operation.status) {
    case "finalized":
      return COPY.finalized;
    case "confirmed":
      return COPY.confirmed;
    case "confirmed_failed":
      return COPY.confirmedError;
    case "expired_unlanded":
      return COPY.expired;
    case "broadcast_unknown":
      return COPY.broadcastUnknown;
    case "signed":
    case "broadcast":
      return "Submitted. Checking whether it landed.";
    default:
      return operation.error ?? "The transaction did not complete.";
  }
}

export function useOperation() {
  const { network, wallet, ensureSession, config } = useWallet();
  const queryClient = useQueryClient();
  const [state, setState] = useState<OperationState>({ phase: "idle", message: null, operation: null, prepared: null });
  const busy = useRef(false);

  const follow = useCallback(
    async (operation: OperationDto) => {
      let current = operation;
      const deadline = Date.now() + 75_000;
      while (["signed", "broadcast", "broadcast_unknown"].includes(current.status) && Date.now() < deadline) {
        setState((s) => ({ ...s, phase: "pending", operation: current, message: messageFor(current) }));
        await new Promise((r) => setTimeout(r, 2500));
        current = await get<OperationDto>(network, `/operations/${current.id}`).catch(() => current);
      }
      const stillChecking = ["signed", "broadcast", "broadcast_unknown"].includes(current.status);
      const phase: Phase =
        current.status === "finalized"
          ? "finalized"
          : current.status === "confirmed"
            ? "confirmed"
            : TERMINAL_FAIL.includes(current.status)
              ? "failed"
              : "pending";
      setState((s) => ({
        ...s,
        phase,
        operation: current,
        // Stop blocking the button once the live poll ends; the Activity page keeps reconciling.
        message: stillChecking
          ? "Still confirming. Track the transaction in Activity, or try the action again to check."
          : messageFor(current),
      }));
      await queryClient.invalidateQueries();
      return current;
    },
    [network, queryClient],
  );

  const run = useCallback(
    async (input: PrepareInput): Promise<OperationDto | null> => {
      if (busy.current) return null;
      busy.current = true;
      try {
        if (!config) throw new Error("Collateral configuration is unavailable. Reload and try again.");
        await ensureSession();
        if (!wallet) throw new Error(COPY.connect);
        setState({ phase: "preparing", message: "Preparing and simulating the transaction.", operation: null, prepared: null });
        let prepared: PreparedDto;
        try {
          prepared = await send<PreparedDto>(network, "POST", "/operations/prepare", input, { "idempotency-key": crypto.randomUUID() });
        } catch (e) {
          // An earlier signature for this action is still unsettled: follow it instead.
          const pendingId = (e as ApiError).details && ((e as ApiError).details as { operationId?: string }).operationId;
          if (e instanceof ApiError && e.code === "pending_operation" && pendingId) {
            return follow(await get<OperationDto>(network, `/operations/${pendingId}`));
          }
          throw e;
        }
        const transaction = checkPrepared(prepared, wallet.address);
        setState({ phase: "awaiting_signature", message: COPY.waitingSignature, operation: null, prepared });
        const unsigned = transaction.serialize({ requireAllSignatures: false, verifySignatures: false });
        let operation: OperationDto;
        try {
          if (wallet.signTransaction) {
            const signed = await wallet.signTransaction(new Uint8Array(unsigned));
            setState((s) => ({ ...s, phase: "submitting", message: "Submitting to Solana." }));
            operation = await send<OperationDto>(network, "POST", `/operations/${prepared.operationId}/broadcast`, {
              signedTransaction: Buffer.from(signed).toString("base64"),
            });
          } else if (wallet.signAndSend) {
            const signature = await wallet.signAndSend(new Uint8Array(unsigned));
            setState((s) => ({ ...s, phase: "submitting", message: "Submitted. Checking whether it landed." }));
            operation = await send<OperationDto>(network, "POST", `/operations/${prepared.operationId}/attach`, { signature });
          } else {
            throw new Error("This wallet cannot sign transactions. Connect another wallet.");
          }
        } catch (e) {
          if (declined(e)) {
            setState({ phase: "failed", message: COPY.userDeclined, operation: null, prepared });
            return null;
          }
          throw e;
        }
        return follow(operation);
      } catch (e) {
        setState((s) => ({ ...s, phase: "failed", message: (e as Error).message }));
        return null;
      } finally {
        busy.current = false;
      }
    },
    [ensureSession, follow, network, wallet, config],
  );

  const reset = useCallback(() => setState({ phase: "idle", message: null, operation: null, prepared: null }), []);
  return { ...state, run, reset, busy: !["idle", "confirmed", "finalized", "failed", "pending"].includes(state.phase) };
}
