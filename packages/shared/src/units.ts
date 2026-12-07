// Exact integer handling for token amounts. No floating point for balances or inputs.
export const U64_MAX = (1n << 64n) - 1n;
export const U128_MAX = (1n << 128n) - 1n;

export const AMOUNT_ERROR = "Enter a positive amount with at most six decimal places.";

/** Human decimal string to raw base units. Throws on anything not exactly representable. */
export function parseUnits(input: string, decimals = 6): bigint {
  const text = input.trim();
  const match = /^(\d+)(?:\.(\d*))?$|^\.(\d+)$/.exec(text);
  if (!match) throw new Error(AMOUNT_ERROR);
  const whole = match[1] ?? "0";
  const fraction = match[2] ?? match[3] ?? "";
  if (fraction.length > decimals) throw new Error(AMOUNT_ERROR);
  const raw = BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0");
  if (raw <= 0n || raw > U64_MAX) throw new Error(AMOUNT_ERROR);
  return raw;
}

/** Raw base units to a human string, trimming trailing zeros. */
export function formatUnits(raw: bigint | string, decimals = 6): string {
  let value = typeof raw === "bigint" ? raw : BigInt(raw);
  const sign = value < 0n ? "-" : "";
  if (value < 0n) value = -value;
  const base = 10n ** BigInt(decimals);
  const whole = (value / base).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = (value % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${sign}${whole}${fraction ? `.${fraction}` : ""}`;
}

/** A raw u64 string as accepted at API boundaries. */
export function parseRawAmount(input: string): bigint {
  if (!/^\d{1,20}$/.test(input)) throw new Error(AMOUNT_ERROR);
  const raw = BigInt(input);
  if (raw <= 0n || raw > U64_MAX) throw new Error(AMOUNT_ERROR);
  return raw;
}

/**
 * LP shares are stored as I80F48 bits (48 fractional bits). Upstream docs label them
 * Q64.64, but the program type and SDK conversion both use 2^48.
 */
export const SHARE_FRACTION_BITS = 48n;

/** Shares in whole collateral units: at launch, 1 collateral unit committed = 1 share. */
export function sharesToDecimalString(sharesBits: bigint | string, decimals = 6): string {
  return formatUnits(BigInt(sharesBits) >> SHARE_FRACTION_BITS, decimals);
}

/** A fraction of a position in raw share bits, for partial withdrawals. */
export function shareFraction(sharesBits: bigint | string, percentBps: number): bigint {
  if (!Number.isInteger(percentBps) || percentBps <= 0 || percentBps > 10_000) {
    throw new Error("Choose a withdrawal between 0.01% and 100%.");
  }
  return (BigInt(sharesBits) * BigInt(percentBps)) / 10_000n;
}

/** Slippage floor: minimum accepted output for a quoted amount. */
export function applySlippage(quotedRaw: bigint, slippageBps: number): bigint {
  if (!Number.isInteger(slippageBps) || slippageBps < 10 || slippageBps > 500) {
    throw new Error("Slippage must be between 0.10% and 5.00%.");
  }
  return (quotedRaw * BigInt(10_000 - slippageBps)) / 10_000n;
}
