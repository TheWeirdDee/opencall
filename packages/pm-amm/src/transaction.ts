// A signed transaction is relayed only if it still says exactly what was prepared.
import { ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { MEMO_PROGRAM_ID, sha256Hex } from "@opencall/shared";
import bs58 from "bs58";

export const MAX_WALLET_PRIORITY_MICRO_LAMPORTS = 2_000_000n;

export function allowedPrograms(programId: PublicKey): Set<string> {
  return new Set([
    programId.toBase58(),
    ComputeBudgetProgram.programId.toBase58(),
    ASSOCIATED_TOKEN_PROGRAM_ID.toBase58(),
    MEMO_PROGRAM_ID,
  ]);
}

export function compileUnsigned(
  instructions: TransactionInstruction[],
  feePayer: PublicKey,
  blockhash: string,
  lastValidBlockHeight: number,
): { base64: string; messageHash: string; transaction: Transaction } {
  const transaction = new Transaction({ feePayer, blockhash, lastValidBlockHeight }).add(...instructions);
  const message = transaction.serializeMessage();
  return {
    base64: transaction.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"),
    messageHash: sha256Hex(new Uint8Array(message)),
    transaction,
  };
}

const sameInstruction = (a: TransactionInstruction, b: TransactionInstruction) =>
  a.programId.equals(b.programId) &&
  a.data.equals(b.data) &&
  a.keys.length === b.keys.length &&
  // Both sides are rebuilt from the same serialized bytes, so writability matches by construction;
  // only account order and signer flags need an explicit comparison.
  a.keys.every((k, i) => k.pubkey.equals(b.keys[i].pubkey) && k.isSigner === b.keys[i].isSigner);

const isBudget = (ix: TransactionInstruction) => ix.programId.equals(ComputeBudgetProgram.programId);

export interface VerifiedTransaction {
  signature: string;
  raw: Buffer;
  blockhash: string;
}

/**
 * `landed` is for a transaction a wallet sent itself and that is already on-chain: the wallet may
 * have refreshed the blockhash before sending, which cannot change what the transaction does.
 */
export function verifySigned(
  preparedBase64: string,
  signedBase64: string,
  programId: PublicKey,
  options: { landed?: boolean } = {},
): VerifiedTransaction {
  const prepared = Transaction.from(Buffer.from(preparedBase64, "base64"));
  const raw = Buffer.from(signedBase64, "base64");
  const signed = Transaction.from(raw);

  if (!signed.feePayer || !prepared.feePayer || !signed.feePayer.equals(prepared.feePayer)) {
    throw new Error("The fee payer changed.");
  }
  if (!options.landed && signed.recentBlockhash !== prepared.recentBlockhash) throw new Error("The blockhash changed.");

  const message = signed.compileMessage();
  if (message.header.numRequiredSignatures !== 1) throw new Error("An unexpected signer was added.");

  const allowed = allowedPrograms(programId);
  for (const ix of signed.instructions) {
    if (!allowed.has(ix.programId.toBase58())) throw new Error("An unexpected program instruction was added.");
  }

  const mustMatch = prepared.instructions.filter((ix) => !isBudget(ix));
  const actual = signed.instructions.filter((ix) => !isBudget(ix));
  if (mustMatch.length !== actual.length || !mustMatch.every((ix, i) => sameInstruction(ix, actual[i]))) {
    throw new Error("The transaction no longer matches what was prepared.");
  }
  // Wallets may adjust compute settings; bound the priority fee they can add.
  for (const ix of signed.instructions.filter(isBudget)) {
    if (ix.data[0] === 3 && ix.data.readBigUInt64LE(1) > MAX_WALLET_PRIORITY_MICRO_LAMPORTS) {
      throw new Error("The priority fee is unexpectedly high.");
    }
  }
  if (!signed.signature || !signed.verifySignatures()) throw new Error("The signature is invalid.");
  return { signature: bs58.encode(signed.signature), raw, blockhash: signed.recentBlockhash! };
}
