"use client";

import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Buffer } from "buffer";
import bs58 from "bs58";
import { COPY, explorerTxUrl, formatUnits, type ConfigDto, type MeDto, type Network, type StarterKitDto } from "@opencall/shared";
import { ApiError, get, send, setCsrf } from "@/lib/api";
import { discoverWallets, loadBurner, type Available, type SigningWallet } from "@/lib/wallets";

if (typeof window !== "undefined" && !(window as unknown as { Buffer?: unknown }).Buffer) {
  (window as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
}

interface WalletState {
  network: Network;
  wallet: SigningWallet | null;
  available: Available[];
  me: MeDto | null;
  meLoading: boolean;
  signingIn: boolean;
  error: string | null;
  connect(option: Available | "burner-create" | "burner"): Promise<void>;
  disconnect(): Promise<void>;
  /** Make sure the connected wallet has a server session, asking for a signature if needed. */
  ensureSession(): Promise<MeDto>;
  chooserOpen: boolean;
  setChooserOpen(open: boolean): void;
  config: ConfigDto | null;
  /** Whether the deployment configuration is still loading, loaded, or could not be loaded. */
  configStatus: "loading" | "ready" | "failed";
  retryConfig(): void;
  /** The devnet starter kit for the signed-in wallet, when the deployment offers one. */
  kit: KitState;
  claimKit(): Promise<StarterKitDto | null>;
}

export type KitState =
  | { phase: "idle" }
  | { phase: "sending" }
  | { phase: "done"; result: StarterKitDto }
  | { phase: "failed"; message: string };

const WalletContext = createContext<WalletState | null>(null);
const LAST_WALLET = "opencall:last-wallet";
// A wallet that shows no request (a closed popup, a locked extension) must not leave sign-in spinning.
const SIGN_TIMEOUT_MS = 90_000;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function useWallet(): WalletState {
  const value = useContext(WalletContext);
  if (!value) throw new Error("useWallet outside provider");
  return value;
}

function WalletProvider({ network, children }: { network: Network; children: ReactNode }) {
  const queryClient = useQueryClient();
  const [wallet, setWallet] = useState<SigningWallet | null>(null);
  const [available, setAvailable] = useState<Available[]>([]);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chooserOpen, setChooserOpen] = useState(false);
  const restored = useRef(false);

  const meQuery = useQuery({
    queryKey: ["me", network],
    queryFn: async () => {
      try {
        const me = await get<MeDto>(network, "/me");
        setCsrf(me.csrfToken);
        return me;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
  });

  const configQuery = useQuery({
    queryKey: ["config", network],
    queryFn: () => get<ConfigDto>(network, "/config"),
    staleTime: 5 * 60_000,
  });
  const [kit, setKit] = useState<KitState>({ phase: "idle" });
  const kitBusy = useRef(false);

  // Test SOL and test collateral, once per wallet. The server refuses repeats.
  const claimKit = useCallback(async (): Promise<StarterKitDto | null> => {
    if (network !== "devnet" || kitBusy.current) return null;
    kitBusy.current = true;
    setKit({ phase: "sending" });
    try {
      const result = await send<StarterKitDto>(network, "POST", "/faucet/starter-kit");
      setKit({ phase: "done", result });
      await queryClient.invalidateQueries({ queryKey: ["balances"] });
      return result;
    } catch (e) {
      setKit({ phase: "failed", message: (e as Error).message });
      throw e;
    } finally {
      kitBusy.current = false;
    }
  }, [network, queryClient]);

  useEffect(() => discoverWallets(network, setAvailable), [network]);

  /** Drop the server session and every query that belonged to the previous account. */
  const clearAccount = useCallback(async () => {
    await send(network, "POST", "/auth/logout").catch(() => {});
    setCsrf("");
    queryClient.setQueryData(["me", network], null);
    await queryClient.cancelQueries({ predicate: (q) => q.queryKey[0] !== "me" && q.queryKey[0] !== "config" });
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" && q.queryKey[0] !== "config" });
    setKit({ phase: "idle" });
  }, [network, queryClient]);

  // Follow account switches made inside the wallet. The session belonged to the old address, so it
  // ends, and the new address has to verify before it can act.
  useEffect(() => {
    if (!wallet?.onAccountChange) return;
    return wallet.onAccountChange((next) => {
      setError(null);
      setWallet(next);
      if (!next) localStorage.removeItem(LAST_WALLET);
      void clearAccount();
    });
  }, [wallet, clearAccount]);

  // A starter-kit result describes one wallet; never show it for another.
  const address = wallet?.address;
  useEffect(() => {
    setKit({ phase: "idle" });
  }, [address]);

  // Restore the last wallet without prompting: the test wallet directly, others only silently.
  useEffect(() => {
    if (restored.current) return;
    const last = localStorage.getItem(LAST_WALLET);
    if (!last) {
      restored.current = true;
      return;
    }
    if (last === "burner") {
      restored.current = true;
      if (network === "devnet") setWallet(loadBurner(false));
      return;
    }
    const option = available.find((a) => a.id === last);
    if (option) {
      restored.current = true;
      option.connect(true).then(setWallet).catch(() => {});
    }
  }, [available, network]);

  const signIn = useCallback(
    async (signer: SigningWallet): Promise<MeDto> => {
      setSigningIn(true);
      setError(null);
      try {
        const challenge = await send<{ challengeId: string; message: string }>(network, "POST", "/auth/challenge", {
          wallet: signer.address,
          origin: window.location.origin,
        });
        const message = new TextEncoder().encode(challenge.message);
        const ask = (w: SigningWallet) =>
          withTimeout(w.signMessage(message), SIGN_TIMEOUT_MS, "Your wallet did not answer. Open the wallet, approve or reject the pending request, then try again.");
        let signature: Uint8Array;
        try {
          signature = await ask(signer);
        } catch (e) {
          // A wallet restored silently on page load may need to be connected again before it signs.
          const option = signer.kind === "standard" ? available.find((a) => a.id === signer.id) : undefined;
          if (declined(e) || !option) throw e;
          const fresh = await option.connect(false);
          setWallet(fresh);
          if (fresh.address !== signer.address) throw new Error("Your wallet switched to another account. Check the address and verify again.");
          signature = await ask(fresh);
        }
        const verified = await send<{ csrfToken: string }>(network, "POST", "/auth/verify", {
          challengeId: challenge.challengeId,
          wallet: signer.address,
          signature: bs58.encode(signature),
        });
        setCsrf(verified.csrfToken);
        const me = await get<MeDto>(network, "/me");
        // Cancel old responses before clearing data from the previous account.
        await queryClient.cancelQueries({ predicate: (q) => q.queryKey[0] !== "me" && q.queryKey[0] !== "config" });
        queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" && q.queryKey[0] !== "config" });
        queryClient.setQueryData(["me", network], me);
        setKit({ phase: "idle" });
        const config = queryClient.getQueryData<ConfigDto>(["config", network]) ?? (await get<ConfigDto>(network, "/config").catch(() => null));
        if (network === "devnet" && config?.starterKit) void claimKit().catch(() => {});
        return me;
      } catch (e) {
        const message = declined(e) ? "You cancelled the sign-in request." : (e as Error).message;
        setError(message);
        throw new Error(message);
      } finally {
        setSigningIn(false);
      }
    },
    [network, queryClient, claimKit, available],
  );

  const connect = useCallback(
    async (option: Available | "burner-create" | "burner") => {
      setError(null);
      let next: SigningWallet | null;
      if (option === "burner" || option === "burner-create") {
        if (network !== "devnet") throw new Error("Test wallets exist on devnet only.");
        next = loadBurner(option === "burner-create");
      } else {
        next = await option.connect().catch((e) => {
          setError(declined(e) ? "You cancelled the connection." : "The wallet could not connect.");
          return null;
        });
      }
      if (!next) return;
      setWallet(next);
      localStorage.setItem(LAST_WALLET, next.kind === "burner" ? "burner" : next.id);
      setChooserOpen(false);
      const me = queryClient.getQueryData<MeDto | null>(["me", network]);
      if (!me || me.wallet !== next.address) await signIn(next).catch(() => {});
    },
    [network, queryClient, signIn],
  );

  const disconnect = useCallback(async () => {
    await wallet?.disconnect().catch(() => {});
    setWallet(null);
    setError(null);
    localStorage.removeItem(LAST_WALLET);
    await clearAccount();
  }, [wallet, clearAccount]);

  const ensureSession = useCallback(async () => {
    if (!wallet) {
      setChooserOpen(true);
      throw new Error(COPY.connect);
    }
    const me = meQuery.data;
    if (me && me.wallet === wallet.address) return me;
    return signIn(wallet);
  }, [meQuery.data, signIn, wallet]);

  const value = useMemo<WalletState>(
    () => ({
      network,
      wallet,
      available,
      me: meQuery.data ?? null,
      meLoading: meQuery.isLoading,
      signingIn,
      error,
      connect,
      disconnect,
      ensureSession,
      chooserOpen,
      setChooserOpen,
      config: configQuery.data ?? null,
      configStatus: configQuery.data ? "ready" : configQuery.isError ? "failed" : "loading",
      retryConfig: () => void configQuery.refetch(),
      kit,
      claimKit,
    }),
    [network, wallet, available, meQuery.data, meQuery.isLoading, signingIn, error, connect, disconnect, ensureSession, chooserOpen, configQuery.data, configQuery.isError, configQuery.refetch, kit, claimKit],
  );
  return (
    <WalletContext.Provider value={value}>
      {children}
      <KitNotice network={network} kit={kit} symbol={configQuery.data?.collateralSymbol ?? "test tokens"} onClose={() => setKit({ phase: "idle" })} />
      {error && !chooserOpen && (
        <div role="alert" className="fixed inset-x-4 bottom-4 z-50 mx-auto grid max-w-sm gap-2 rounded-xl border border-danger/40 bg-panel p-4 text-sm shadow-2xl sm:right-6 sm:left-auto sm:mx-0">
          <p className="text-ink">{error}</p>
          <button type="button" className="justify-self-end rounded-md px-2 py-1 text-muted hover:text-ink" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}
    </WalletContext.Provider>
  );
}

/** The collateral symbol for this deployment, for example mUSDC or tUSDC on devnet. */
export function useUnit(): string {
  const { config, configStatus } = useWallet();
  if (config) return config.collateralSymbol;
  // While loading, say nothing alarming; only a failed request is reported as unavailable.
  return configStatus === "failed" ? "collateral (configuration unavailable)" : "…";
}

function KitNotice({ network, kit, symbol, onClose }: { network: Network; kit: KitState; symbol: string; onClose(): void }) {
  useEffect(() => {
    if (kit.phase !== "done") return;
    const timer = setTimeout(onClose, 12_000);
    return () => clearTimeout(timer);
  }, [kit, onClose]);
  if (kit.phase !== "sending" && !(kit.phase === "done" && kit.result.status === "sent")) return null;
  return (
    <div role="status" aria-live="polite" className="fixed inset-x-4 bottom-4 z-50 mx-auto grid max-w-sm gap-1 rounded-xl border border-lime/40 bg-panel p-4 text-sm shadow-2xl sm:right-6 sm:left-auto sm:mx-0">
      {kit.phase === "sending" ? (
        <p className="text-ink">Sending your starter kit: test SOL for fees and test {symbol}.</p>
      ) : (
        <>
          <p className="font-medium text-ink">Starter kit sent</p>
          <p className="text-muted">
            {kit.result.lamports !== "0" && `${formatUnits(kit.result.lamports, 9)} SOL`}
            {kit.result.lamports !== "0" && kit.result.collateralRaw !== "0" && " and "}
            {kit.result.collateralRaw !== "0" && `${formatUnits(kit.result.collateralRaw)} ${symbol}`} arrived in your wallet. Test tokens have no value.
          </p>
          <div className="flex items-center justify-between gap-3">
            {kit.result.signature && (
              <a className="text-lime underline underline-offset-4" href={explorerTxUrl(network, kit.result.signature)} target="_blank" rel="noopener noreferrer">
                View transaction
              </a>
            )}
            <button type="button" className="rounded-md px-2 py-1 text-muted hover:text-ink" onClick={onClose}>
              Dismiss
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function declined(error: unknown): boolean {
  const message = String((error as { message?: string })?.message ?? error).toLowerCase();
  const code = (error as { code?: number })?.code;
  return code === 4001 || /reject|declin|cancel|denied|closed/.test(message);
}

export function Providers({ network, children }: { network: Network; children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status < 500 && error.status !== 0),
            refetchOnWindowFocus: true,
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <WalletProvider network={network}>{children}</WalletProvider>
    </QueryClientProvider>
  );
}
