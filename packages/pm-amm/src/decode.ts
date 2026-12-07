// Turn a confirmed transaction into PREDICT events using instruction data and the token
// movements inside each instruction. Logs are never trusted for amounts.
import type { ParsedTransactionWithMeta, PartiallyDecodedInstruction, ParsedInstruction } from "@solana/web3.js";
import { PROTOCOL_DAO } from "@opencall/shared";
import bs58 from "bs58";
import type { Protocol } from "./protocol";

export type EventType =
  | "create_vault"
  | "commit"
  | "launch"
  | "claim_lp"
  | "refund"
  | "swap"
  | "deposit_lp"
  | "withdraw_lp"
  | "redeem_pair"
  | "claim_residuals"
  | "resolve"
  | "claim_winnings";

const TYPES: Record<string, EventType> = {
  initializeVault: "create_vault",
  vaultCommit: "commit",
  launchVaultMarket: "launch",
  claimCommitter: "claim_lp",
  refundCommit: "refund",
  swap: "swap",
  depositLiquidity: "deposit_lp",
  withdrawLiquidity: "withdraw_lp",
  redeemPair: "redeem_pair",
  claimLpResiduals: "claim_residuals",
  resolveMarket: "resolve",
  claimWinnings: "claim_winnings",
};

export interface ChainEvent {
  type: EventType;
  instructionIndex: number;
  actor: string;
  vault: string | null;
  market: string | null;
  /** Direction for swaps, side for commit and resolve. */
  detail: string | null;
  inputRaw: string | null;
  outputRaw: string | null;
  /** Collateral moved on the collateral leg, used for volume. */
  collateralRaw: string | null;
  feeDaoRaw: string | null;
  feeCreatorRaw: string | null;
}

interface Movement {
  kind: "transfer" | "mint" | "burn";
  amount: bigint;
  source: string | null;
  destination: string | null;
  mint: string | null;
}

function movements(tx: ParsedTransactionWithMeta, index: number): Movement[] {
  const inner = tx.meta?.innerInstructions?.find((i) => i.index === index)?.instructions ?? [];
  const out: Movement[] = [];
  for (const raw of inner) {
    const ix = raw as ParsedInstruction;
    if (ix.program !== "spl-token" || !ix.parsed) continue;
    const { type, info } = ix.parsed as { type: string; info: Record<string, any> };
    const amount = BigInt(info.amount ?? info.tokenAmount?.amount ?? 0);
    if (type === "transfer" || type === "transferChecked") {
      out.push({ kind: "transfer", amount, source: info.source, destination: info.destination, mint: info.mint ?? null });
    } else if (type === "mintTo" || type === "mintToChecked") {
      out.push({ kind: "mint", amount, source: null, destination: info.account, mint: info.mint });
    } else if (type === "burn" || type === "burnChecked") {
      out.push({ kind: "burn", amount, source: info.account, destination: null, mint: info.mint });
    }
  }
  return out;
}

const enumKey = (value: unknown) => (value && typeof value === "object" ? Object.keys(value)[0] : null);

