// Read side of the pinned PREDICT program: connection failover, cluster checks and
// validated account decoding. Nothing here holds or accepts a private key.
import { PmAmmClient } from "@pm-amm/sdk";
import { Connection, PublicKey, SYSVAR_CLOCK_PUBKEY, type AccountInfo } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { NETWORKS, type Network, type NetworkConfig } from "@opencall/shared";

export class AccountInvalidError extends Error {
  constructor(
    public address: string,
    reason: string,
  ) {
    super(`Account ${address} failed validation: ${reason}`);
    this.name = "AccountInvalidError";
  }
}

export interface ProtocolOptions {
  network: Network;
  rpcUrls: string[];
  /** Override only for isolated QA with a disposable mint. */
  collateralMint?: string;
  /** Display symbol for an overridden mint, for example a test token. */
  collateralSymbol?: string;
}

export interface VaultState {
  address: string;
  authority: string;
  vaultId: string;
  mint: string;
  name: string;
  commitEndTs: number;
  marketEndTs: number;
  yesRaw: string;
  noRaw: string;
  minTotalRaw: string;
  commitCount: number;
  launched: boolean;
  openingPriceBps: number;
  market: string | null;
}

export interface MarketState {
  address: string;
  authority: string;
  marketId: string;
  mint: string;
  yesMint: string;
  noMint: string;
  collateralVault: string;
  startTs: number;
  endTs: number;
  lZeroBits: string;
  reserveYesBits: string;
  reserveNoBits: string;
  lastAccrualTs: number;
  cumYesPerShareBits: string;
  cumNoPerShareBits: string;
  totalSharesBits: string;
  resolved: boolean;
  winningSide: number;
  name: string;
}

export interface CommitState {
  address: string;
  owner: string;
  vault: string;
  yesRaw: string;
  noRaw: string;
  claimed: boolean;
}

export interface LpState {
  address: string;
  owner: string;
  market: string;
  sharesBits: string;
  collateralDepositedRaw: string;
  yesCheckpointBits: string;
  noCheckpointBits: string;
  excessYesRaw: string;
  excessNoRaw: string;
}

export interface Clock {
  slot: number;
  unixTimestamp: number;
}

const decodeName = (bytes: number[]) => {
  const end = bytes.indexOf(0);
  return new TextDecoder().decode(new Uint8Array(end >= 0 ? bytes.slice(0, end) : bytes));
};

export function parseClock(data: Buffer): Clock {
  return { slot: Number(data.readBigUInt64LE(0)), unixTimestamp: Number(data.readBigInt64LE(32)) };
}

export class Protocol {
  readonly config: NetworkConfig;
  readonly programId: PublicKey;
  readonly mint: PublicKey;
  private readonly connections: Connection[];
  private readonly clients: PmAmmClient[];
  private active = 0;
  private verified = new Set<number>();

  constructor(options: ProtocolOptions) {
    const base = NETWORKS[options.network];
    this.config = {
      ...base,
      collateralMint: options.collateralMint || base.collateralMint,
      collateralSymbol: options.collateralSymbol || base.collateralSymbol,
    };
    this.programId = new PublicKey(this.config.programId);
    this.mint = new PublicKey(this.config.collateralMint);
    if (!options.rpcUrls.length) throw new Error(`No RPC URL configured for ${options.network}`);
    this.connections = options.rpcUrls.map(
      (url) => new Connection(url, { commitment: "confirmed", disableRetryOnRateLimit: false }),
    );
    this.clients = this.connections.map((c) => PmAmmClient.readOnly(c, this.programId, this.mint));
  }

  get connection(): Connection {
    return this.connections[this.active];
  }
  get client(): PmAmmClient {
    return this.clients[this.active];
  }

  /** Refuse any endpoint whose genesis hash is not the configured cluster. */
  private async assertCluster(index: number): Promise<void> {
    if (this.verified.has(index)) return;
    const genesis = await this.connections[index].getGenesisHash();
    if (genesis !== this.config.genesisHash) {
      throw new Error(`RPC endpoint ${index} is not ${this.config.network} (genesis ${genesis})`);
    }
    this.verified.add(index);
  }

