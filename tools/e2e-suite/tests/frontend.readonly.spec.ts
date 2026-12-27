import { expect, test } from "@playwright/test";
import {
  attachTelemetry,
  captureMilestone,
  dismissWelcomeIfVisible,
} from "../helpers/telemetry";

test.describe("Frontend Read-Only (Desktop 1280x800)", () => {
  test("homepage loads cleanly without JS errors or horizontal overflow", async ({
    page,
  }, testInfo) => {
    const telemetry = attachTelemetry(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await dismissWelcomeIfVisible(page);
    await expect(page.locator("nav").first()).toBeVisible();
    await expect(page.getByText("Twiggy Genie").first()).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2,
    );
    expect(overflow, "Homepage should not overflow horizontally").toBe(false);

    await captureMilestone(page, testInfo, "01-homepage-desktop");
    await telemetry.attachTo(testInfo);

    const unexpectedErrors = telemetry.consoleErrors.filter(
      (e) => !e.includes("401"),
    );
    expect(telemetry.pageErrors).toEqual([]);
    expect(unexpectedErrors).toEqual([]);
  });

  test("restaurant discovery and filters work against backend", async ({
    page,
  }, testInfo) => {
    const telemetry = attachTelemetry(page);
    await page.goto("/restaurants", { waitUntil: "domcontentloaded" });
    await dismissWelcomeIfVisible(page);

    const citySelect = page.locator('select[aria-label="Filter by city"]');
    const cuisineSelect = page.locator('select[aria-label="Filter by cuisine"]');
    const sortSelect = page.locator('select[aria-label="Sort restaurants"]');
    const searchInput = page.locator('input[aria-label="Search restaurants"]');

    await expect(citySelect).toBeVisible();
    await expect(page.locator('a[href^="/restaurants/R"]').first()).toBeVisible();
    await captureMilestone(page, testInfo, "02-restaurants-initial");

    await citySelect.selectOption("Bengaluru");
    await sortSelect.selectOption("rating_desc");
    await searchInput.fill("Chaat");
    await page.waitForTimeout(800);
    await expect(page.locator('a[href^="/restaurants/R"]').first()).toBeVisible();
    await captureMilestone(page, testInfo, "03-restaurants-filtered");

    // Verify cuisine filter renders valid options
    const cuisineCount = await cuisineSelect.locator("option").count();
    expect(cuisineCount).toBeGreaterThan(1);

    await telemetry.attachTo(testInfo);
    expect(telemetry.pageErrors).toEqual([]);
    expect(
      telemetry.failedApiRequests.filter((r) => r.status >= 500),
    ).toEqual([]);
  });

  test("restaurant detail and menu load with allergen transparency", async ({
    page,
  }, testInfo) => {
    const telemetry = attachTelemetry(page);
    await page.goto("/restaurants/R001", { waitUntil: "domcontentloaded" });
    await dismissWelcomeIfVisible(page);

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const toggleBtn = page
      .locator('button:has-text("Allergen transparency")')
      .first();
    if (await toggleBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await toggleBtn.click();
      await expect(page.getByText("Smart Allergen Transparency").first()).toBeVisible();
    }

    await captureMilestone(page, testInfo, "04-restaurant-menu-desktop");
    await telemetry.attachTo(testInfo);
    expect(telemetry.pageErrors).toEqual([]);
    expect(
      telemetry.failedApiRequests.filter((r) => r.status >= 500),
    ).toEqual([]);
  });

  test("login and registration forms render and validate empty submissions", async ({
    page,
  }, testInfo) => {
    const telemetry = attachTelemetry(page);
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await dismissWelcomeIfVisible(page);

    await expect(page.locator("#login-email")).toBeVisible();
    await expect(page.locator("#login-password")).toBeVisible();
    await page.locator('button[type="submit"]').click();
    await expect(
      page.getByText(/Please enter both your email/i),
    ).toBeVisible();
    await captureMilestone(page, testInfo, "05-login-validation");

    await page.goto("/register", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#reg-name")).toBeVisible();
    await expect(page.locator("#reg-email")).toBeVisible();
    await expect(page.locator("#reg-password")).toBeVisible();
    await expect(page.locator("#reg-city")).toBeVisible();
    await expect(page.locator("#reg-budget")).toBeVisible();
    await captureMilestone(page, testInfo, "06-register-form");

    await telemetry.attachTo(testInfo);
    expect(telemetry.pageErrors).toEqual([]);
  });

  test("protected routes redirect unauthenticated users to /login", async ({
    page,
  }, testInfo) => {
    const telemetry = attachTelemetry(page);
    for (const route of ["/orders", "/profile", "/favorites", "/passport"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await dismissWelcomeIfVisible(page);
      await expect(page).toHaveURL(/\/login/);
    }
    await captureMilestone(page, testInfo, "07-protected-redirect");
    await telemetry.attachTo(testInfo);
    expect(telemetry.pageErrors).toEqual([]);
  });
});
