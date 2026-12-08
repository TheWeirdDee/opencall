"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { COPY, formatUnits, type CampaignSummaryDto } from "@opencall/shared";
import { CampaignCard } from "@/components/lists";
import { useUnit, useWallet } from "@/components/providers";
import { Address, Button, Empty, LinkButton, Loading, Notice, PageHeader, Panel } from "@/components/ui";
import { get } from "@/lib/api";
import { duration } from "@/lib/format";
import { burnerExists, requestTestFunds } from "@/lib/wallets";

interface Balances {
  solLamports: string;
  collateralRaw: string;
}

export default function TryPage() {
  const { network, wallet, connect, setChooserOpen, me, ensureSession, config, configStatus, retryConfig, kit, claimKit } = useWallet();
  const unit = useUnit();
  const starterKit = config?.starterKit ?? null;
  const queryClient = useQueryClient();
  const [acknowledged, setAcknowledged] = useState(false);
  const balances = useQuery({
    queryKey: ["balances", network, wallet?.address],
    queryFn: () => get<Balances>(network, `/wallets/${wallet!.address}/balances`),
    enabled: !!wallet,
    refetchInterval: 15_000,
  });
  const campaigns = useQuery({
    queryKey: ["try-campaigns", network],
    queryFn: () => get<CampaignSummaryDto[]>(network, "/campaigns?limit=12"),
  });
  const fund = useMutation({
    mutationFn: async () => {
      const result = await requestTestFunds(wallet!.address);
      if (!result.ok) {
        throw new Error(result.retryAfterSecs ? COPY.faucetLimited(duration(result.retryAfterSecs)) : result.message);
      }
      // Wait for the funds to show up on-chain before reporting success.
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const next = await get<Balances>(network, `/wallets/${wallet!.address}/balances`);
        queryClient.setQueryData(["balances", network, wallet!.address], next);
        if (BigInt(next.collateralRaw) > BigInt(balances.data?.collateralRaw ?? "0")) return result;
      }
      throw new Error("The faucet submitted a transaction, but your balance has not updated yet. Check the transaction and refresh your balance before requesting again.");
    },
  });

  if (network !== "devnet") {
    return (
      <div className="grid gap-6">
        <PageHeader title="Try OpenCall">Test wallets and test funds exist on devnet only.</PageHeader>
        <Notice tone="amber">{COPY.mainnetDisabled}</Notice>
        <LinkButton href="/devnet/try">Go to devnet</LinkButton>
      </div>
    );
  }

  const step = !wallet ? 1 : !me || me.wallet !== wallet.address ? 2 : BigInt(balances.data?.collateralRaw ?? "0") === 0n ? 3 : 4;

  return (
    <div className="grid gap-10">
      <PageHeader title="Try OpenCall on devnet">
        Use a disposable test wallet or your own wallet, get test tokens, then commit or trade in a real devnet campaign.
      </PageHeader>
      <Notice tone="amber" title="Test tokens only">
        Devnet uses test tokens with no real value. Nothing here can be exchanged for money.
      </Notice>
      <ol className="grid gap-4 lg:grid-cols-3">
        <Panel as="li" className={`grid content-start gap-3 ${step === 1 ? "border-lime/50" : ""}`}>
          <p className="text-xs text-faint">Step 1</p>
          <h2 className="text-lg font-medium">Choose a wallet</h2>
          {wallet ? (
            <>
              <p className="text-sm text-muted">
                Connected: <Address network={network} address={wallet.address} /> {wallet.kind === "burner" ? "(test wallet in this browser)" : ""}
              </p>
              {wallet.kind !== "burner" && (
                <p className="text-xs text-faint">
                  This is your Solana address. If your wallet manages multiple chains, make sure the Solana account is selected and set to devnet to see these funds. Your test {unit} balance is also shown in Step 3.
                </p>
              )}
            </>
          ) : burnerExists() ? (
            <Button onClick={() => connect("burner")}>Use my test wallet</Button>
          ) : (
            <>
              <p className="text-sm text-muted">The test wallet key is stored only in this browser. Clearing site data deletes it.</p>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />I understand this wallet is disposable and holds test tokens only.
              </label>
              <Button disabled={!acknowledged} onClick={() => connect("burner-create")}>
                Create test wallet
              </Button>
              <Button variant="secondary" onClick={() => setChooserOpen(true)}>
                Use my wallet
              </Button>
            </>
          )}
        </Panel>
        <Panel as="li" className={`grid content-start gap-3 ${step === 2 ? "border-lime/50" : ""}`}>
          <p className="text-xs text-faint">Step 2</p>
          <h2 className="text-lg font-medium">Verify the wallet</h2>
          <p className="text-sm text-muted">{COPY.authenticate}</p>
          {wallet && (!me || me.wallet !== wallet.address) && <Button onClick={() => ensureSession().catch(() => {})}>Sign in</Button>}
          {me && wallet && me.wallet === wallet.address && <p className="text-sm text-lime">Verified.</p>}
        </Panel>
        <Panel as="li" className={`grid content-start gap-3 ${step === 3 ? "border-lime/50" : ""}`}>
          <p className="text-xs text-faint">Step 3</p>
          <h2 className="text-lg font-medium">Get test funds</h2>
          {balances.data && (
            <p className="text-sm text-muted">
              Test balance: {formatUnits(balances.data.collateralRaw)} {unit}. Test tokens have no monetary value. You also have {formatUnits(balances.data.solLamports, 9)} SOL for fees.
            </p>
          )}
          {configStatus === "loading" ? (
            <p className="text-sm text-muted">Loading test token details…</p>
          ) : configStatus === "failed" ? (
            <>
              <Notice tone="danger">Test token details could not be loaded.</Notice>
              <Button variant="secondary" onClick={retryConfig}>
                Try again
              </Button>
            </>
          ) : starterKit ? (
            <>
              <p className="text-sm text-muted">
                Each wallet can receive one starter kit, sent automatically when you first sign in: {formatUnits(String(starterKit.lamports), 9)} SOL for fees and {formatUnits(String(starterKit.collateralRaw))} {unit}.
              </p>
              <Button disabled={!me || !wallet || me.wallet !== wallet.address} busy={kit.phase === "sending"} onClick={() => claimKit().catch(() => {})}>
                {kit.phase === "failed" ? "Retry starter kit" : "Check starter kit"}
              </Button>
              <div aria-live="polite" className="text-sm">
                {kit.phase === "done" && kit.result.status === "sent" && kit.result.signature && (
                  <p className="text-lime">
                    Starter kit sent. <Address network={network} address={kit.result.signature} tx />
                  </p>
                )}
                {kit.phase === "done" && kit.result.status === "already_claimed" && <p className="text-muted">This wallet already received its starter kit.</p>}
                {kit.phase === "done" && kit.result.status === "not_needed" && <p className="text-muted">This wallet already has enough test funds.</p>}
                {kit.phase === "failed" && <p className="text-danger">{kit.message}</p>}
              </div>
            </>
          ) : (
            <>
              <Button disabled={!wallet} busy={fund.isPending} onClick={() => fund.mutate()}>
                Get test funds
              </Button>
              <div aria-live="polite" className="text-sm">
                {fund.isPending && <p className="text-muted">{COPY.faucetPending}</p>}
                {fund.isSuccess && (
                  <p className="text-lime">
                    Received from the faucet. <Address network={network} address={fund.data.signature} tx />
                  </p>
                )}
                {fund.error && <p className="text-danger">{(fund.error as Error).message}</p>}
              </div>
              <p className="text-xs text-faint">{unit !== "mUSDC" && <>The PREDICT faucet funds upstream mUSDC, a different mint from this deployment&apos;s {unit}. Use the starter kit for this campaign&apos;s collateral. </>}The PREDICT faucet allows one claim per wallet per hour and limits claims per network address.</p>
            </>
          )}
        </Panel>
      </ol>
      <section className="grid gap-4" aria-labelledby="try-campaigns">
        <h2 id="try-campaigns" className="text-xl font-medium">
          Step 4: open a real devnet campaign
        </h2>
        <p className="text-sm text-muted">Commit while a campaign is funding, trade once it is live, or claim after it resolves. A commitment is liquidity, not a bet.</p>
        {campaigns.isLoading ? (
          <Loading />
        ) : campaigns.isError ? (
          <Notice tone="danger">Campaigns could not be loaded. Refresh the page to try again.</Notice>
        ) : campaigns.data?.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {campaigns.data.map((c) => (
              <CampaignCard key={c.id} network={network} campaign={c} />
            ))}
          </div>
        ) : (
          <Empty title="No public devnet campaigns yet." action={<LinkButton href={`/${network}/app/new`}>Create a community</LinkButton>} />
        )}
      </section>
    </div>
  );
}
