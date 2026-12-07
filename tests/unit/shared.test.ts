import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  U64_MAX,
  applySlippage,
  briefHash,
  canonicalize,
  contrastRatio,
  decide,
  formatUnits,
  parseUnits,
  shareFraction,
  sharesToDecimalString,
  slugSchema,
  type DecisionInput,
} from "@opencall/shared";

describe("token units", () => {
  it("parses exact six-decimal amounts and rejects everything else", () => {
    expect(parseUnits("1")).toBe(1_000_000n);
    expect(parseUnits("0.000001")).toBe(1n);
    expect(parseUnits(".5")).toBe(500_000n);
    for (const bad of ["0", "-1", "1.0000001", "1e6", "abc", "", "18446744073709.551616"]) {
      expect(() => parseUnits(bad)).toThrow();
    }
  });

  it("round-trips every representable raw amount", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 1n, max: U64_MAX }), (raw) => {
        expect(parseUnits(formatUnits(raw).replaceAll(",", ""))).toBe(raw);
      }),
    );
  });

  it("converts I80F48 LP shares with 48 fractional bits", () => {
    expect(sharesToDecimalString(5_000_000n << 48n)).toBe("5");
    expect(shareFraction(1000n, 2500)).toBe(250n);
    expect(() => shareFraction(1000n, 0)).toThrow();
  });

  it("never sets a minimum output above the quote", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: U64_MAX }), fc.integer({ min: 10, max: 500 }), (quoted, bps) => {
        const min = applySlippage(quoted, bps);
        expect(min <= quoted).toBe(true);
        expect(min >= (quoted * 9500n) / 10_000n).toBe(true);
      }),
    );
    expect(() => applySlippage(100n, 501)).toThrow();
  });
});

describe("brief canonicalization", () => {
  it("is independent of key order (RFC 8785)", () => {
    expect(canonicalize({ b: 1, a: [true, null, "x"] })).toBe('{"a":[true,null,"x"],"b":1}');
    expect(canonicalize({ a: "é " })).toBe('{"a":"é "}');
  });

  it("changes the hash when any field changes", () => {
    const brief = { question: "Will it ship?", minTotalRaw: "1000000" } as never;
    expect(briefHash(brief)).not.toBe(briefHash({ question: "Will it ship?", minTotalRaw: "1000001" } as never));
  });
});

describe("workspace inputs", () => {
  it("validates slugs and accent contrast", () => {
    expect(slugSchema.safeParse("good-name").success).toBe(true);
    for (const bad of ["ab", "-edge", "Upper", "api", "has space"]) expect(slugSchema.safeParse(bad).success).toBe(false);
    expect(contrastRatio("#D3F36C", "#111110")).toBeGreaterThan(4.5);
    expect(contrastRatio("#222222", "#111110")).toBeLessThan(4.5);
  });
});

describe("lifecycle decision", () => {
  const vault = { yesRaw: "3000000", noRaw: "2000000", minTotalRaw: "4000000", commitEndTs: 1000, marketEndTs: 2000, launched: false };
  const base: DecisionInput = { publication: "published", vault, market: null, chainNow: 500, freshness: "fresh" };

  it("separates funding from trading", () => {
    const d = decide(base);
    expect(d.state).toBe("target_met");
    expect(d.actions.commit.allowed).toBe(true);
    expect(d.actions.swap.allowed).toBe(false);
    expect(d.actions.refund.allowed).toBe(false);
  });

  it("follows the program's launch and refund predicates", () => {
    expect(decide({ ...base, chainNow: 1000 }).actions.launch.allowed).toBe(true);
    expect(decide({ ...base, chainNow: 1000 }).actions.refund.allowed).toBe(false);
    // Launch needs 300 seconds of headroom; at the boundary refunds open instead.
    expect(decide({ ...base, chainNow: 1700 }).state).toBe("refund_available");
    const short = decide({ ...base, vault: { ...vault, noRaw: "0" }, chainNow: 1000 });
    expect(short.state).toBe("refund_available");
    expect(short.actions.launch.allowed).toBe(false);
  });

  it("opens resolution only after the end and claims only after resolution", () => {
    const launched = { ...base, vault: { ...vault, launched: true }, market: { endTs: 2000, resolved: false, winningSide: 0 } };
    const live = decide({ ...launched, chainNow: 1500 });
    expect(live.actions.swap.allowed).toBe(true);
    expect(live.actions.resolve.allowed).toBe(false);
    expect(live.actions.claimWinnings.allowed).toBe(false);
    expect(decide({ ...launched, chainNow: 2000 }).actions.resolve.allowed).toBe(true);
    const resolved = decide({ ...launched, chainNow: 2100, market: { endTs: 2000, resolved: true, winningSide: 2 } });
    expect(resolved.winner).toBe("no");
    expect(resolved.actions.claimWinnings.allowed).toBe(true);
    expect(resolved.actions.withdrawLp.allowed).toBe(false);
  });

  it("never authorizes a write from stale data, but keeps recovery open while paused", () => {
    const stale = decide({ ...base, freshness: "stale" });
    expect(Object.values(stale.actions).some((a) => a.allowed)).toBe(false);
    const paused = decide({ ...base, chainNow: 1800, writesPaused: true });
    expect(paused.actions.refund.allowed).toBe(true);
    expect(decide({ ...base, writesPaused: true }).actions.commit.allowed).toBe(false);
  });
});
