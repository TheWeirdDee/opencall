import { afterEach, expect, it, vi } from "vitest";
import type { Wallet } from "../../apps/web/node_modules/@wallet-standard/base";
import { discoverWallets, type Available } from "../../apps/web/src/lib/wallets";

import { getWallets } from "../../apps/web/node_modules/@wallet-standard/app";

const cleanup: (() => void)[] = [];
afterEach(() => { cleanup.splice(0).forEach((stop) => stop()); });

function wallet(chains: string[], accountChains: string[]) {
  const connect = vi.fn(async () => ({ accounts: [{ address: "wallet-address", chains: accountChains }] }));
  cleanup.push(getWallets().register({
    name: "Test wallet", chains, icon: "data:image/png;base64,",
    features: {
      "standard:connect": { connect },
      "solana:signMessage": { signMessage: vi.fn() },
      "solana:signTransaction": { signTransaction: vi.fn() },
    },
  } as unknown as Wallet));
  return connect;
}

it("does not offer a mainnet-only wallet on devnet", () => {
  wallet(["solana:mainnet"], ["solana:mainnet"]);
  let options: Available[] = [];
  const stop = discoverWallets("devnet", (next) => { options = next; });
  expect(options).toHaveLength(0);
  stop();
});

it("restores wallets silently without requesting a connection prompt", async () => {
  const connect = wallet(["solana:devnet"], ["solana:devnet"]);
  let options: Available[] = [];
  const stop = discoverWallets("devnet", (next) => { options = next; });
  await options[0].connect(true);
  expect(connect).toHaveBeenCalledWith({ silent: true });
  stop();
});

it("rejects an account that does not support the selected network", async () => {
  wallet(["solana:devnet", "solana:mainnet"], ["solana:mainnet"]);
  let options: Available[] = [];
  const stop = discoverWallets("devnet", (next) => { options = next; });
  await expect(options[0].connect()).rejects.toThrow("account for devnet");
  stop();
});
