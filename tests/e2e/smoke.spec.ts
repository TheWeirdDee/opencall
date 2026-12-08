import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("landing and public navigation work without browser errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const path of ["/", "/devnet/explore", "/docs/how-it-works", "/devnet/try"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page.locator("main h1")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path).toBe(true);
    await expect(page.locator("header [role=note]")).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test("test-wallet onboarding reaches a verified session", async ({ page }) => {
  await page.goto("/devnet/try");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create test wallet", exact: true }).click();
  await expect(page.getByText("Verified.", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Connected:")).toBeVisible();
  const slug = `browser-qa-${Date.now()}-${test.info().project.name}`;
  await page.goto("/devnet/app/new");
  await page.getByLabel("Community name", { exact: true }).fill("Browser QA community");
  await page.getByLabel("Address", { exact: true }).fill(slug);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create community", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/devnet/app/${slug}$`));
  for (const section of ["", "/requests", "/campaigns", "/analytics", "/resolution", "/settings"]) {
    const response = await page.goto(`/devnet/app/${slug}${section}`);
    expect(response?.status()).toBe(200);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page.getByText("We could not load this page.", { exact: true })).toHaveCount(0);
  }
});

test("signing out ends the session and forgets the wallet", async ({ page }) => {
  await page.goto("/devnet/try");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create test wallet", exact: true }).click();
  await expect(page.getByText("Verified.", { exact: true })).toBeVisible({ timeout: 30_000 });
  // A signed-in header must still fit a phone screen, or its menu button ends up off-screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if ((page.viewportSize()?.width ?? 1280) < 640) {
    await page.getByRole("button", { name: "Menu" }).click();
  }
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("button", { name: "Connect wallet", exact: true })).toBeVisible();
  const me = await page.request.get("/api/v1/devnet/me");
  expect(me.status()).toBe(401);
  // The test wallet's key stays in this browser, so the same wallet can be used again.
  await page.reload();
  await expect(page.getByRole("button", { name: "Use my test wallet", exact: true })).toBeVisible();
});

test("public pages meet automated accessibility checks", async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const path of ["/", "/devnet/explore", "/devnet/try", "/docs/how-it-works"]) {
    await page.goto(path);
    await expect(page.locator("main h1")).toBeVisible();
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(result.violations, path).toEqual([]);
  }
});

test("community outages display errors and retry without claiming the lists are empty", async ({ page }) => {
  await page.route("**/api/v1/devnet/workspaces/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/campaigns") || path.endsWith("/requests")) {
      return route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "Temporarily unavailable", retryable: true } } });
    }
    return route.fulfill({ json: { data: {
      id: "11111111-1111-4111-8111-111111111111", slug: "audit-mock", name: "Test community", accent: "#D3F36C",
      status: "active", version: 1, role: null, following: false, stats: { requests: 4, campaigns: 2, launched: 1, followers: 0 },
    }, meta: {} } });
  });
  await page.goto("/devnet/c/audit-mock");
  await expect(page.getByText("Temporarily unavailable", { exact: true })).toHaveCount(2, { timeout: 15_000 });
  await expect(page.getByText("No published campaigns yet.", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try again", exact: true })).toHaveCount(2);
});

test("documentation and account routes render", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const path of [
    "/docs", "/docs/getting-started", "/docs/operators", "/docs/members", "/docs/faq", "/docs/verify", "/docs/risks",
    "/privacy", "/terms", "/support", "/status", "/devnet/app", "/devnet/app/new", "/devnet/portfolio",
    "/devnet/activity", "/devnet/settings", "/devnet/notifications", "/devnet/invite", "/devnet/ops", "/devnet/evidence",
  ]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page.locator("main")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path).toBe(true);
  }
  expect(errors).toEqual([]);
});

test("published campaigns, requests, community and embeds render", async ({ page, request }) => {
  test.setTimeout(120_000);
  const response = await request.get("/api/v1/devnet/campaigns?limit=1");
  expect(response.ok()).toBe(true);
  const { data } = await response.json();
  test.skip(!data.length, "Create a devnet campaign with test:devnet to verify published pages.");
  const campaign = (await (await request.get(`/api/v1/devnet/campaigns/${data[0].id}`)).json()).data;
  const paths = [
    `/devnet/c/${campaign.workspaceSlug}`, `/devnet/c/${campaign.workspaceSlug}/requests/${campaign.requestId}`,
    `/devnet/c/${campaign.workspaceSlug}/requests/new`, `/devnet/c/${campaign.workspaceSlug}/campaigns/${campaign.id}`,
    `/devnet/embed/${campaign.id}`,
  ];
  for (const path of paths) {
    expect((await page.goto(path))?.status(), path).toBe(200);
    await expect(page.locator("main h1")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path).toBe(true);
  }
});