export function decodeEvents(protocol: Protocol, tx: ParsedTransactionWithMeta): ChainEvent[] {
  if (!tx.meta || tx.meta.err) return [];
  const idl = protocol.client.program.idl as unknown as {
    instructions: { name: string; accounts: { name: string }[] }[];
  };
  const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey.toBase58());
  // Token account address to owner, from the transaction's own balance records.
  const owners = new Map<string, string>();
  for (const b of [...(tx.meta.preTokenBalances ?? []), ...(tx.meta.postTokenBalances ?? [])]) {
    if (b.owner) owners.set(keys[b.accountIndex], b.owner);
  }

  const events: ChainEvent[] = [];
  tx.transaction.message.instructions.forEach((raw, instructionIndex) => {
    const ix = raw as PartiallyDecodedInstruction;
    if (!ix.programId.equals(protocol.programId) || !("data" in ix)) return;
    const decoded = (protocol.client.program.coder.instruction as any).decode(Buffer.from(bs58.decode(ix.data)));
    if (!decoded) return;
    const type = TYPES[decoded.name];
    if (!type) return;
    const names = idl.instructions.find((i) => i.name === decoded.name)!.accounts.map((a) => a.name);
    const account = (name: string) => {
      const i = names.indexOf(name);
      return i >= 0 ? (ix.accounts[i]?.toBase58() ?? null) : null;
    };
    const actor = account("signer") ?? account("authority") ?? account("payer")!;
    const moves = movements(tx, instructionIndex);
    const sum = (filter: (m: Movement) => boolean) => moves.filter(filter).reduce((a, m) => a + m.amount, 0n);
    const userCollateral = account("userCollateral");
    const userYes = account("userYes");
    const userNo = account("userNo");
    const data = decoded.data as Record<string, any>;

    const event: ChainEvent = {
      type,
      instructionIndex,
      actor,
      vault: account("vault") && ["create_vault", "commit", "launch", "claim_lp", "refund"].includes(type) ? account("vault") : null,
      market: account("market"),
      detail: null,
      inputRaw: null,
      outputRaw: null,
      collateralRaw: null,
      feeDaoRaw: null,
      feeCreatorRaw: null,
    };
    const credit = (a: string | null) => (a ? sum((m) => m.destination === a) : 0n);
    const debit = (a: string | null) => (a ? sum((m) => m.source === a) : 0n);

    switch (type) {
      case "create_vault":
        event.inputRaw = data.minTotal?.toString() ?? null;
        break;
      case "commit":
        event.detail = enumKey(data.side);
        event.inputRaw = debit(userCollateral).toString();
        event.collateralRaw = event.inputRaw;
        break;
      case "refund":
      case "redeem_pair":
        event.outputRaw = credit(userCollateral).toString();
        event.collateralRaw = event.outputRaw;
        break;
      case "launch":
        event.collateralRaw = sum((m) => m.kind === "transfer").toString();
        break;
      case "deposit_lp":
        event.inputRaw = debit(userCollateral).toString();
        event.collateralRaw = event.inputRaw;
        break;
      case "withdraw_lp":
      case "claim_residuals":
        event.detail = `yes=${credit(userYes)},no=${credit(userNo)}`;
        break;
      case "claim_winnings":
        event.inputRaw = (debit(userYes) + debit(userNo)).toString();
        event.outputRaw = credit(userCollateral).toString();
        event.collateralRaw = event.outputRaw;
        break;
      case "resolve":
        event.detail = enumKey(data.winningSide ?? data.side);
        break;
      case "swap": {
        const direction = enumKey(data.direction)!;
        event.detail = direction;
        const daoAccount = account("daoUsdc");
        const creatorAccount = account("creatorUsdc");
        // An omitted optional account is encoded as the program id.
        const hasCreator = creatorAccount && creatorAccount !== protocol.programId.toBase58();
        const dao = daoAccount && (owners.get(daoAccount) ?? PROTOCOL_DAO) === PROTOCOL_DAO ? credit(daoAccount) : null;
        const creator = hasCreator ? credit(creatorAccount) : 0n;
        event.feeDaoRaw = dao === null ? null : dao.toString();
        event.feeCreatorRaw = creator.toString();
        event.inputRaw = data.amountIn.toString();
        if (direction.startsWith("usdc")) {
          // Gross buy input: what left the buyer, fee included.
          event.outputRaw = sum((m) => m.kind === "mint").toString();
          event.collateralRaw = debit(userCollateral).toString();
        } else if (direction.endsWith("Usdc")) {
          // Gross sell output before the fee: everything that left the market vault.
          event.outputRaw = credit(userCollateral).toString();
          event.collateralRaw = debit(account("vault")).toString();
        } else {
          event.outputRaw = sum((m) => m.kind === "mint").toString();
          event.collateralRaw = null;
        }
        break;
      }
    }
    events.push(event);
  });
  return events;
}
