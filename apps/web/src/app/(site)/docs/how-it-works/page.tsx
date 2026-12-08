import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import Link from "next/link";
import { Prose } from "@/components/prose";

export const metadata: Metadata = pageMeta("How it works", "Requests, signed briefs, commitments, launch, trading and settlement on OpenCall in detail.", "/docs/how-it-works");

export default function HowItWorks() {
  return (
    <Prose title="How it works" lead="OpenCall is an application on top of PREDICT, a Solana program that runs commitment vaults and pm-AMM prediction markets." updated="8 December 2026">
      <h2>1. Request a market</h2>
      <p>
        A member submits a binary question with an event cutoff, one to five https sources, and proposed YES and NO conditions. Other members support the request and comment. Requests are
        stored by OpenCall, not on-chain.
      </p>

      <h2>2. Publish the rules</h2>
      <p>
        A moderator approves the request and commissions a campaign. The operator fills in the source policy, the postponement rule, the funding target, the commitment window and the trading
        window. OpenCall builds a canonical brief from these fields, hashes it with SHA-256, and asks the authority wallet to sign a message containing the hash.
      </p>
      <p>
        The same authority wallet then signs the transaction that creates the PREDICT vault. That transaction carries the brief hash in a memo, so anyone can check that the vault and the published
        rules belong together. The brief, its hash and the signature are downloadable from every campaign page.
      </p>
      <p>
        <strong>Important:</strong> the PREDICT program does not read or enforce the brief. The signature is a public commitment by the authority, not a protocol guarantee.
      </p>

      <h2>3. Commit opening liquidity</h2>
      <p>
        While the vault is open, anyone can commit collateral and choose which side their commitment supports. The split between YES-side and NO-side commitments sets the opening price. A
        commitment does not buy outcome tokens: it becomes a share of the market&apos;s liquidity pool after launch.
      </p>

      <h2>4. Launch, or refund</h2>
      <p>
        When commitments close, the vault can launch if the total meets the funding target and at least five minutes remain before the market end time. Launch is permissionless: OpenCall runs a
        keeper that submits it, and anyone else can too. If the target is missed or the launch window passes, the vault cannot launch and every committer can refund the full amount they committed. These are the only two refund conditions in the PREDICT program; network fees are not refunded.
      </p>
      <p>
        After launch, committers claim their liquidity position. As the pool&apos;s liquidity decays toward the end time, the position releases YES and NO tokens to its owner. It can lose value
        as prices move. Liquidity providers do not receive the swap fee: that goes to the protocol and the market creator.
      </p>

      <h2>5. Trade</h2>
      <p>
        PREDICT&apos;s pm-AMM prices YES and NO tokens. You can swap collateral for YES or NO, sell either back, or swap directly between them. Each swap that moves collateral pays a 2% fee,
        split between the protocol and the market creator. OpenCall shows the estimated output, the minimum you will accept, the fee and the price impact before you sign. Quotes expire after 15
        seconds.
      </p>
      <p>Anyone can also add liquidity to or withdraw liquidity from a live market, and redeem matched YES and NO pairs for collateral at any time.</p>

      <h2>Why PREDICT&apos;s pm-AMM</h2>
      <p>
        A community market starts small: a few dozen people, one question, a fixed end date. Each common market design struggles with that in a different way.
      </p>
      <ul>
        <li>
          <strong>Order book.</strong> Prices only exist while someone quotes both sides. A niche question rarely has a market maker, so the book is empty or the spread is wide.
        </li>
        <li>
          <strong>LMSR.</strong> Always quotes a price, but someone must fund a subsidy that is expected to be lost. On OpenCall that would be the operator, which is the cost this product
          tries to share.
        </li>
        <li>
          <strong>Constant-product AMM.</strong> Treats YES and NO like two ordinary tokens. As the end date nears and the price heads to 0 or 1, liquidity providers lose value faster and
          faster.
        </li>
        <li>
          <strong>Parimutuel pool.</strong> Easy to fund, but there is no price to trade against before resolution and no way to exit early.
        </li>
      </ul>
      <p>
        PREDICT&apos;s pm-AMM is built for outcome tokens. Its effective liquidity shrinks with the square root of the time remaining, which keeps the liquidity provider&apos;s expected loss
        rate steady instead of spiking near expiry. The commitment vault in front of it turns many small commitments into that opening liquidity, and anyone can launch it. That combination
        lets a community fund its own market without one person paying the whole subsidy. Other designs can host community markets too; this one fits the request-to-market job with the
        fewest moving parts. Prices are not guaranteed forecasts, and liquidity providers can still lose money.
      </p>

      <h2>6. Resolve and settle</h2>
      <p>
        After trading ends, the authority reviews evidence submitted by members, writes a rationale, signs a resolution message, and submits the resolve transaction. If reviewed evidence
        supports the other outcome, OpenCall requires the authority to acknowledge it first. Winning tokens then redeem for collateral, and liquidity providers claim their residual tokens.
      </p>

      <h2>How OpenCall reads the chain</h2>
      <p>
        Campaign states come from on-chain accounts, read at the moment you open the page. A campaign that does not match its signed brief is quarantined. An indexer decodes every PREDICT
        transaction on linked vaults and markets for the <Link href="/devnet/evidence">public evidence page</Link>, and labels activity from automated QA runs and from campaigns the OpenCall team runs for judges, so neither is counted as community use.
      </p>
    </Prose>
  );
}
