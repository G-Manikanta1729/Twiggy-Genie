import type { Page, TestInfo } from "@playwright/test";
import { sanitizeText } from "./env";

export interface PageTelemetry {
  consoleErrors: string[];
  pageErrors: string[];
  failedApiRequests: Array<{ method: string; url: string; status: number }>;
  attachTo: (testInfo: TestInfo, label?: string) => Promise<void>;
}

export function attachTelemetry(page: Page): PageTelemetry {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedApiRequests: Array<{ method: string; url: string; status: number }> = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(sanitizeText(msg.text()));
    }
  });

  page.on("pageerror", (err) => {
    pageErrors.push(sanitizeText(String(err)));
  });

  page.on("response", (res) => {
    if (res.status() >= 400 && res.url().includes("/api/")) {
      failedApiRequests.push({
        method: res.request().method(),
        url: sanitizeText(res.url().split("?")[0] ?? res.url()),
        status: res.status(),
      });
    }
  });

  return {
    consoleErrors,
    pageErrors,
    failedApiRequests,
    async attachTo(testInfo: TestInfo, label = "telemetry") {
      await testInfo.attach(`${label}.json`, {
        body: JSON.stringify(
          {
            consoleErrors,
            pageErrors,
            failedApiRequests,
          },
          null,
          2,
        ),
        contentType: "application/json",
      });
    },
  };
}

export async function dismissWelcomeIfVisible(page: Page): Promise<void> {
  const skipBtn = page.locator('button:has-text("Skip intro")').first();
  if (await skipBtn.isVisible({ timeout: 2500 }).catch(() => false)) {
    await skipBtn.click();
  }
}

export async function captureMilestone(
  page: Page,
  testInfo: TestInfo,
  name: string,
): Promise<void> {
  const buffer = await page.screenshot({ fullPage: false });
  await testInfo.attach(name, { body: buffer, contentType: "image/png" });
}
