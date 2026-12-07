// Instruction assembly for each user action. Raw builders only, so the exact message can be
// stored, shown, compared and tracked by signature.
import { BN } from "@anchor-lang/core";
import { createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, TransactionInstruction } from "@solana/web3.js";
import {
  MEMO_PROGRAM_ID,
  PROTOCOL_DAO,
  formatUnits,
  type OperationAction,
  type SwapDirectionName,
} from "@opencall/shared";
import type { MarketState, Protocol } from "./protocol";

export interface BuiltAction {
  instructions: TransactionInstruction[];
  summary: string[];
  expected: Record<string, string>;
}

export type ActionParams =
  | { action: "CREATE_VAULT"; vaultId: bigint; name: string; commitDurationSecs: number; marketDurationSecs: number; minTotalRaw: bigint; memo: string }
  | { action: "COMMIT"; vault: string; side: "yes" | "no"; amountRaw: bigint }
  | { action: "LAUNCH"; vault: string; marketId: bigint }
  | { action: "CLAIM_COMMITTER"; vault: string; market: string }
  | { action: "REFUND"; vault: string }
  | { action: "SWAP"; market: MarketState; direction: SwapDirectionName; amountRaw: bigint; minOutRaw: bigint }
  | { action: "DEPOSIT_LP"; market: MarketState; amountRaw: bigint }
  | { action: "WITHDRAW_LP"; market: MarketState; sharesBits: bigint }
  | { action: "REDEEM_PAIR"; market: MarketState; amountRaw: bigint }
  | { action: "CLAIM_RESIDUALS"; market: MarketState }
  | { action: "RESOLVE"; market: MarketState; side: "yes" | "no" }
  | { action: "CLAIM_WINNINGS"; market: MarketState };

const COMPUTE_UNITS: Record<OperationAction, number> = {
  CREATE_VAULT: 200_000,
  COMMIT: 200_000,
  LAUNCH: 1_400_000,
  CLAIM_COMMITTER: 200_000,
  REFUND: 200_000,
  SWAP: 1_400_000,
  DEPOSIT_LP: 1_400_000,
  WITHDRAW_LP: 1_400_000,
  REDEEM_PAIR: 200_000,
  CLAIM_RESIDUALS: 1_400_000,
  RESOLVE: 600_000,
  CLAIM_WINNINGS: 600_000,
};

export function memoInstruction(signer: PublicKey, memo: string): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(MEMO_PROGRAM_ID),
    keys: [{ pubkey: signer, isSigner: true, isWritable: false }],
    data: Buffer.from(memo, "utf8"),
  });
}

/** Idempotent ATA creates for accounts that do not exist yet. */
async function missingAtas(
  protocol: Protocol,
  payer: PublicKey,
  wanted: { owner: PublicKey; mint: PublicKey }[],
): Promise<TransactionInstruction[]> {
  const unique = new Map(wanted.map((w) => [protocol.ata(w.owner, w.mint).toBase58(), w]));
  const keys = [...unique.keys()].map((k) => new PublicKey(k));
  const infos = await protocol.call((c) => c.getMultipleAccountsInfo(keys));
  return [...unique.values()].flatMap((w, i) =>
    infos[i]
      ? []
      : [createAssociatedTokenAccountIdempotentInstruction(payer, keys[i], w.owner, w.mint)],
  );
}