  /** Run a read on the active endpoint, moving to the next one on transport failure. */
  async call<T>(fn: (connection: Connection, client: PmAmmClient) => Promise<T>): Promise<T> {
    let last: unknown;
    for (let attempt = 0; attempt < this.connections.length; attempt++) {
      const index = (this.active + attempt) % this.connections.length;
      try {
        await this.assertCluster(index);
        const result = await fn(this.connections[index], this.clients[index]);
        this.active = index;
        return result;
      } catch (error) {
        if (error instanceof AccountInvalidError) throw error;
        last = error;
      }
    }
    throw last;
  }

  /** Startup check: cluster identity, executable program and collateral decimals. */
  async verifyDeployment(): Promise<{ programOwner: string; programDeploySlot: string | null; decimals: number }> {
    return this.call(async (connection) => {
      const [program, mint] = await connection.getMultipleAccountsInfo([this.programId, this.mint]);
      if (!program?.executable) throw new Error("PREDICT program account is missing or not executable");
      if (!mint || mint.data.length < 82) throw new Error("Collateral mint account is missing");
      const decimals = mint.data[44];
      if (decimals !== this.config.decimals) throw new Error(`Collateral has ${decimals} decimals, expected 6`);
      let programDeploySlot: string | null = null;
      if (program.data.length >= 36) {
        const programData = new PublicKey(program.data.subarray(4, 36));
        const info = await connection.getAccountInfo(programData, { dataSlice: { offset: 4, length: 8 } });
        // Last-deploy slot: a change here means the program was upgraded.
        programDeploySlot = info ? info.data.readBigUInt64LE(0).toString() : null;
      }
      return { programOwner: program.owner.toBase58(), programDeploySlot, decimals };
    });
  }

  private decode(name: string, address: PublicKey, info: AccountInfo<Buffer>): any {
    if (!info.owner.equals(this.programId)) {
      throw new AccountInvalidError(address.toBase58(), "owned by a different program");
    }
    try {
      // Anchor's coder checks the 8-byte discriminator before decoding.
      return this.client.program.coder.accounts.decode(name, info.data);
    } catch {
      throw new AccountInvalidError(address.toBase58(), `not a ${name} account`);
    }
  }

  decodeVault(address: PublicKey, info: AccountInfo<Buffer>): VaultState {
    const v = this.decode("commitmentVault", address, info);
    const market = (v.market as PublicKey).equals(PublicKey.default) ? null : (v.market as PublicKey).toBase58();
    return {
      address: address.toBase58(),
      authority: v.authority.toBase58(),
      vaultId: v.vaultId.toString(),
      mint: v.collateralMint.toBase58(),
      name: decodeName(v.name),
      commitEndTs: v.commitEndTs.toNumber(),
      marketEndTs: v.marketEndTs.toNumber(),
      yesRaw: v.yesTotal.toString(),
      noRaw: v.noTotal.toString(),
      minTotalRaw: v.minTotal.toString(),
      commitCount: v.commitCount,
      launched: v.launched,
      openingPriceBps: v.winningPriceBps,
      market,
    };
  }

  decodeMarket(address: PublicKey, info: AccountInfo<Buffer>): MarketState {
    const m = this.decode("market", address, info);
    return {
      address: address.toBase58(),
      authority: m.authority.toBase58(),
      marketId: m.marketId.toString(),
      mint: m.collateralMint.toBase58(),
      yesMint: m.yesMint.toBase58(),
      noMint: m.noMint.toBase58(),
      collateralVault: m.vault.toBase58(),
      startTs: m.startTs.toNumber(),
      endTs: m.endTs.toNumber(),
      lZeroBits: m.lZero.toString(),
      reserveYesBits: m.reserveYes.toString(),
      reserveNoBits: m.reserveNo.toString(),
      lastAccrualTs: m.lastAccrualTs.toNumber(),
      cumYesPerShareBits: m.cumYesPerShare.toString(),
      cumNoPerShareBits: m.cumNoPerShare.toString(),
      totalSharesBits: m.totalLpShares.toString(),
      resolved: m.resolved,
      winningSide: m.winningSide,
      name: decodeName(m.name),
    };
  }

  decodeCommit(address: PublicKey, info: AccountInfo<Buffer>): CommitState {
    const p = this.decode("commitPosition", address, info);
    return {
      address: address.toBase58(),
      owner: p.owner.toBase58(),
      vault: p.vault.toBase58(),
      yesRaw: p.yesAmount.toString(),
      noRaw: p.noAmount.toString(),
      claimed: p.claimed,
    };
  }

