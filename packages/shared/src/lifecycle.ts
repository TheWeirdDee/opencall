// One decision object drives status text and action availability in both API and UI.
// Priority: verified identity and freshness, launched linkage, resolution/expiry,
// commitment end and program eligibility, funding.
import { LIMITS } from "./brief";

export type PublicationState = "draft" | "signed" | "creation_pending" | "published" | "quarantined";
export type Freshness = "fresh" | "degraded" | "stale" | "unavailable";

export type CampaignState =
  | "draft"
  | "creation_pending"
  | "quarantined"
  | "unverified"
  | "funding"
  | "target_met"
  | "eligible"
  | "launch_pending"
  | "launch_blocked"
  | "refund_available"
  | "live"
  | "trading_ended"
  | "resolution_pending"
  | "resolved";

export const ACTIONS = [
  "commit",
  "launch",
  "refund",
  "claimCommitter",
  "swap",
  "depositLp",
  "withdrawLp",
  "claimResiduals",
  "redeemPair",
  "resolve",
  "claimWinnings",
] as const;
export type ActionName = (typeof ACTIONS)[number];

export interface VaultFacts {
  yesRaw: string;
  noRaw: string;
  minTotalRaw: string;
  commitEndTs: number;
  marketEndTs: number;
  launched: boolean;
}

export interface MarketFacts {
  endTs: number;
  resolved: boolean;
  winningSide: number;
}

export interface DecisionInput {
  publication: PublicationState;
  vault: VaultFacts | null;
  market: MarketFacts | null;
  /** Solana clock timestamp in seconds, or null when unknown. */
  chainNow: number | null;
  freshness: Freshness;
  launchPending?: boolean;
  launchBlockedReason?: string | null;
  resolutionPending?: boolean;
  writesPaused?: boolean;
}

export interface ActionAvailability {
  allowed: boolean;
  reason?: string;
}

export interface Decision {
  state: CampaignState;
  label: string;
  message: string;
  actions: Record<ActionName, ActionAvailability>;
  overlays: ("stale" | "unavailable" | "degraded" | "writes_paused" | "quarantined")[];
  winner: "yes" | "no" | null;
}

export const STATE_LABELS: Record<CampaignState, string> = {
  draft: "Draft",
  creation_pending: "Creating vault",
  quarantined: "Under review",
  unverified: "Checking chain",
  funding: "Funding open",
  target_met: "Target reached",
  eligible: "Ready to launch",
  launch_pending: "Launching",
  launch_blocked: "Launch blocked",
  refund_available: "Refunds open",
  live: "Trading live",
  trading_ended: "Awaiting resolution",
  resolution_pending: "Resolution pending",
  resolved: "Resolved",
};

const STALE_REASON = "Market data may be out of date. Financial actions are paused until it refreshes.";

