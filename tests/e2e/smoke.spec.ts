import { expect, test } from "@playwright/test";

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
});
