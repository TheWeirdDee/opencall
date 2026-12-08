import { formatUnits, type Network } from "@opencall/shared";

export const amount = (raw: string | bigint | null | undefined, unit?: string) =>
  raw === null || raw === undefined ? "Unavailable" : `${formatUnits(raw)}${unit ? ` ${unit}` : ""}`;

export const short = (address: string | null | undefined, size = 4) =>
  address ? `${address.slice(0, size)}…${address.slice(-size)}` : "Unavailable";

export const percent = (value: number | null | undefined, digits = 1) =>
  value === null || value === undefined || !Number.isFinite(value) ? "Unavailable" : `${(value * 100).toFixed(digits)}%`;

export const bps = (value: number | null | undefined) =>
  value === null || value === undefined ? "Unavailable" : `${(value / 100).toFixed(2)}%`;

export function utc(input: number | string | Date | null | undefined): string {
  if (input === null || input === undefined) return "Unavailable";
  const date = typeof input === "number" ? new Date(input * 1000) : new Date(input);
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function local(input: number | string | Date | null | undefined): string {
  if (input === null || input === undefined) return "";
  const date = typeof input === "number" ? new Date(input * 1000) : new Date(input);
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function duration(seconds: number): string {
  if (seconds <= 0) return "now";
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return m ? `${m}m` : `${Math.max(1, Math.floor(seconds))}s`;
}

export function relative(input: string | Date | null | undefined): string {
  if (!input) return "never";
  const seconds = Math.round((Date.now() - new Date(input).getTime()) / 1000);
  if (seconds < 5) return "just now";
  return `${duration(seconds)} ago`;
}

export const networkLabel = (network: Network) => (network === "devnet" ? "Devnet" : "Mainnet");

/** An ISO instant as the value of a datetime-local input in the viewer's time zone. */
export function toLocalInput(iso: string): string {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/**
 * Converts a datetime-local value, read in the browser's own time zone, to UTC once. The preview and
 * the submitted value both come from here, so they cannot disagree.
 */
export function cutoffFromInput(text: string): { iso: string; error?: undefined } | { iso?: undefined; error: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(text.trim());
  if (!m) return { error: "Choose a date and time." };
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  if (Number.isNaN(date.getTime())) return { error: "Choose a date and time." };
  if (date.getTime() <= Date.now()) return { error: "Choose a future cutoff." };
  return { iso: date.toISOString() };
}
