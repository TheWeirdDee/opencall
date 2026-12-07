// Transaction verification, quote math invariants and webhook destination checks.
import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isPublicAddress, parseWebhookUrl, resolvePublic, signPayload, toCsv } from "@opencall/core";
import { compileUnsigned, memoInstruction, quoteSwap, verifySigned, type MarketState } from "@opencall/pm-amm";
import { NETWORKS } from "@opencall/shared";

const program = new PublicKey(NETWORKS.devnet.programId);
const blockhash = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

function prepared(payer: Keypair) {
  const ix = new TransactionInstruction({ programId: program, keys: [{ pubkey: payer.publicKey, isSigner: true, isWritable: true }], data: Buffer.from([1, 2, 3]) });
  return compileUnsigned([ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }), ix, memoInstruction(payer.publicKey, "opencall:test")], payer.publicKey, blockhash, 100);
}

function sign(tx: Transaction, payer: Keypair) {
  tx.sign(payer);
  return tx.serialize().toString("base64");
}

describe("prepared transaction verification", () => {
  it("accepts the exact signed proposal", () => {
    const payer = Keypair.generate();
    const { base64 } = prepared(payer);
    const result = verifySigned(base64, sign(Transaction.from(Buffer.from(base64, "base64")), payer), program);
    expect(result.signature.length).toBeGreaterThan(80);
  });

  it("rejects added transfers, changed data, other fee payers and bad signatures", () => {
    const payer = Keypair.generate();
    const { base64 } = prepared(payer);
    const load = () => Transaction.from(Buffer.from(base64, "base64"));

    const drained = load().add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: Keypair.generate().publicKey, lamports: 1 }));
    expect(() => verifySigned(base64, sign(drained, payer), program)).toThrow(/unexpected program/);

    const changed = load();
    changed.instructions[1].data = Buffer.from([9, 9, 9]);
    expect(() => verifySigned(base64, sign(changed, payer), program)).toThrow(/no longer matches/);

    const other = Keypair.generate();
    const swapped = load();
    swapped.feePayer = other.publicKey;
    swapped.partialSign(other);
    const partial = swapped.serialize({ requireAllSignatures: false }).toString("base64");
    expect(() => verifySigned(base64, partial, program)).toThrow(/fee payer/);

    const forged = load();
    forged.signatures = [{ publicKey: payer.publicKey, signature: Buffer.alloc(64, 7) }];
    expect(() => verifySigned(base64, forged.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"), program)).toThrow(/signature/);

    const greedy = load();
    greedy.instructions.unshift(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000_000 }));
    expect(() => verifySigned(base64, sign(greedy, payer), program)).toThrow(/priority fee/);
  });
});

// A synthetic pool on the pm-AMM curve, used only to check the ported math's invariants.
// At a 50% price both reserves equal L * phi(0), with L = L0 * sqrt(T - t).
const I = (n: number) => (BigInt(Math.round(n * 1e6)) << 48n) / 1_000_000n;
function market(yes: number, no: number, lZero: number, endTs = 10_000): MarketState {
  return {
    address: "", authority: "", marketId: "1", mint: "", yesMint: "", noMint: "", collateralVault: "", startTs: 0, endTs,
    lZeroBits: I(lZero).toString(), reserveYesBits: I(yes).toString(), reserveNoBits: I(no).toString(), lastAccrualTs: 0,
    cumYesPerShareBits: "0", cumNoPerShareBits: "0", totalSharesBits: I(1).toString(), resolved: false, winningSide: 0, name: "",
  };
}

describe("quote math", () => {
  const balanced = 1e8 * (1 / Math.sqrt(2 * Math.PI));
  const pool = market(balanced, balanced, 1e6);

  it("charges the 2% fee on the collateral leg and is monotonic in size", () => {
    const small = quoteSwap(pool, "usdcToYes", 1_000_000n, 100);
    const large = quoteSwap(pool, "usdcToYes", 2_000_000n, 100);
    expect(small.feeRaw).toBe(20_000n);
    expect(large.outRaw > small.outRaw).toBe(true);
    expect(quoteSwap(pool, "yesToNo", 1_000_000n, 100).feeRaw).toBe(0n);
  });

  it("never returns more collateral than a sold position could carry", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 1_000n, max: 20_000_000n }), (amount) => {
        const out = quoteSwap(pool, "yesToUsdc", amount, 100);
        expect(out.outRaw <= amount).toBe(true);
      }),
      { numRuns: 50 },
    );
  });

  it("refuses to quote an ended or resolved market", () => {
    expect(() => quoteSwap(pool, "usdcToYes", 1_000_000n, 10_000)).toThrow(/ended/);
    expect(() => quoteSwap({ ...pool, resolved: true }, "usdcToYes", 1_000_000n, 100)).toThrow();
  });
});

describe("webhook destinations", () => {
  it("rejects private, loopback, link-local and mapped addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "100.64.0.1"]) {
      expect(isPublicAddress(ip)).toBe(false);
    }
    expect(isPublicAddress("1.1.1.1")).toBe(true);
  });

  it("requires https, no credentials, default port and the Discord host for Discord", () => {
    expect(() => parseWebhookUrl("http://example.com/hook", "generic")).toThrow();
    expect(() => parseWebhookUrl("https://user:pw@example.com/hook", "generic")).toThrow();
    expect(() => parseWebhookUrl("https://example.com:8443/hook", "generic")).toThrow();
    expect(() => parseWebhookUrl("https://127.0.0.1/hook", "generic")).toThrow();
    expect(() => parseWebhookUrl("https://example.com/api/webhooks/1/x", "discord")).toThrow();
    expect(parseWebhookUrl("https://discord.com/api/webhooks/1/abc", "discord").hostname).toBe("discord.com");
  });

  it("refuses a hostname that resolves to a private address (DNS rebinding)", async () => {
    await expect(resolvePublic("rebind.example", async () => [{ address: "10.0.0.5", family: 4 }])).rejects.toThrow();
    await expect(resolvePublic("mixed.example", async () => [{ address: "1.1.1.1", family: 4 }, { address: "127.0.0.1", family: 4 }])).rejects.toThrow();
  });

  it("signs payloads with a timestamped HMAC", () => {
    expect(signPayload("secret", 1700000000, "{}")).toMatch(/^t=1700000000,v1=[0-9a-f]{64}$/);
  });
});

describe("CSV export", () => {
  it("neutralises spreadsheet formulas and quotes separators", () => {
    expect(toCsv(["a"], [["=HYPERLINK(\"x\")"], ["+1"], ["a,b"]])).toBe('a\r\n"\'=HYPERLINK(""x"")"\r\n\'+1\r\n"a,b"\r\n');
  });
});
