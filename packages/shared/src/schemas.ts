// Request body schemas shared by API and web.
import { z } from "zod";
import { isBase58Key } from "./canonical";

export const RESERVED_SLUGS = [
  "app", "api", "new", "explore", "portfolio", "activity", "notifications", "settings",
  "evidence", "embed", "try", "ops", "docs", "privacy", "terms", "support", "status",
  "admin", "devnet", "mainnet", "c", "invite", "login",
];

export const walletSchema = z.string().refine(isBase58Key, "Invalid wallet address.");

export const slugSchema = z
  .string()
  .regex(/^[a-z0-9-]{3,48}$/, "Use 3 to 48 lowercase letters, numbers or hyphens.")
  .refine((v) => !v.startsWith("-") && !v.endsWith("-"), "A URL cannot start or end with a hyphen.")
  .refine((v) => !RESERVED_SLUGS.includes(v), "That URL is reserved.");

export const httpsUrlSchema = z
  .string()
  .max(500)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  }, "Use a full https:// URL.");

/** WCAG relative luminance contrast of an accent colour against the dark canvas. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const channel = (i: number) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export const CANVAS_COLOR = "#111110";

export const accentSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a six digit hex colour.")
  .refine((v) => contrastRatio(v, CANVAS_COLOR) >= 4.5, "Choose a lighter colour so text stays readable.");

export const workspaceCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    slug: slugSchema,
    description: z.string().trim().max(1000).default(""),
    accent: accentSchema.default("#D3F36C"),
    qa: z.boolean().default(false),
  })
  .strict();

export const workspaceUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    slug: slugSchema.optional(),
    description: z.string().trim().max(1000).optional(),
    accent: accentSchema.optional(),
    logoKey: z.string().max(200).nullable().optional(),
    status: z.enum(["active", "archived"]).optional(),
    version: z.number().int().nonnegative(),
  })
  .strict();

export const CATEGORIES = ["crypto", "sports", "technology", "culture", "community", "other"] as const;

export const requestFieldsSchema = z
  .object({
    question: z.string().trim().min(10).max(240),
    context: z.string().trim().max(3000).default(""),
    category: z.enum(CATEGORIES),
    sources: z.array(httpsUrlSchema).min(1).max(5),
    excerpt: z.string().trim().max(500).default(""),
    proposedYes: z.string().trim().min(10).max(1000),
    proposedNo: z.string().trim().min(10).max(1000),
    eventCutoff: z.iso.datetime(),
  })
  .strict();
export type RequestFields = z.infer<typeof requestFieldsSchema>;

export const decisionSchema = z
  .object({
    decision: z.enum(["review", "approve", "decline"]),
    reason: z.string().trim().max(1000).default(""),
    revision: z.number().int().positive(),
  })
  .strict()
  .refine((v) => v.decision !== "decline" || v.reason.length >= 3, {
    message: "Give a reason for declining.",
    path: ["reason"],
  });

export const commentSchema = z.object({ body: z.string().trim().min(1).max(2000) }).strict();

export const campaignDraftSchema = z
  .object({
    requestId: z.uuid(),
    question: z.string().trim().min(10).max(240),
    onChainName: z.string().trim().min(1).max(64),
    yesCondition: z.string().trim().max(1000),
    noCondition: z.string().trim().max(1000),
    eventCutoff: z.iso.datetime(),
    displayTimeZone: z.string().min(1).max(64),
    sources: z.array(httpsUrlSchema).max(5),
    sourcePolicy: z.string().trim().max(1000),
    postponementRule: z.string().trim().max(1000),
    authority: walletSchema,
    minTotalRaw: z.string().regex(/^[1-9]\d{0,19}$/),
    commitDurationSecs: z.number().int().positive(),
    marketDurationSecs: z.number().int().positive(),
    duplicateReason: z.string().trim().max(500).optional(),
    predecessorId: z.uuid().optional(),
  })
  .strict();
export type CampaignDraft = z.infer<typeof campaignDraftSchema>;

export const SWAP_DIRECTIONS = ["usdcToYes", "usdcToNo", "yesToUsdc", "noToUsdc", "yesToNo", "noToYes"] as const;
export type SwapDirectionName = (typeof SWAP_DIRECTIONS)[number];

export const OPERATION_ACTIONS = [
  "CREATE_VAULT", "COMMIT", "LAUNCH", "CLAIM_COMMITTER", "REFUND", "SWAP", "DEPOSIT_LP",
  "WITHDRAW_LP", "REDEEM_PAIR", "CLAIM_RESIDUALS", "RESOLVE", "CLAIM_WINNINGS",
] as const;
export type OperationAction = (typeof OPERATION_ACTIONS)[number];

export const prepareSchema = z
  .object({
    action: z.enum(OPERATION_ACTIONS),
    campaignId: z.uuid(),
    side: z.enum(["yes", "no"]).optional(),
    amountRaw: z.string().regex(/^\d{1,39}$/).optional(),
    quoteId: z.uuid().optional(),
    resolutionIntentId: z.uuid().optional(),
  })
  .strict();
export type PrepareInput = z.infer<typeof prepareSchema>;

export const quoteRequestSchema = z
  .object({
    direction: z.enum(SWAP_DIRECTIONS),
    amountRaw: z.string().regex(/^[1-9]\d{0,19}$/),
    slippageBps: z.number().int().min(10).max(500).default(100),
    wallet: walletSchema.optional(),
  })
  .strict();

export const evidenceSchema = z
  .object({
    sourceUrl: httpsUrlSchema,
    observedAt: z.iso.datetime(),
    summary: z.string().trim().min(10).max(3000),
    proposedSide: z.enum(["yes", "no"]),
    parentId: z.uuid().optional(),
  })
  .strict();

export const resolutionIntentSchema = z
  .object({
    side: z.enum(["yes", "no"]),
    rationale: z.string().trim().min(10).max(3000),
    evidenceIds: z.array(z.uuid()).max(20),
    signature: z.string().min(80).max(100),
    acknowledgedConflict: z.boolean().default(false),
  })
  .strict();

export const NOTIFICATION_EVENTS = [
  "request.submitted", "request.decided", "campaign.published", "campaign.target_met",
  "campaign.closed", "campaign.launched", "campaign.refund_available",
  "resolution.due", "resolution.confirmed",
] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];
