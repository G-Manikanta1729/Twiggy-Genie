import { expect, test } from "@playwright/test";
import {
  attachTelemetry,
  captureMilestone,
  dismissWelcomeIfVisible,
} from "../helpers/telemetry";

test.describe("Frontend Read-Only (Mobile 390x844)", () => {
  test("mobile layout renders cleanly with no horizontal overflow across core pages", async ({
    page,
  }, testInfo) => {
    const telemetry = attachTelemetry(page);

    for (const route of ["/", "/restaurants", "/restaurants/R001"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await dismissWelcomeIfVisible(page);
      await page.waitForTimeout(400);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2,
      );
      expect(overflow, `Mobile overflow on ${route}`).toBe(false);

      const safeName =
        route === "/" ? "home" : route.replaceAll("/", "_").replace(/^_/, "");
      await captureMilestone(page, testInfo, `mobile-${safeName}`);
    }

    await telemetry.attachTo(testInfo);
    expect(telemetry.pageErrors).toEqual([]);
    expect(
      telemetry.failedApiRequests.filter((r) => r.status >= 500),
    ).toEqual([]);
  });
});
