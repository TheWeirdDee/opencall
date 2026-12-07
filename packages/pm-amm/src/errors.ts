// Map program and runtime failures to short, safe reasons.
const REASONS: Record<string, string> = {
  MarketAlreadyResolved: "the market is already resolved",
  MarketNotResolved: "the market is not resolved yet",
  MarketExpired: "trading has ended",
  MarketNotExpired: "the market has not reached its end time",
  InsufficientLiquidity: "there is not enough liquidity or share balance",
  InsufficientOutput: "the output would be zero",
  InsufficientBalance: "your token balance is too low",
  SlippageExceeded: "the price moved beyond your minimum received amount",
  Unauthorized: "this wallet is not allowed to do that",
  InvalidDuration: "less than five minutes of trading time remain",
  InvalidBudget: "the amount is not valid",
  InsufficientVault: "the market vault cannot cover this action",
  NoResidualsToClaim: "there are no residual tokens to claim",
  VaultAlreadyLaunched: "the vault has already launched",
  VaultNotLaunched: "the vault has not launched",
  CommitPhaseClosed: "commitments are closed",
  CommitPhaseNotEnded: "the commitment period has not ended",
  CommitTooSmall: "the minimum commitment is 1 unit",
  VaultBelowMinTotal: "the funding target was not reached",
  AlreadyClaimed: "this position was already claimed or refunded",
  RefundNotAvailable: "the vault can still launch, so refunds are closed",
  NoCommitFunds: "there is nothing committed from this wallet",
};

export interface FailureReason {
  code: string;
  reason: string;
}

export function explainFailure(logs: string[] | null | undefined, err: unknown): FailureReason {
  const text = (logs ?? []).join("\n");
  const named = /Error Code: (\w+)/.exec(text)?.[1];
  if (named && REASONS[named]) return { code: named, reason: REASONS[named] };
  if (/exceeded CUs meter|ProgramFailedToComplete|Computational budget exceeded|exceeded maximum number of instructions/i.test(text + JSON.stringify(err ?? ""))) {
    return { code: "ComputeBudgetExceeded", reason: "the transaction exceeds Solana's compute limit" };
  }
  if (/already in use/.test(text)) return { code: "AccountAlreadyExists", reason: "that account already exists" };
  if (/insufficient lamports|InsufficientFundsForRent|InsufficientFundsForFee/i.test(text + JSON.stringify(err ?? ""))) {
    return { code: "InsufficientSol", reason: "the wallet does not have enough SOL for fees and account rent" };
  }
  if (/insufficient funds/i.test(text)) return { code: "InsufficientFunds", reason: "the token balance is too low" };
  if (JSON.stringify(err ?? "").includes("AccountNotFound")) {
    return { code: "InsufficientSol", reason: "the wallet has no SOL for fees" };
  }
  if (named) return { code: named, reason: `the program rejected it (${named})` };
  if (JSON.stringify(err ?? "").includes("BlockhashNotFound")) return { code: "BlockhashNotFound", reason: "the blockhash expired" };
  return { code: "SimulationFailed", reason: "the program rejected it" };
}