  decodeLp(address: PublicKey, info: AccountInfo<Buffer>): LpState {
    const p = this.decode("lpPosition", address, info);
    return {
      address: address.toBase58(),
      owner: p.owner.toBase58(),
      market: p.market.toBase58(),
      sharesBits: p.shares.toString(),
      collateralDepositedRaw: p.collateralDeposited.toString(),
      yesCheckpointBits: p.yesPerShareCheckpoint.toString(),
      noCheckpointBits: p.noPerShareCheckpoint.toString(),
      excessYesRaw: (p.excessYes ?? 0).toString(),
      excessNoRaw: (p.excessNo ?? 0).toString(),
    };
  }

  async readClock(): Promise<Clock> {
    return this.call(async (connection) => {
      const info = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY);
      if (!info) throw new Error("clock sysvar unavailable");
      return parseClock(info.data);
    });
  }

  /** Vault, its linked market and the Solana clock, read at one context slot. */
  async readCampaign(
    vaultAddress: string,
    knownMarket?: string | null,
  ): Promise<{ slot: number; clock: Clock; vault: VaultState | null; market: MarketState | null }> {
    const vaultKey = new PublicKey(vaultAddress);
    const read = async (marketAddress?: string | null) =>
      this.call(async (connection) => {
        const keys = [vaultKey, SYSVAR_CLOCK_PUBKEY];
        if (marketAddress) keys.push(new PublicKey(marketAddress));
        const { context, value } = await connection.getMultipleAccountsInfoAndContext(keys);
        const [vaultInfo, clockInfo, marketInfo] = value;
        if (!clockInfo) throw new Error("clock sysvar unavailable");
        return {
          slot: context.slot,
          clock: parseClock(clockInfo.data),
          vault: vaultInfo ? this.decodeVault(vaultKey, vaultInfo) : null,
          market: marketAddress && marketInfo ? this.decodeMarket(new PublicKey(marketAddress), marketInfo) : null,
        };
      });
    let result = await read(knownMarket);
    if (result.vault?.market && result.vault.market !== knownMarket) result = await read(result.vault.market);
    return result;
  }

  async readMarket(address: string): Promise<MarketState | null> {
    const key = new PublicKey(address);
    return this.call(async (connection) => {
      const info = await connection.getAccountInfo(key);
      return info ? this.decodeMarket(key, info) : null;
    });
  }

  vaultPda(vaultId: bigint | number): PublicKey {
    return this.client.vaultPda(vaultId);
  }
  marketPda(marketId: bigint | number): PublicKey {
    return this.client.marketPda(marketId);
  }

  ata(owner: string | PublicKey, mint: string | PublicKey = this.mint): PublicKey {
    return getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(owner), true);
  }

  /** One wallet's commitment, LP position and token balances for a campaign. */
  async readPosition(wallet: string, vaultAddress: string, market: MarketState | null) {
    const owner = new PublicKey(wallet);
    const vault = new PublicKey(vaultAddress);
    return this.call(async (connection, client) => {
      const commitKey = client.commitPosition(vault, owner);
      const keys = [owner, commitKey, this.ata(owner)];
      if (market) {
        keys.push(
          client.lpPosition(new PublicKey(market.address), owner),
          this.ata(owner, market.yesMint),
          this.ata(owner, market.noMint),
        );
      }
      const { context, value } = await connection.getMultipleAccountsInfoAndContext(keys);
      const [walletInfo, commitInfo, collateralInfo, lpInfo, yesInfo, noInfo] = value;
      const tokenAmount = (info: AccountInfo<Buffer> | null | undefined) =>
        info && info.data.length >= 72 ? info.data.readBigUInt64LE(64).toString() : "0";
      return {
        slot: context.slot,
        solLamports: String(walletInfo?.lamports ?? 0),
        collateralRaw: tokenAmount(collateralInfo),
        commit: commitInfo ? this.decodeCommit(commitKey, commitInfo) : null,
        lp: lpInfo && market ? this.decodeLp(keys[3], lpInfo) : null,
        yesRaw: tokenAmount(yesInfo),
        noRaw: tokenAmount(noInfo),
      };
    });
  }
}
