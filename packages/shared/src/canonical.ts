import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import bs58 from "bs58";
import nacl from "tweetnacl";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** RFC 8785 (JCS): sorted keys, ECMAScript number and string serialization, no whitespace. */
export function canonicalize(value: Json): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("canonicalize: non-finite number");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  const keys = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`).join(",")}}`;
}

export function sha256Hex(data: string | Uint8Array): string {
  return bytesToHex(sha256(typeof data === "string" ? utf8ToBytes(data) : data));
}

/** Verify a detached Ed25519 signature (base58) over a UTF-8 message by a base58 public key. */
export function verifySignature(message: string, signature: string, publicKey: string): boolean {
  try {
    const sig = bs58.decode(signature);
    const key = bs58.decode(publicKey);
    if (sig.length !== 64 || key.length !== 32) return false;
    return nacl.sign.detached.verify(utf8ToBytes(message), sig, key);
  } catch {
    return false;
  }
}

export function isBase58Key(value: string): boolean {
  try {
    return bs58.decode(value).length === 32;
  } catch {
    return false;
  }
}
