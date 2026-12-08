import { expect, test } from "@playwright/test";
import campaign from "./fixtures/collateral-campaign.json";

// Public team showcase snapshot, not a live-chain or adoption test.
const path = `/devnet/c/showcase/campaigns/${campaign.data.id}`;

for (const unavailable of ["delayed", "failed"] as const) {
  test(`collateral configuration ${unavailable}: no guessed unit or premature quote`, async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let quoteRequests = 0;
    await page.route("**/api/v1/devnet/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/config")) {
        if (unavailable === "delayed") await gate;
        return route.fulfill(unavailable === "failed"
          ? { status: 503, json: { error: { code: "unavailable", message: "Controlled config outage" } } }
          : { json: { data: { collateralSymbol: "tUSDC", writesEnabled: true, starterKit: null }, meta: {} } });
      }
      if (url.pathname.endsWith(`/campaigns/${campaign.data.id}`)) return route.fulfill({ json: campaign });
      if (url.pathname.endsWith("/quote")) quoteRequests++;
      if (url.pathname.endsWith("/history")) return route.fulfill({ json: { data: { samples: [], events: [], coverage: { gaps: 0, lastIndexedAt: null }, method: "fixture" }, meta: {} } });
      return route.fulfill({ status: 401, json: { error: { code: "unauthorized", message: "Fixture session is signed out" } } });
    });
    try {
      await page.goto(path);
      const amount = page.getByLabel(unavailable === "failed" ? "You pay (collateral (configuration unavailable))" : "You pay (…)", { exact: true }).filter({ visible: true });
      await expect(amount).toBeVisible();
      await amount.fill("1");
      await expect(page.getByRole("button", { name: "Get quote", exact: true }).filter({ visible: true })).toBeDisabled();
      await expect(page.getByText("You pay (mUSDC)", { exact: true })).toHaveCount(0);
      expect(quoteRequests).toBe(0);
      if (unavailable === "delayed") {
        release();
        await expect(page.getByLabel("You pay (tUSDC)", { exact: true }).filter({ visible: true })).toBeVisible();
        await expect(page.getByRole("button", { name: "Get quote", exact: true }).filter({ visible: true })).toBeEnabled();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    } finally {
      release();
    }
  });
}

test("only the read-only embed permits framing", async ({ request }) => {
  const embed = await request.get(`/devnet/embed/${campaign.data.id}`);
  expect(embed.headers()["x-frame-options"]).toBeUndefined();
  expect(embed.headers()["content-security-policy"]).toContain("frame-ancestors *");
  const regular = await request.get("/devnet/try");
  expect(regular.headers()["x-frame-options"]).toBe("DENY");
  expect(regular.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
});
