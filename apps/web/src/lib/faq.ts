// FAQ shared by the landing page and the docs. Every answer describes current behaviour.
export const FAQ: { q: string; a: string }[] = [
  {
    q: "What is OpenCall?",
    a: "A home for the prediction markets your community wants. Members ask YES or NO questions, moderators approve the clear ones, members commit opening liquidity, and funded campaigns launch as tradeable markets through PREDICT on Solana.",
  },
  {
    q: "Is a commitment a bet on YES or NO?",
    a: "No. A commitment funds the opening liquidity pool. The side you pick only shapes the opening price. After launch your commitment becomes a liquidity position. It releases YES and NO tokens to you as the pool winds down and can lose value. It does not earn the swap fee, which goes to the protocol and the market creator. To take a view on the outcome, you trade YES or NO tokens after launch.",
  },
  {
    q: "What if a campaign does not reach its funding target?",
    a: "It does not launch, and every committer can refund the full amount they committed from the campaign page. Network fees are not refunded. A refund also opens if the vault is funded but the launch window closes before anyone launches it.",
  },
  {
    q: "Who decides the outcome?",
    a: "The market authority named in the signed brief and stored on-chain. They resolve after trading ends, citing evidence and a written rationale that OpenCall publishes. PREDICT has no dispute process, so choose markets whose authority you trust.",
  },
  {
    q: "Can OpenCall take or freeze my funds?",
    a: "No. Funds move only through transactions your own wallet signs, between your wallet and PREDICT program accounts. OpenCall prepares transactions and checks them, but it holds no keys to your funds and cannot reverse anything.",
  },
  {
    q: "What does it cost?",
    a: "OpenCall charges nothing. Each Solana transaction pays a small network fee, and swaps that move collateral pay a 2% PREDICT fee, split between the protocol and the market creator. On devnet everything uses test tokens with no value.",
  },
  {
    q: "How can I check a campaign's rules were not changed?",
    a: "Every campaign page offers the signed brief for download. Hash it with SHA-256 after RFC 8785 canonicalisation, check the authority's Ed25519 signature, and compare the hash with the memo in the vault creation transaction on a Solana explorer.",
  },
  {
    q: "Why only devnet?",
    a: "Mainnet transactions stay disabled until OpenCall has been reviewed for real-money use. Devnet runs the same PREDICT program with test tokens, so you can try the lifecycle without using real money.",
  },
  {
    q: "Do I need a crypto wallet?",
    a: "On devnet, no. OpenCall can create a disposable test wallet in your browser and request test tokens for it. You can also connect any Solana wallet that supports the Wallet Standard.",
  },
];