export async function buildAction(protocol: Protocol, actor: PublicKey, params: ActionParams): Promise<BuiltAction> {
  const { client } = protocol;
  const unit = protocol.config.collateralSymbol;
  const amount = (raw: bigint) => `${formatUnits(raw)} ${unit}`;
  const tokens = (m: MarketState) => ({ yes: new PublicKey(m.yesMint), no: new PublicKey(m.noMint) });
  const budget = ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNITS[params.action] });
  const done = (
    ixs: TransactionInstruction[],
    summary: string[],
    expected: Record<string, string>,
  ): BuiltAction => ({ instructions: [budget, ...ixs], summary, expected });
  const bn = (v: bigint) => new BN(v.toString());

  switch (params.action) {
    case "CREATE_VAULT": {
      const vault = client.vaultPda(params.vaultId);
      const ix = await client.ix.initializeVault({
        authority: actor,
        vaultId: params.vaultId,
        name: params.name,
        commitDurationSecs: params.commitDurationSecs,
        marketDurationSecs: params.marketDurationSecs,
        minTotal: bn(params.minTotalRaw),
      });
      return done(
        [ix, memoInstruction(actor, params.memo)],
        [
          `Create a PREDICT commitment vault named "${params.name}".`,
          `Minimum total to launch: ${amount(params.minTotalRaw)}.`,
          `You become the vault creator and the only wallet that can resolve the market.`,
          `Record the signed brief hash in a memo.`,
        ],
        { vault: vault.toBase58(), authority: actor.toBase58() },
      );
    }
    case "COMMIT": {
      const vault = new PublicKey(params.vault);
      const ix = await client.ix.vaultCommit({ signer: actor, vault, side: params.side, amount: bn(params.amountRaw) });
      return done(
        [ix],
        [
          `Commit ${amount(params.amountRaw)} to the opening pool on the ${params.side.toUpperCase()} side.`,
          "This is liquidity, not a purchase of outcome tokens.",
        ],
        { vault: params.vault, commitPosition: client.commitPosition(vault, actor).toBase58() },
      );
    }
    case "LAUNCH": {
      const market = client.marketPda(params.marketId);
      const ix = await client.ix.launchVaultMarket({
        payer: actor,
        vault: new PublicKey(params.vault),
        marketId: params.marketId,
      });
      return done(
        [ix],
        ["Launch the market from the funded vault.", "You pay account rent and network fees. You gain no authority."],
        { vault: params.vault, market: market.toBase58() },
      );
    }
    case "CLAIM_COMMITTER": {
      const market = new PublicKey(params.market);
      const ix = await client.ix.claimCommitter({ signer: actor, vault: new PublicKey(params.vault), market });
      return done([ix], ["Turn your commitment into a liquidity position."], {
        vault: params.vault,
        market: params.market,
        lpPosition: client.lpPosition(market, actor).toBase58(),
      });
    }
    case "REFUND": {
      const vault = new PublicKey(params.vault);
      const pre = await missingAtas(protocol, actor, [{ owner: actor, mint: protocol.mint }]);
      const ix = await client.ix.refundCommit({ signer: actor, vault });
      return done([...pre, ix], ["Refund your own commitment from the vault."], {
        vault: params.vault,
        commitPosition: client.commitPosition(vault, actor).toBase58(),
      });
    }
    case "SWAP": {
      const m = params.market;
      const { yes, no } = tokens(m);
      const market = new PublicKey(m.address);
      const creator = new PublicKey(m.authority);
      const wanted = [
        { owner: actor, mint: yes },
        { owner: actor, mint: no },
        { owner: actor, mint: protocol.mint },
        { owner: new PublicKey(PROTOCOL_DAO), mint: protocol.mint },
      ];
      if (!creator.equals(actor)) wanted.push({ owner: creator, mint: protocol.mint });
      const pre = await missingAtas(protocol, actor, wanted);
      const ix = await client.ix.swap({
        signer: actor,
        market,
        direction: params.direction,
        amountIn: bn(params.amountRaw),
        minOutput: bn(params.minOutRaw),
        creatorAuthority: creator,
        collateralMint: protocol.mint,
      });
      const [from, to] = params.direction.split("To").map((s) => (s.toLowerCase() === "usdc" ? unit : s.toUpperCase()));
      return done(
        [...pre, ix],
        [`Pay ${formatUnits(params.amountRaw)} ${from}.`, `Receive at least ${formatUnits(params.minOutRaw)} ${to}.`],
        { market: m.address },
      );
    }
    case "DEPOSIT_LP": {
      const market = new PublicKey(params.market.address);
      const ix = await client.ix.depositLiquidity({ signer: actor, market, amount: bn(params.amountRaw), collateralMint: protocol.mint });
      return done([ix], [`Deposit ${amount(params.amountRaw)} as liquidity.`], {
        market: params.market.address,
        lpPosition: client.lpPosition(market, actor).toBase58(),
      });
    }
    case "WITHDRAW_LP": {
      const market = new PublicKey(params.market.address);
      const { yes, no } = tokens(params.market);
      const pre = await missingAtas(protocol, actor, [{ owner: actor, mint: yes }, { owner: actor, mint: no }]);
      const ix = await client.ix.withdrawLiquidity({ signer: actor, market, sharesToBurn: bn(params.sharesBits), collateralMint: protocol.mint });
      return done(
        [...pre, ix],
        ["Burn liquidity shares and receive YES and NO tokens. Amounts depend on pool state when it lands."],
        { market: params.market.address, lpPosition: client.lpPosition(market, actor).toBase58() },
      );
    }
    case "REDEEM_PAIR": {
      const market = new PublicKey(params.market.address);
      const pre = await missingAtas(protocol, actor, [{ owner: actor, mint: protocol.mint }]);
      const ix = await client.ix.redeemPair({ signer: actor, market, amount: bn(params.amountRaw), collateralMint: protocol.mint });
      return done(
        [...pre, ix],
        [`Burn ${formatUnits(params.amountRaw)} YES and ${formatUnits(params.amountRaw)} NO for ${amount(params.amountRaw)}.`],
        { market: params.market.address },
      );
    }
    case "CLAIM_RESIDUALS": {
      const market = new PublicKey(params.market.address);
      const { yes, no } = tokens(params.market);
      const pre = await missingAtas(protocol, actor, [{ owner: actor, mint: yes }, { owner: actor, mint: no }]);
      const ix = await client.ix.claimLpResiduals({ signer: actor, market });
      return done([...pre, ix], ["Claim the YES and NO tokens released to your liquidity position."], {
        market: params.market.address,
        lpPosition: client.lpPosition(market, actor).toBase58(),
      });
    }
    case "RESOLVE": {
      const ix = await client.ix.resolveMarket({ signer: actor, market: new PublicKey(params.market.address), side: params.side });
      return done([ix], [`Resolve the market as ${params.side.toUpperCase()}. This cannot be undone.`], {
        market: params.market.address,
      });
    }
    case "CLAIM_WINNINGS": {
      const { yes, no } = tokens(params.market);
      const pre = await missingAtas(protocol, actor, [
        { owner: actor, mint: yes },
        { owner: actor, mint: no },
        { owner: actor, mint: protocol.mint },
      ]);
      const ix = await client.ix.claimWinnings({ signer: actor, market: new PublicKey(params.market.address), collateralMint: protocol.mint });
      return done(
        [...pre, ix],
        [`Burn your outcome tokens. Winning tokens pay 1 ${unit} each. Losing tokens pay nothing.`],
        { market: params.market.address },
      );
    }
  }
}
