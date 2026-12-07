export const NETWORK_NAMES = ["devnet", "mainnet"] as const;
export type Network = (typeof NETWORK_NAMES)[number];

export interface NetworkConfig {
  network: Network;
  label: string;
  cluster: "devnet" | "mainnet-beta";
  genesisHash: string;
  programId: string;
  collateralMint: string;
  collateralSymbol: string;
  decimals: number;
}

export const PROTOCOL_DAO = "4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph";
export const MEMO_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const SWAP_FEE_BPS = 200;

export const NETWORKS: Record<Network, NetworkConfig> = {
  devnet: {
    network: "devnet",
    label: "Devnet",
    cluster: "devnet",
    genesisHash: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
    programId: "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y",
    collateralMint: "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ",
    collateralSymbol: "mUSDC",
    decimals: 6,
  },
  mainnet: {
    network: "mainnet",
    label: "Mainnet",
    cluster: "mainnet-beta",
    genesisHash: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
    programId: "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y",
    collateralMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    collateralSymbol: "USDC",
    decimals: 6,
  },
};

export function isNetwork(value: unknown): value is Network {
  return value === "devnet" || value === "mainnet";
}

export function explorerTxUrl(network: Network, signature: string): string {
  return `https://explorer.solana.com/tx/${signature}${network === "devnet" ? "?cluster=devnet" : ""}`;
}

export function explorerAddressUrl(network: Network, address: string): string {
  return `https://explorer.solana.com/address/${address}${network === "devnet" ? "?cluster=devnet" : ""}`;
}
