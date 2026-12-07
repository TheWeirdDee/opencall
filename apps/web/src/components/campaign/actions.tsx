"use client";

// Financial action forms. Availability always comes from the server's lifecycle decision.
import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  COPY,
  LIMITS,
  formatUnits,
  parseUnits,
  shareFraction,
  sharesToDecimalString,
  type CampaignDto,
  type PositionDto,
  type QuoteDto,
  type SwapDirectionName,
} from "@opencall/shared";
import { send } from "@/lib/api";
import { amount, bps, duration } from "@/lib/format";
import { useOperation } from "@/lib/operations";
import { OperationStatus } from "../operation-status";
import { useWallet } from "../providers";
import { Button, Field, Input, Notice, Select, Tabs, cx } from "../ui";

function parseAmount(text: string): { raw: bigint | null; error: string | null } {
  if (!text.trim()) return { raw: null, error: null };
  try {
    return { raw: parseUnits(text), error: null };
  } catch {
    return { raw: null, error: COPY.amountInvalid };
  }
}

function SideChoice({ value, onChange, legend }: { value: "yes" | "no" | null; onChange: (side: "yes" | "no") => void; legend: string }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
        {(["yes", "no"] as const).map((side) => (
          <label
            key={side}
            className={cx(
              "flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border text-sm font-medium",
              value === side ? (side === "yes" ? "border-yes bg-yes/10 text-yes" : "border-no bg-no/10 text-no") : "border-line text-muted hover:border-line-strong",
            )}
          >
            <input type="radio" name={legend} className="sr-only" checked={value === side} onChange={() => onChange(side)} />
            {side === "yes" ? "✓ YES" : "× NO"}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ConnectFirst() {
  const { wallet, setChooserOpen } = useWallet();
  if (wallet) return null;
  return (
    <div className="grid gap-2">
      <p className="text-sm text-muted">{COPY.connect}</p>
      <Button variant="secondary" onClick={() => setChooserOpen(true)}>
        Connect wallet
      </Button>
    </div>
  );
}

export function CommitForm({ campaign, position }: { campaign: CampaignDto; position: PositionDto | undefined }) {
  const { wallet } = useWallet();
  const op = useOperation();
  const [side, setSide] = useState<"yes" | "no" | null>(null);
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);
  const unit = campaign.network === "devnet" ? "mUSDC" : "USDC";
  const parsed = parseAmount(text);
  const balance = position ? BigInt(position.collateralRaw) : null;
  let error = parsed.error;
  if (!error && parsed.raw !== null && parsed.raw < LIMITS.minCommitRaw) error = COPY.commitMinimum(formatUnits(LIMITS.minCommitRaw), unit);
  if (!error && parsed.raw !== null && balance !== null && parsed.raw > balance) error = COPY.insufficient(formatUnits(balance), unit);
  const allowed = campaign.decision.actions.commit;

  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setTouched(true);
        if (!side || !parsed.raw || error) return;
        const result = await op.run({ action: "COMMIT", campaignId: campaign.id, side, amountRaw: parsed.raw.toString() });
        if (result && ["confirmed", "finalized"].includes(result.status)) setText("");
      }}
    >
      <p className="text-sm text-muted">{COPY.commitHelper}</p>
      <SideChoice value={side} onChange={setSide} legend="Your commitment contributes to" />
      {touched && !side && <p className="text-xs text-danger">{COPY.chooseSide}</p>}
      <Field
        label={`Amount (${unit})`}
        error={touched || text ? error : null}
        hint={balance !== null ? `Available: ${formatUnits(balance)} ${unit}. Minimum ${formatUnits(LIMITS.minCommitRaw)} ${unit}.` : `Minimum ${formatUnits(LIMITS.minCommitRaw)} ${unit}.`}
      >
        {(id, describedBy) => (
          <Input id={id} inputMode="decimal" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} aria-invalid={!!error} aria-describedby={describedBy} placeholder="0.00" />
        )}
      </Field>
      <Notice tone="amber">{COPY.lpWarning}</Notice>
      <ConnectFirst />
      {wallet && (
        <Button type="submit" busy={op.busy} disabled={!allowed.allowed}>
          Commit liquidity
        </Button>
      )}
      {!allowed.allowed && <p className="text-xs text-faint">{allowed.reason}</p>}
      <OperationStatus state={op} />
    </form>
  );
}

const TRADE: { id: SwapDirectionName; label: string; pay: "collateral" | "yes" | "no"; get: "collateral" | "yes" | "no" }[] = [
  { id: "usdcToYes", label: "Buy YES", pay: "collateral", get: "yes" },
  { id: "usdcToNo", label: "Buy NO", pay: "collateral", get: "no" },
  { id: "yesToUsdc", label: "Sell YES", pay: "yes", get: "collateral" },
  { id: "noToUsdc", label: "Sell NO", pay: "no", get: "collateral" },
  { id: "yesToNo", label: "YES to NO", pay: "yes", get: "no" },
  { id: "noToYes", label: "NO to YES", pay: "no", get: "yes" },
];

