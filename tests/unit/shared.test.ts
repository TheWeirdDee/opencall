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

describe("lifecycle properties", () => {
  const raw = fc.bigInt({ min: 0n, max: 10n ** 12n }).map(String);
  const input = fc.record({
    yesRaw: raw,
    noRaw: raw,
    minTotalRaw: fc.bigInt({ min: 1n, max: 10n ** 12n }).map(String),
    commitEndTs: fc.integer({ min: 1_000_000, max: 2_000_000 }),
    window: fc.integer({ min: 300, max: 100_000 }),
    launched: fc.boolean(),
    resolved: fc.boolean(),
    now: fc.integer({ min: 900_000, max: 2_200_000 }),
    freshness: fc.constantFrom("fresh", "degraded", "stale", "unavailable"),
    writesPaused: fc.boolean(),
  });
  type Facts = typeof input extends fc.Arbitrary<infer T> ? T : never;
  const toDecision = (v: Facts) => {
    const marketEndTs = v.commitEndTs + v.window;
    return decide({
      publication: "published",
      vault: { yesRaw: v.yesRaw, noRaw: v.noRaw, minTotalRaw: v.minTotalRaw, commitEndTs: v.commitEndTs, marketEndTs, launched: v.launched },
      market: v.launched ? { endTs: marketEndTs, resolved: v.resolved, winningSide: v.resolved ? 1 : 0 } : null,
      chainNow: v.now,
      freshness: v.freshness,
      writesPaused: v.writesPaused,
    });
  };

  it("never offers a write from stale or unavailable data", () => {
    fc.assert(
      fc.property(input, (v) => {
        if (v.freshness !== "stale" && v.freshness !== "unavailable") return;
        expect(Object.values(toDecision(v).actions).some((a) => a.allowed)).toBe(false);
      }),
    );
  });

  it("never offers commit after close, or launch and refund together", () => {
    fc.assert(
      fc.property(input, (v) => {
        const { actions } = toDecision(v);
        if (v.now >= v.commitEndTs) expect(actions.commit.allowed).toBe(false);
        expect(actions.launch.allowed && actions.refund.allowed).toBe(false);
      }),
    );
  });

  it("offers a refund only when the program would pay one", () => {
    fc.assert(
      fc.property(input, (v) => {
        if (!toDecision(v).actions.refund.allowed) return;
        const met = BigInt(v.yesRaw) + BigInt(v.noRaw) >= BigInt(v.minTotalRaw);
        const windowClosed = v.now + 300 >= v.commitEndTs + v.window;
        expect(v.launched).toBe(false);
        expect(v.now >= v.commitEndTs && (!met || windowClosed)).toBe(true);
      }),
    );
  });

  it("offers winnings only on a resolved market, and trading only before its end", () => {
    fc.assert(
      fc.property(input, (v) => {
        const { actions } = toDecision(v);
        if (actions.claimWinnings.allowed) expect(v.launched && v.resolved).toBe(true);
        if (actions.swap.allowed) expect(v.launched && !v.resolved && v.now < v.commitEndTs + v.window).toBe(true);
      }),
    );
  });
});
