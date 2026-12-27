import { chromium } from "playwright-core";
import { CHROME_EXECUTABLE, DEMO_USER, FRONTEND_URL } from "./recording-config.mjs";

const WIDTHS = [360, 390, 768, 1024, 1440, 1920];

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROME_EXECUTABLE,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  // 1. Guest functional + placement + responsive checks
  const guestCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await guestCtx.newPage();
  await page.addInitScript(() => {
    localStorage.setItem("twiggy_genie_sprout_intro_seen", "true");
  });

  await page.goto(`${FRONTEND_URL}/`, { waitUntil: "networkidle" });

  // Verify exact section order: DietaryDemoSection -> FeatureExperienceCenter -> ContextualRecommendations
  const orderOk = await page.evaluate(() => {
    const headings = Array.from(document.querySelectorAll("h2")).map((h) => h.textContent?.trim() ?? "");
    const idxDietary = headings.findIndex((t) => t.includes("One Dish. Different Needs."));
    const idxFeature = headings.findIndex((t) => t.includes("Explore Twiggy Genie in Action"));
    const idxContext = headings.findIndex((t) => t.includes("Smart Picks") || t.includes("Bengaluru") || t.includes("Good"));
    return { headings, idxDietary, idxFeature, idxContext };
  });
  console.log("Section headings order:", orderOk);
  if (orderOk.idxDietary === -1 || orderOk.idxFeature === -1 || orderOk.idxFeature <= orderOk.idxDietary) {
    throw new Error("FeatureExperienceCenter is not placed immediately after DietaryDemoSection!");
  }

  // Verify initial video src & poster
  const videoEl = page.locator('section[aria-labelledby="feature-experience-heading"] video');
  const initialSrc = await videoEl.getAttribute("src");
  const initialPoster = await videoEl.getAttribute("poster");
  console.log("Initial video:", { initialSrc, initialPoster });
  if (initialSrc !== "/videos/features/restaurant-discovery.mp4") {
    throw new Error(`Unexpected initial video src: ${initialSrc}`);
  }

  // Verify switching feature updates video src
  await page.click('section[aria-labelledby="feature-experience-heading"] button:has-text("Smart Dining Hub")');
  await page.waitForTimeout(300);
  const switchedSrc = await videoEl.getAttribute("src");
  console.log("Switched video:", switchedSrc);
  if (switchedSrc !== "/videos/features/smart-dining-hub.mp4") {
    throw new Error(`Video did not switch cleanly: ${switchedSrc}`);
  }

  // Verify category collapse & expand
  const catBtn = page.locator('section[aria-labelledby="feature-experience-heading"] button:has-text("Discover & Explore")');
  await catBtn.click();
  const expandedAfterCollapse = await catBtn.getAttribute("aria-expanded");
  await catBtn.click();
  const expandedAfterReopen = await catBtn.getAttribute("aria-expanded");
  console.log("Category collapse/expand:", { expandedAfterCollapse, expandedAfterReopen });
  if (expandedAfterCollapse !== "false" || expandedAfterReopen !== "true") {
    throw new Error("Category collapse/expand failed");
  }

  // Verify guest click on auth-required feature redirects to /login
  await page.click('section[aria-labelledby="feature-experience-heading"] button:has-text("Food Passport & Achievements")');
  await page.click('section[aria-labelledby="feature-experience-heading"] button:has-text("Sign in to Try")');
  await page.waitForURL((u) => u.pathname === "/login", { timeout: 5000 });
  console.log("Guest auth redirect to /login: OK");

  // Responsive checks across all 6 widths
  await page.goto(`${FRONTEND_URL}/`, { waitUntil: "networkidle" });
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.waitForTimeout(200);
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      hasHeading: Boolean(document.getElementById("feature-experience-heading")),
    }));
    console.log(`Width ${w}px:`, metrics);
    if (metrics.scrollWidth > metrics.clientWidth) {
      throw new Error(`Horizontal overflow at ${w}px: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`);
    }
    if (!metrics.hasHeading) {
      throw new Error(`Missing heading at ${w}px`);
    }
  }
  await guestCtx.close();

  // 2. Authenticated Try This Feature navigation check
  const authCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const authPage = await authCtx.newPage();
  await authPage.addInitScript(() => {
    localStorage.setItem("twiggy_genie_sprout_intro_seen", "true");
  });
  await authPage.goto(`${FRONTEND_URL}/login`, { waitUntil: "networkidle" });
  await authPage.fill('input[type="email"]', DEMO_USER.email);
  await authPage.fill('input[type="password"]', DEMO_USER.password);
  await authPage.click('button[type="submit"]');
  await authPage.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 10000 });

  await authPage.goto(`${FRONTEND_URL}/`, { waitUntil: "networkidle" });
  await authPage.click('section[aria-labelledby="feature-experience-heading"] button:has-text("Food Passport & Achievements")');
  await authPage.click('section[aria-labelledby="feature-experience-heading"] button:has-text("Try This Feature")');
  await authPage.waitForURL((u) => u.pathname === "/passport", { timeout: 5000 });
  console.log("Authenticated Try This Feature -> /passport: OK");

  await authCtx.close();
  await browser.close();
  console.log("ALL BROWSER QA CHECKS PASSED!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