export function TradeForm({ campaign, position }: { campaign: CampaignDto; position: PositionDto | undefined }) {
  const { network, wallet } = useWallet();
  const op = useOperation();
  const [direction, setDirection] = useState<SwapDirectionName>("usdcToYes");
  const [text, setText] = useState("");
  const [slippage, setSlippage] = useState(100);
  const [now, setNow] = useState(() => Date.now());
  const unit = campaign.network === "devnet" ? "mUSDC" : "USDC";
  const spec = TRADE.find((t) => t.id === direction)!;
  const name = (k: "collateral" | "yes" | "no") => (k === "collateral" ? unit : k.toUpperCase());
  const parsed = parseAmount(text);
  const balance = position ? BigInt(spec.pay === "collateral" ? position.collateralRaw : spec.pay === "yes" ? position.yesRaw : position.noRaw) : null;
  const error = parsed.error ?? (parsed.raw !== null && balance !== null && parsed.raw > balance ? COPY.insufficient(formatUnits(balance), name(spec.pay)) : null);

  const quote = useMutation({
    mutationFn: () =>
      send<QuoteDto>(network, "POST", `/campaigns/${campaign.id}/quote`, {
        direction,
        amountRaw: parsed.raw!.toString(),
        slippageBps: slippage,
        ...(wallet ? { wallet: wallet.address } : {}),
      }),
  });
  const q = quote.data;
  const remaining = q ? Math.max(0, Math.round((Date.parse(q.expiresAt) - now) / 1000)) : 0;
  const expired = !!q && remaining <= 0;

  useEffect(() => {
    if (!q) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [q]);
  useEffect(() => quote.reset(), [direction, text, slippage]);

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {TRADE.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setDirection(t.id)}
            aria-pressed={direction === t.id}
            className={cx("min-h-11 rounded-xl border px-2 text-sm", direction === t.id ? "border-lime bg-lime/10 text-ink" : "border-line text-muted hover:border-line-strong")}
          >
            {t.label}
          </button>
        ))}
      </div>
      <Field label={`You pay (${name(spec.pay)})`} error={text ? error : null} hint={balance !== null ? `Available: ${formatUnits(balance)} ${name(spec.pay)}` : undefined}>
        {(id, describedBy) => <Input id={id} inputMode="decimal" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} aria-invalid={!!error} aria-describedby={describedBy} placeholder="0.00" />}
      </Field>
      <Field label="Maximum slippage" hint="The transaction fails instead of filling below your minimum.">
        {(id) => (
          <Select id={id} value={slippage} onChange={(e) => setSlippage(Number(e.target.value))}>
            {[10, 50, 100, 200, 300, 500].map((v) => (
              <option key={v} value={v}>
                {(v / 100).toFixed(2)}%{v > 200 ? " (high)" : ""}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {!q && (
        <Button variant="secondary" busy={quote.isPending} disabled={!parsed.raw || !!error || !campaign.decision.actions.swap.allowed} onClick={() => quote.mutate()}>
          {quote.isPending ? COPY.quoteLoading : "Get quote"}
        </Button>
      )}
      {quote.error && <Notice tone="danger">{(quote.error as Error).message}</Notice>}
      {q && (
        <div className="grid gap-3 rounded-xl border border-line bg-canvas p-4 text-sm">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            <dt className="text-muted">You pay</dt>
            <dd className="num text-right">{amount(q.amountInRaw, name(spec.pay))}</dd>
            <dt className="text-muted">Estimated receive</dt>
            <dd className="num text-right">{amount(q.estimatedOutRaw, name(spec.get))}</dd>
            <dt className="text-muted">Minimum receive</dt>
            <dd className="num text-right">{amount(q.minOutRaw, name(spec.get))}</dd>
            <dt className="text-muted">Price impact</dt>
            <dd className="num text-right" title={q.priceImpactMethod}>
              {q.priceImpactBps === null ? "Unavailable" : bps(q.priceImpactBps)}
            </dd>
          </dl>
          <p className="text-xs text-muted">{COPY.feeLine(formatUnits(q.feeRaw), unit)}</p>
          <p className="text-xs text-faint">
            Quote from slot {q.slot}. {expired ? COPY.quoteStale : `Valid for ${duration(remaining)}.`} {q.priceImpactMethod}
          </p>
          {(q.priceImpactBps ?? 0) > 500 && <Notice tone="amber">This trade moves the price by more than 5%.</Notice>}
          <ConnectFirst />
          {expired ? (
            <Button variant="secondary" onClick={() => quote.mutate()} busy={quote.isPending}>
              Refresh quote
            </Button>
          ) : (
            wallet && (
              <Button busy={op.busy} onClick={() => op.run({ action: "SWAP", campaignId: campaign.id, quoteId: q.quoteId }).then(() => quote.reset())}>
                {spec.label}
              </Button>
            )
          )}
        </div>
      )}
      <OperationStatus state={op} />
    </div>
  );
}

function ActionRow({ title, body, children }: { title: string; body: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid gap-3 rounded-xl border border-line p-4">
      <div>
        <p className="font-medium">{title}</p>
        <div className="mt-1 text-sm text-muted">{body}</div>
      </div>
      {children}
    </div>
  );
}

export function ClaimLp({ campaign, position }: { campaign: CampaignDto; position: PositionDto | undefined }) {
  const op = useOperation();
  const commit = position?.commit;
  if (!commit || commit.claimed || !campaign.decision.actions.claimCommitter.allowed) return null;
  const unit = campaign.network === "devnet" ? "mUSDC" : "USDC";
  return (
    <ActionRow title="Your commitment is ready to become a liquidity position." body={`Committed ${amount(BigInt(commit.yesRaw) + BigInt(commit.noRaw), unit)}. Claiming creates your LP position. It does not give you YES or NO tokens.`}>
      <Button busy={op.busy} onClick={() => op.run({ action: "CLAIM_COMMITTER", campaignId: campaign.id })}>
        Claim liquidity position
      </Button>
      <OperationStatus state={op} />
    </ActionRow>
  );
}

export function RefundCard({ campaign, position }: { campaign: CampaignDto; position: PositionDto | undefined }) {
  const op = useOperation();
  const unit = campaign.network === "devnet" ? "mUSDC" : "USDC";
  const commit = position?.commit;
  if (op.phase === "confirmed" || op.phase === "finalized") {
    return <OperationStatus state={{ ...op, message: `Refund confirmed: ${amount(op.operation?.postcondition?.outputRaw as string, unit)}.` }} />;
  }
  if (!commit) return <p className="text-sm text-muted">This wallet made no commitment to this campaign.</p>;
  if (commit.claimed) return <p className="text-sm text-muted">You have no remaining claimable positions here.</p>;
  return (
    <ActionRow title="Claim refund" body={`Your eligible commitment: ${amount(commit.refundableRaw, unit)}.`}>
      <Button busy={op.busy} disabled={!campaign.decision.actions.refund.allowed} onClick={() => op.run({ action: "REFUND", campaignId: campaign.id })}>
        Claim refund
      </Button>
      <OperationStatus state={op} />
    </ActionRow>
  );
}

export function LiquidityPanel({ campaign, position }: { campaign: CampaignDto; position: PositionDto | undefined }) {
  const op = useOperation();
  const [deposit, setDeposit] = useState("");
  const [percent, setPercent] = useState(100);
  const [pair, setPair] = useState("");
  const unit = campaign.network === "devnet" ? "mUSDC" : "USDC";
  const actions = campaign.decision.actions;
  const lp = position?.lp;
  const parsedDeposit = parseAmount(deposit);
  const parsedPair = parseAmount(pair);
  const pairMax = position ? (BigInt(position.yesRaw) < BigInt(position.noRaw) ? BigInt(position.yesRaw) : BigInt(position.noRaw)) : 0n;

  return (
    <div className="grid gap-3">
      <ClaimLp campaign={campaign} position={position} />
      {lp ? (
        <ActionRow
          title="Your liquidity position"
          body={
            <dl className="grid grid-cols-2 gap-1 text-sm">
              <dt>Shares</dt>
              <dd className="num text-right text-ink">{sharesToDecimalString(lp.sharesBits)}</dd>
              <dt>Collateral deposited</dt>
              <dd className="num text-right text-ink">{amount(lp.collateralDepositedRaw, unit)}</dd>
              <dt>Claimable now (estimate)</dt>
              <dd className="num text-right text-ink">
                {formatUnits(lp.pendingYesRaw)} YES, {formatUnits(lp.pendingNoRaw)} NO
              </dd>
            </dl>
          }
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <Button variant="secondary" busy={op.busy} disabled={!actions.claimResiduals.allowed} onClick={() => op.run({ action: "CLAIM_RESIDUALS", campaignId: campaign.id })}>
              Claim LP residuals
            </Button>
          </div>
          {actions.withdrawLp.allowed && (
            <form
              className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"
              onSubmit={(e) => {
                e.preventDefault();
                void op.run({ action: "WITHDRAW_LP", campaignId: campaign.id, amountRaw: shareFraction(lp.sharesBits, percent * 100).toString() });
              }}
            >
              <Field label="Withdraw share of position" hint="Withdrawal returns YES and NO tokens. Their value depends on the outcome.">
                {(id) => (
                  <Select id={id} value={percent} onChange={(e) => setPercent(Number(e.target.value))}>
                    {[25, 50, 75, 100].map((v) => (
                      <option key={v} value={v}>
                        {v}%
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Button variant="secondary" type="submit" busy={op.busy}>
                Withdraw
              </Button>
            </form>
          )}
          {!actions.withdrawLp.allowed && <p className="text-xs text-faint">{actions.withdrawLp.reason}</p>}
        </ActionRow>
      ) : (
        !position?.commit && <p className="text-sm text-muted">This wallet has no liquidity position here.</p>
      )}
      {actions.depositLp.allowed && (
        <ActionRow title="Add liquidity" body={COPY.lpWarning}>
          <form
            className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (parsedDeposit.raw) void op.run({ action: "DEPOSIT_LP", campaignId: campaign.id, amountRaw: parsedDeposit.raw.toString() });
            }}
          >
            <Field label={`Amount (${unit})`} error={deposit ? parsedDeposit.error : null}>
              {(id) => <Input id={id} inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="0.00" />}
            </Field>
            <Button variant="secondary" type="submit" busy={op.busy} disabled={!parsedDeposit.raw}>
              Add liquidity
            </Button>
          </form>
        </ActionRow>
      )}
      {actions.redeemPair.allowed && pairMax > 0n && (
        <ActionRow title="Redeem YES and NO pairs" body={`One YES plus one NO always returns one ${unit}. You hold up to ${formatUnits(pairMax)} pairs.`}>
          <form
            className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (parsedPair.raw) void op.run({ action: "REDEEM_PAIR", campaignId: campaign.id, amountRaw: parsedPair.raw.toString() });
            }}
          >
            <Field label="Pairs" error={pair ? parsedPair.error : null}>
              {(id) => <Input id={id} inputMode="decimal" value={pair} onChange={(e) => setPair(e.target.value)} placeholder={formatUnits(pairMax)} />}
            </Field>
            <Button variant="secondary" type="submit" busy={op.busy} disabled={!parsedPair.raw || parsedPair.raw > pairMax}>
              Redeem pairs
            </Button>
          </form>
        </ActionRow>
      )}
      <OperationStatus state={op} />
    </div>
  );
}

export function ClaimWinnings({ campaign, position }: { campaign: CampaignDto; position: PositionDto | undefined }) {
  const op = useOperation();
  const unit = campaign.network === "devnet" ? "mUSDC" : "USDC";
  const winner = campaign.decision.winner;
  if (!position) return null;
  const held = winner === "yes" ? BigInt(position.yesRaw) : winner === "no" ? BigInt(position.noRaw) : 0n;
  const any = BigInt(position.yesRaw) + BigInt(position.noRaw) > 0n;
  if (!any) return null;
  return (
    <ActionRow
      title="Claim winnings"
      body={held > 0n ? `You hold ${formatUnits(held)} winning ${winner!.toUpperCase()} tokens, redeemable for ${amount(held, unit)}.` : "You hold only losing outcome tokens. Claiming burns them and closes the empty accounts."}
    >
      <Button busy={op.busy} onClick={() => op.run({ action: "CLAIM_WINNINGS", campaignId: campaign.id })}>
        {held > 0n ? "Claim winnings" : "Close outcome accounts"}
      </Button>
      <OperationStatus state={op} />
    </ActionRow>
  );
}

export function LaunchRescue({ campaign }: { campaign: CampaignDto }) {
  const op = useOperation();
  const { wallet } = useWallet();
  if (!campaign.decision.actions.launch.allowed || !wallet) return null;
  return (
    <ActionRow title="Launch market" body="Launching is permissionless. If the keeper is delayed, any wallet can submit the launch and pay its fees and account rent.">
      <Button variant="secondary" busy={op.busy} onClick={() => op.run({ action: "LAUNCH", campaignId: campaign.id })}>
        Launch market
      </Button>
      <OperationStatus state={op} />
    </ActionRow>
  );
}

export function TradeAndLiquidity({ campaign, position }: { campaign: CampaignDto; position: PositionDto | undefined }) {
  const [tab, setTab] = useState<"trade" | "liquidity">("trade");
  return (
    <div className="grid gap-4">
      <Tabs label="Market actions" value={tab} onChange={setTab} tabs={[{ id: "trade", label: "Trade" }, { id: "liquidity", label: "Liquidity" }]} />
      {tab === "trade" ? <TradeForm campaign={campaign} position={position} /> : <LiquidityPanel campaign={campaign} position={position} />}
    </div>
  );
}
