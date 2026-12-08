// Decoding real confirmed devnet transactions from the public OpenCall deployment. Fixtures are
// getParsedTransaction responses saved verbatim; `recorded` holds what the production indexer
// stored for the same signature at the time.
import fs from "node:fs";
import path from "node:path";
import { PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { Protocol, decodeEvents } from "@opencall/pm-amm";

const protocol = new Protocol({
  network: "devnet",
  rpcUrls: ["http://127.0.0.1:1"],
  collateralMint: "2tbPE7oL8RxS1gK6J8sRHaAicepHBDKgK2rpAfPJg9XW",
});

interface Fixture {
  signature: string;
  recorded: { type: string; actor: string; inputRaw: string | null; outputRaw: string | null; feeDaoRaw: string | null; feeCreatorRaw: string | null };
  transaction: ParsedTransactionWithMeta;
}

/** JSON loses PublicKey instances; restore them where the decoder expects them. */
function load(name: string): Fixture {
  const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/devnet", `${name}.json`), "utf8"));
  const message = fixture.transaction.transaction.message;
  for (const key of message.accountKeys) key.pubkey = new PublicKey(key.pubkey);
  for (const ix of message.instructions) {
    ix.programId = new PublicKey(ix.programId);
    if (ix.accounts) ix.accounts = ix.accounts.map((a: string) => new PublicKey(a));
  }
  return fixture;
}

const only = (name: string) => {
  const { transaction, recorded, signature } = load(name);
  const events = decodeEvents(protocol, transaction);
  expect(events, signature).toHaveLength(1);
  return { event: events[0], recorded };
};

describe("decoding confirmed devnet transactions", () => {
  it.each(["create_vault", "commit", "launch", "refund", "resolve", "claim_winnings", "swap_buy", "swap_sell"])(
    "%s matches what the production indexer recorded",
    (name) => {
      const { event, recorded } = only(name);
      expect(event.type).toBe(recorded.type);
      expect(event.actor).toBe(recorded.actor);
      expect(event.inputRaw).toBe(recorded.inputRaw);
      expect(event.outputRaw).toBe(recorded.outputRaw);
      expect(event.feeDaoRaw).toBe(recorded.feeDaoRaw);
      expect(event.feeCreatorRaw).toBe(recorded.feeCreatorRaw);
    },
  );

  it("charges a buy 2% on the collateral leg, split equally between the DAO and the creator", () => {
    const { event } = only("swap_buy");
    expect(event.detail).toMatch(/^usdcTo/);
    expect(event.inputRaw).toBe("1000000");
    expect(BigInt(event.feeDaoRaw!) + BigInt(event.feeCreatorRaw!)).toBe(20_000n);
    expect(event.feeDaoRaw).toBe(event.feeCreatorRaw);
    expect(event.collateralRaw).toBe("1000000");
  });

  it("takes a sell's fee from the collateral paid out, not from the tokens sold", () => {
    const { event } = only("swap_sell");
    expect(event.detail).toMatch(/ToUsdc$/);
    const fee = BigInt(event.feeDaoRaw!) + BigInt(event.feeCreatorRaw!);
    const gross = BigInt(event.collateralRaw!);
    expect(gross - fee).toBe(BigInt(event.outputRaw!));
    expect(fee * 10_000n / gross).toBeGreaterThanOrEqual(199n);
  });

  it("reads a commitment's side and amount from instruction data and token movements", () => {
    const { event } = only("commit");
    expect(event.detail).toBe("yes");
    expect(event.vault).toBeTruthy();
    expect(event.collateralRaw).toBe(event.inputRaw);
  });

  it("reports a resolution's winning side", () => {
    expect(only("resolve").event.detail).toBe("yes");
  });

  it("ignores a transaction that failed on-chain", () => {
    const { transaction } = load("swap_buy");
    const failed = { ...transaction, meta: { ...transaction.meta!, err: { InstructionError: [1, { Custom: 6000 }] } } };
    expect(decodeEvents(protocol, failed as ParsedTransactionWithMeta)).toEqual([]);
  });
});