function utc(ts: number): string {
  return `${new Date(ts * 1000).toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

export function decide(input: DecisionInput): Decision {
  const actions = Object.fromEntries(
    ACTIONS.map((name) => [name, { allowed: false, reason: "Not available in this state." }]),
  ) as Record<ActionName, ActionAvailability>;
  const overlays: Decision["overlays"] = [];
  const allow = (...names: ActionName[]) => names.forEach((n) => (actions[n] = { allowed: true }));
  const deny = (reason: string, ...names: ActionName[]) =>
    names.forEach((n) => (actions[n] = { allowed: false, reason }));

  const done = (state: CampaignState, message: string, winner: Decision["winner"] = null): Decision => {
    const block =
      input.publication === "quarantined"
        ? "This campaign is under review because its on-chain data does not match its signed brief."
        : input.freshness === "stale" || input.freshness === "unavailable"
          ? STALE_REASON
          : input.writesPaused
            ? "New transactions are paused on this network while the operator investigates."
            : null;
    if (input.freshness !== "fresh") overlays.push(input.freshness);
    if (input.writesPaused) overlays.push("writes_paused");
    if (input.publication === "quarantined") overlays.push("quarantined");
    if (block) {
      for (const name of ACTIONS) {
        // Pausing new activity must not hide recovery of funds that already exist on-chain.
        const recovery = ["refund", "claimCommitter", "claimWinnings", "claimResiduals", "redeemPair", "withdrawLp"];
        const isRecovery = recovery.includes(name);
        if (actions[name].allowed && !(isRecovery && input.freshness !== "unavailable" && input.freshness !== "stale")) {
          actions[name] = { allowed: false, reason: block };
        }
      }
    }
    return { state, label: STATE_LABELS[state], message, actions, overlays, winner };
  };

  if (input.publication === "draft" || input.publication === "signed") {
    return done("draft", "This brief is not published. No commitments are being accepted.");
  }
  if (input.publication === "creation_pending") {
    return done("creation_pending", "Creating the commitment vault. Do not submit a second creation transaction.");
  }
  const { vault, market, chainNow } = input;
  if (!vault || chainNow === null) {
    return done(
      input.publication === "quarantined" ? "quarantined" : "unverified",
      "Solana data is temporarily unavailable. Your funds remain subject to the on-chain program.",
    );
  }

  if (vault.launched) {
    if (!market) {
      return done("unverified", "The vault is launched. Verifying the linked market account.");
    }
    allow("claimCommitter", "claimResiduals", "redeemPair");
    if (market.resolved) {
      const winner = market.winningSide === 1 ? "yes" : market.winningSide === 2 ? "no" : null;
      allow("claimWinnings");
      deny("Withdrawals close at resolution. Claim LP residuals, then winnings.", "withdrawLp");
      deny("The market is resolved.", "swap", "depositLp", "resolve");
      return done("resolved", `Resolved: ${winner ? winner.toUpperCase() : "unknown"}.`, winner);
    }
    allow("withdrawLp");
    if (chainNow >= market.endTs) {
      deny("Trading has ended.", "swap", "depositLp");
      deny("The market has not been resolved yet.", "claimWinnings");
      if (input.resolutionPending) {
        deny("A resolution is already pending.", "resolve");
        return done("resolution_pending", "Resolution submitted. Waiting for confirmation.");
      }
      allow("resolve");
      return done("trading_ended", "Trading has ended. The market is waiting for its authority to resolve the outcome.");
    }
    allow("swap", "depositLp");
    deny(`Resolution opens after ${utc(market.endTs)}.`, "resolve");
    deny("The market has not been resolved yet.", "claimWinnings");
    return done("live", "Trading is open.");
  }

  const total = BigInt(vault.yesRaw) + BigInt(vault.noRaw);
  const met = total >= BigInt(vault.minTotalRaw);
  if (chainNow < vault.commitEndTs) {
    allow("commit");
    deny(`Commitments are open until ${utc(vault.commitEndTs)}.`, "launch", "refund");
    return met
      ? done("target_met", `Funding target reached. Commitments remain open until ${utc(vault.commitEndTs)}.`)
      : done("funding", "Your commitment funds the opening pool. It is not a purchase of YES or NO tokens.");
  }

  deny("Commitments are closed.", "commit");
  const windowClosed = chainNow + LIMITS.launchHeadroomSecs >= vault.marketEndTs;
  if (!met || windowClosed) {
    allow("refund");
    deny(
      met ? "The launch window has closed." : "The funding target was not reached.",
      "launch",
    );
    return done("refund_available", "This campaign did not launch. Your eligible commitment can be refunded.");
  }

  deny(
    `A refund is not available while the vault can still launch. The launch window closes at ${utc(
      vault.marketEndTs - LIMITS.launchHeadroomSecs,
    )}.`,
    "refund",
  );
  allow("launch");
  if (input.launchPending) {
    deny("A launch attempt is already pending.", "launch");
    return done("launch_pending", "Launching the market on Solana. Trading opens after confirmation.");
  }
  if (input.launchBlockedReason) {
    return done("launch_blocked", `The market cannot launch yet: ${input.launchBlockedReason}.`);
  }
  return done("eligible", "Ready to launch. The keeper is submitting the launch transaction.");
}
