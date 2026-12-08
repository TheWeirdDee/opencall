// Wallet Standard discovery plus an opt-in, browser-local devnet test wallet.
// Neither path ever sends a private key to a server.
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import { Keypair, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import nacl from "tweetnacl";
import type { Network } from "@opencall/shared";

export interface SigningWallet {
  id: string;
  name: string;
  icon: string | null;
  kind: "standard" | "burner";
  address: string;
  signMessage(message: Uint8Array): Promise<Uint8Array>;
  /** Present when the wallet returns signed bytes for the server to verify and relay. */
  signTransaction?(transaction: Uint8Array): Promise<Uint8Array>;
  /** Present when the wallet only signs and submits itself. */
  signAndSend?(transaction: Uint8Array): Promise<string>;
  disconnect(): Promise<void>;
  /**
   * Called when the user switches account inside the wallet: with the newly selected account, or
   * null when the wallet no longer shares one. Returns an unsubscribe function.
   */
  onAccountChange?(listener: (next: SigningWallet | null) => void): () => void;
}

export interface Available {
  id: string;
  name: string;
  icon: string | null;
  connect(silent?: boolean): Promise<SigningWallet>;
}

const chainOf = (network: Network) => (network === "devnet" ? "solana:devnet" : "solana:mainnet");

type Feature<T> = T | undefined;
interface ConnectFeature {
  connect(input?: { silent?: boolean }): Promise<{ accounts: readonly WalletAccount[] }>;
}
interface SignMessageFeature {
  signMessage(...inputs: { account: WalletAccount; message: Uint8Array }[]): Promise<{ signature: Uint8Array }[]>;
}
interface SignTransactionFeature {
  signTransaction(...inputs: { account: WalletAccount; transaction: Uint8Array; chain?: string }[]): Promise<{ signedTransaction: Uint8Array }[]>;
}
interface SignAndSendFeature {
  signAndSendTransaction(
    ...inputs: { account: WalletAccount; transaction: Uint8Array; chain: string }[]
  ): Promise<{ signature: Uint8Array }[]>;
}
interface DisconnectFeature {
  disconnect(): Promise<void>;
}
interface EventsFeature {
  on(event: "change", listener: (properties: { accounts?: readonly WalletAccount[] }) => void): () => void;
}

const accountFor = (accounts: readonly WalletAccount[], network: Network) =>
  accounts.find((a) => a.chains.length === 0 || a.chains.includes(chainOf(network)));

const feature = <T>(wallet: Wallet, name: string): Feature<T> => (wallet.features as Record<string, unknown>)[name] as T | undefined;

function usable(wallet: Wallet, network: Network): boolean {
  const supportsChain = wallet.chains.includes(chainOf(network));
  return (
    supportsChain &&
    !!feature(wallet, "standard:connect") &&
    !!feature(wallet, "solana:signMessage") &&
    (!!feature(wallet, "solana:signTransaction") || !!feature(wallet, "solana:signAndSendTransaction"))
  );
}

function adapt(wallet: Wallet, account: WalletAccount, network: Network): SigningWallet {
  const signMessage = feature<SignMessageFeature>(wallet, "solana:signMessage")!;
  const signTx = feature<SignTransactionFeature>(wallet, "solana:signTransaction");
  const signSend = feature<SignAndSendFeature>(wallet, "solana:signAndSendTransaction");
  return {
    id: `standard:${wallet.name}`,
    name: wallet.name,
    icon: wallet.icon,
    kind: "standard",
    address: account.address,
    async signMessage(message) {
      const [result] = await signMessage.signMessage({ account, message });
      return result.signature;
    },
    // MetaMask's signTransaction ignores the requested chain and simulates on its session's default
    // network, which is mainnet, so every devnet transaction appears to fail. Its signAndSendTransaction
    // honours the chain, so MetaMask sends for itself and the server checks what landed.
    signTransaction: signTx && !/metamask/i.test(wallet.name)
      ? async (transaction) => {
          const [result] = await signTx.signTransaction({ account, transaction, chain: chainOf(network) });
          return result.signedTransaction;
        }
      : undefined,
    signAndSend: signSend
      ? async (transaction) => {
          const [result] = await signSend.signAndSendTransaction({ account, transaction, chain: chainOf(network) });
          return bs58.encode(result.signature);
        }
      : undefined,
    async disconnect() {
      await feature<DisconnectFeature>(wallet, "standard:disconnect")?.disconnect();
    },
    onAccountChange(listener) {
      const events = feature<EventsFeature>(wallet, "standard:events");
      if (!events) return () => {};
      return events.on("change", ({ accounts }) => {
        if (!accounts) return;
        const next = accountFor(accounts, network);
        if (next?.address === account.address) return;
        listener(next ? adapt(wallet, next, network) : null);
      });
    },
  };
}

export function discoverWallets(network: Network, onChange: (wallets: Available[]) => void): () => void {
  const { get, on } = getWallets();
  const emit = () =>
    onChange(
      get()
        .filter((w) => usable(w, network))
        .map((wallet) => ({
          id: `standard:${wallet.name}`,
          name: wallet.name,
          icon: wallet.icon,
          async connect(silent = false) {
            const { accounts } = await feature<ConnectFeature>(wallet, "standard:connect")!.connect({ silent });
            const account = accountFor(accounts, network);
            if (!account) throw new Error(`The wallet did not share an account for ${network}.`);
            return adapt(wallet, account, network);
          },
        })),
    );
  emit();
  const off = [on("register", emit), on("unregister", emit)];
  return () => off.forEach((f) => f());
}

// Devnet test wallet. Stored per origin and network; it holds test tokens only.
const BURNER_KEY = "opencall:devnet:test-wallet";

export const burnerExists = () => typeof localStorage !== "undefined" && !!localStorage.getItem(BURNER_KEY);

function burnerFrom(keypair: Keypair): SigningWallet {
  return {
    id: "burner",
    name: "Devnet test wallet",
    icon: null,
    kind: "burner",
    address: keypair.publicKey.toBase58(),
    async signMessage(message) {
      return nacl.sign.detached(message, keypair.secretKey);
    },
    async signTransaction(bytes) {
      const transaction = Transaction.from(bytes);
      transaction.partialSign(keypair);
      return transaction.serialize({ requireAllSignatures: true });
    },
    async disconnect() {},
  };
}

export function loadBurner(create: boolean): SigningWallet | null {
  const saved = localStorage.getItem(BURNER_KEY);
  if (saved) {
    try {
      return burnerFrom(Keypair.fromSecretKey(bs58.decode(saved)));
    } catch {
      // Unreadable entry: only replace it when asked to create.
    }
  }
  if (!create) return null;
  const keypair = Keypair.generate();
  localStorage.setItem(BURNER_KEY, bs58.encode(keypair.secretKey));
  return burnerFrom(keypair);
}

export const exportBurner = () => localStorage.getItem(BURNER_KEY);
export const resetBurner = () => localStorage.removeItem(BURNER_KEY);

export const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

export type FaucetResult =
  | { ok: true; signature: string; amount: number; sol: number }
  | { ok: false; message: string; retryAfterSecs?: number };

/** Requests test funds from the PREDICT devnet faucet, directly from this browser. */
export async function requestTestFunds(address: string): Promise<FaucetResult> {
  try {
    const response = await fetch(FAUCET_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: address, role: "player" }),
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string; signature?: string; amount?: number; sol?: number };
    if (!response.ok || !body.signature) {
      const retry = Number(response.headers.get("retry-after")) || undefined;
      return { ok: false, message: body.error ?? `The faucet answered ${response.status}.`, retryAfterSecs: retry };
    }
    return { ok: true, signature: body.signature, amount: body.amount ?? 0, sol: body.sol ?? 0 };
  } catch {
    return { ok: false, message: "The faucet could not be reached from this browser." };
  }
}
