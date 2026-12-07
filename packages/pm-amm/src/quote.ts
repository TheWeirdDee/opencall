// Quote math ported from the PREDICT reference helper
// https://github.com/sparkfun-labs/pm-amm/blob/main/examples/helpers/pm-amm-helpers.ts
// (MIT, Copyright (c) 2026 MattDgn). Reserves are rescaled to the chain clock the way the
// program accrues them before a swap. Results are estimates: the signed minimum output is
// what protects the user.
import { capitalPhi, i80f48ToNumber, phi } from "@pm-amm/sdk/math";
import { SWAP_FEE_BPS, type SwapDirectionName } from "@opencall/shared";
import type { LpState, MarketState } from "./protocol";

const Z_CLAMP = 5.9;
export const PRICE_IMPACT_METHOD =
  "Average execution price compared with the current indicative price, fees excluded.";

export interface Pool {
  x: number;
  y: number;
  lEff: number;
  priceYes: number;
}

export function poolAt(market: MarketState, now: number): Pool {
  const lZero = i80f48ToNumber(BigInt(market.lZeroBits));
  const lEff = lZero * Math.sqrt(Math.max(market.endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(market.endTs - market.lastAccrualTs, 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(BigInt(market.reserveYesBits)) * scale;
  const y = i80f48ToNumber(BigInt(market.reserveNoBits)) * scale;
  const resolved = market.winningSide === 1 ? 1 : market.winningSide === 2 ? 0 : null;
  const priceYes = resolved ?? (lEff > 0 ? capitalPhi((y - x) / lEff) : 0.5);
  return { x, y, lEff, priceYes };
}

const base = (u: number) => u * capitalPhi(u) + phi(u);

function solveU(f: (u: number) => number, target: number, increasing: boolean): number {
  let lo = -40;
  let hi = 40;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const v = f(mid);
    if (increasing ? v < target : v > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
const xFromY = (y: number, L: number) => y - L * solveU(base, y / L, true);
const yFromX = (x: number, L: number) => x + solveU((v) => base(v) - v, x / L, false) * L;

function curveOut(pool: Pool, direction: SwapDirectionName, dIn: number): number {
  const { x, y, lEff: L } = pool;
  const clampZ = (z: number) => Math.max(-Z_CLAMP, Math.min(Z_CLAMP, z));
  switch (direction) {
    case "usdcToYes":
      return dIn + (x - xFromY(y + dIn, L));
    case "usdcToNo":
      return dIn + (y - yFromX(x + dIn, L));
    case "yesToUsdc":
      return y - L * base(clampZ((y - x - dIn) / L));
    case "noToUsdc": {
      const z = clampZ((y - x + dIn) / L);
      return x - L * (base(z) - z);
    }
    case "yesToNo":
      return y - yFromX(x + dIn, L);
    case "noToYes":
      return x - xFromY(y + dIn, L);
  }
}

export interface Quote {
  outRaw: bigint;
  feeRaw: bigint;
  priceYes: number;
  priceImpactBps: number | null;
}

export function quoteSwap(market: MarketState, direction: SwapDirectionName, amountInRaw: bigint, now: number): Quote {
  if (market.resolved || now >= market.endTs) throw new Error("Trading has ended for this market.");
  if (amountInRaw <= 0n || amountInRaw > 10n ** 15n) throw new Error("Amount is outside the supported range.");
  const pool = poolAt(market, now);
  if (!(pool.lEff > 0)) throw new Error("This market has no liquidity.");
  const usdcIn = direction === "usdcToYes" || direction === "usdcToNo";
  const usdcOut = direction === "yesToUsdc" || direction === "noToUsdc";
  const feeIn = usdcIn ? (amountInRaw * BigInt(SWAP_FEE_BPS)) / 10_000n : 0n;
  const netIn = Number(amountInRaw - feeIn);
  const grossNumber = Math.max(Math.floor(curveOut(pool, direction, netIn)), 0);
  if (!Number.isFinite(grossNumber)) throw new Error("A quote could not be computed for this amount.");
  const gross = BigInt(grossNumber);
  const feeOut = usdcOut ? (gross * BigInt(SWAP_FEE_BPS)) / 10_000n : 0n;
  const outRaw = gross - feeOut;
  return {
    outRaw,
    feeRaw: feeIn + feeOut,
    priceYes: pool.priceYes,
    priceImpactBps: priceImpact(direction, netIn, Number(gross), pool.priceYes),
  };
}

function priceImpact(direction: SwapDirectionName, netIn: number, grossOut: number, p: number): number | null {
  if (grossOut <= 0 || netIn <= 0 || p <= 0.0001 || p >= 0.9999) return null;
  let ratio: number;
  if (direction === "usdcToYes") ratio = netIn / grossOut / p - 1;
  else if (direction === "usdcToNo") ratio = netIn / grossOut / (1 - p) - 1;
  else if (direction === "yesToUsdc") ratio = 1 - grossOut / netIn / p;
  else if (direction === "noToUsdc") ratio = 1 - grossOut / netIn / (1 - p);
  else if (direction === "yesToNo") ratio = 1 - grossOut / netIn / (p / (1 - p));
  else ratio = 1 - grossOut / netIn / ((1 - p) / p);
  return Math.max(0, Math.round(ratio * 10_000));
}

/**
 * Indicative residual tokens an LP could claim now: accrued per share since the checkpoint,
 * the unaccrued release up to `now`, and the entry surplus.
 */
export function pendingResiduals(market: MarketState, lp: LpState, now: number): { yesRaw: bigint; noRaw: bigint } {
  const shares = i80f48ToNumber(BigInt(lp.sharesBits));
  const totalShares = i80f48ToNumber(BigInt(market.totalSharesBits));
  let cumYes = i80f48ToNumber(BigInt(market.cumYesPerShareBits));
  let cumNo = i80f48ToNumber(BigInt(market.cumNoPerShareBits));
  const until = Math.min(now, market.endTs);
  if (!market.resolved && totalShares > 0 && until > market.lastAccrualTs) {
    const before = Math.sqrt(Math.max(market.endTs - market.lastAccrualTs, 0));
    const after = Math.sqrt(Math.max(market.endTs - until, 0));
    const released = before > 0 ? 1 - after / before : 0;
    cumYes += (i80f48ToNumber(BigInt(market.reserveYesBits)) * released) / totalShares;
    cumNo += (i80f48ToNumber(BigInt(market.reserveNoBits)) * released) / totalShares;
  }
  const part = (cum: number, checkpoint: string, excess: string) =>
    BigInt(Math.max(0, Math.floor((cum - i80f48ToNumber(BigInt(checkpoint))) * shares))) + BigInt(excess);
  return {
    yesRaw: part(cumYes, lp.yesCheckpointBits, lp.excessYesRaw),
    noRaw: part(cumNo, lp.noCheckpointBits, lp.excessNoRaw),
  };
}
