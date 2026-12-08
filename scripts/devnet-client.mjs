// A minimal OpenCall API client for scripts: wallet sign-in, CSRF-protected calls and financial
// operations that are prepared by the API, checked here, signed locally and relayed by the API.
// Private keys never leave this process.
import crypto from "node:crypto";
import { Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import nacl from "tweetnacl";

const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const COMPUTE = "ComputeBudget111111111111111111111111111111";
const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createClient({ api: API, origin: ORIGIN, note = () => {} }) {
  return class Client {
    constructor(name, kp) {
      this.name = name;
      this.kp = kp;
      this.wallet = kp.publicKey.toBase58();
      this.cookie = "";
      this.csrf = "";
    }
    async call(method, path, body, headers = {}) {
      const safeRetry = method === "GET" || path.startsWith("/operations/");
      let res;
      for (let attempt = 0; ; attempt++) {
        try {
          res = await fetch(API + path, {
        method,
        headers: {
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
          ...(method !== "GET" ? { origin: ORIGIN, "x-csrf-token": this.csrf } : {}),
          ...(this.cookie ? { cookie: this.cookie } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
          });
          break;
        } catch (error) {
          if (!safeRetry || attempt >= 4) throw error;
          await sleep(1500);
        }
      }
      const set = res.headers.getSetCookie?.() ?? [];
      for (const c of set) if (c.startsWith("oc_") || c.includes("devnet")) this.cookie = c.split(";")[0];
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        json = { raw: text };
      }
      if (!res.ok) {
        const err = new Error(`${this.name} ${method} ${path} -> ${res.status} ${json?.error?.code ?? ""}: ${json?.error?.message ?? text.slice(0, 300)}`);
        err.status = res.status;
        err.body = json;
        throw err;
      }
      return json.data;
    }
    signText(message) {
      return bs58.encode(nacl.sign.detached(new TextEncoder().encode(message), this.kp.secretKey));
    }
    async login() {
      const ch = await this.call("POST", "/auth/challenge", { wallet: this.wallet, origin: ORIGIN });
      const v = await this.call("POST", "/auth/verify", { challengeId: ch.challengeId, wallet: this.wallet, signature: this.signText(ch.message) });
      this.csrf = v.csrfToken;
      note("login", { who: this.name, wallet: this.wallet });
    }
    async op(input, label) {
      const prepared = await this.call("POST", "/operations/prepare", input, { "idempotency-key": crypto.randomUUID() });
      const tx = Transaction.from(Buffer.from(prepared.transaction, "base64"));
      if (tx.feePayer?.toBase58() !== this.wallet) throw new Error("fee payer mismatch");
      const allowed = new Set([prepared.programId, COMPUTE, ATA_PROGRAM, MEMO]);
      if (!tx.instructions.every((ix) => allowed.has(ix.programId.toBase58()))) throw new Error("unexpected instruction");
      tx.partialSign(this.kp);
      let operation = await this.call("POST", `/operations/${prepared.operationId}/broadcast`, { signedTransaction: tx.serialize().toString("base64") });
      const deadline = Date.now() + 90_000;
      while (["signed", "broadcast", "broadcast_unknown"].includes(operation.status) && Date.now() < deadline) {
        await sleep(2000);
        operation = await this.call("GET", `/operations/${operation.id}`);
      }
      note("operation", { who: this.name, label: label ?? input.action, status: operation.status, signature: operation.signature, error: operation.error ?? undefined });
      if (!["confirmed", "finalized"].includes(operation.status)) throw new Error(`${label ?? input.action} ended ${operation.status}: ${operation.error ?? ""}`);
      return operation;
    }
  }
}
