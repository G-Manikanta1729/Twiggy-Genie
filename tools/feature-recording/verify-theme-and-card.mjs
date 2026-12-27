import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { CHROME_EXECUTABLE, DEMO_USER, FRONTEND_URL } from "./recording-config.mjs";

const SHOT_DIR =
  "C:\\Users\\HP\\.gemini\\antigravity\\brain\\96d8f4fe-30f5-4a14-8feb-21d8ec4e1952\\scratch\\ui-check";
const WIDTHS = [360, 390, 768, 1024, 1440, 1920];

async function main() {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME_EXECUTABLE,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--autoplay-policy=no-user-gesture-required"],
  });

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    localStorage.setItem("twiggy_genie_sprout_intro_seen", "true");
  });

  // Login using dedicated demo account so authenticated pages, Cart, Notifications & Profile work
  await page.goto(`${FRONTEND_URL}/login`, { waitUntil: "networkidle" });
  await page.fill('input[type="email"]', DEMO_USER.email);
  await page.fill('input[type="password"]', DEMO_USER.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 15000 });

  // 1. Verify initial Light Mode on Home + capture Feature Experience Center card
  await page.goto(`${FRONTEND_URL}/`, { waitUntil: "networkidle" });
  const initialTheme = await page.evaluate(() => ({
    dataset: document.documentElement.dataset.theme,
    hasDarkClass: document.documentElement.classList.contains("dark"),
  }));
  console.log("Initial theme:", initialTheme);
  if (initialTheme.dataset !== "light" || initialTheme.hasDarkClass) {
    throw new Error(`Expected initial light mode, got ${JSON.stringify(initialTheme)}`);
  }

  const fec = page.locator('section[aria-labelledby="feature-experience-heading"]');
  await fec.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOT_DIR, "fec-light-1440.png") });

  // 2. Toggle to Dark Mode & verify DOM + localStorage + screenshot
  await page.locator('button[aria-label="Switch to dark mode"]').click();
  await page.waitForTimeout(250);
  const darkState = await page.evaluate(() => ({
    dataset: document.documentElement.dataset.theme,
    hasDarkClass: document.documentElement.classList.contains("dark"),
    stored: localStorage.getItem("twiggy_genie_theme"),
    bodyBg: getComputedStyle(document.querySelector(".sprout-gradient-bg")).backgroundImage,
  }));
  console.log("Dark mode after toggle:", darkState);
  if (!darkState.hasDarkClass || darkState.stored !== "dark") {
    throw new Error(`Dark mode did not activate: ${JSON.stringify(darkState)}`);
  }

  // Refresh while in Dark Mode & verify persistence
  await page.reload({ waitUntil: "networkidle" });
  const afterDarkReload = await page.evaluate(() => ({
    dataset: document.documentElement.dataset.theme,
    hasDarkClass: document.documentElement.classList.contains("dark"),
  }));
  console.log("After reload in dark mode:", afterDarkReload);
  if (!afterDarkReload.hasDarkClass) {
    throw new Error("Dark mode did not persist after reload!");
  }

  await fec.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOT_DIR, "fec-dark-1440.png") });

  // 3. Test Feature Experience Center controls in Dark Mode
  const muteBtn = fec.locator('button[aria-label*="narration" i]').first();
  await muteBtn.click(); // unmute
  const volSlider = fec.locator('input[aria-label="Narration volume"]');
  await volSlider.fill("0.7");
  const replayBtn = fec.locator('button:has-text("Replay")');
  await replayBtn.click();
  await page.waitForTimeout(250);
  const playback = await page.evaluate(() => {
    const v = document.querySelector('section[aria-labelledby="feature-experience-heading"] video');
    const a = document.querySelector('section[aria-labelledby="feature-experience-heading"] audio');
    return { vPlaying: !v?.paused, aPlaying: !a?.paused, aVol: a?.volume };
  });
  console.log("FEC Replay + Volume + Audio check:", playback);

  // Switch feature stops old audio
  await fec.locator('button:has-text("Smart Dining Hub")').click();
  await page.waitForTimeout(250);
  const audioCount = await page.evaluate(() =>
    document.querySelectorAll('section[aria-labelledby="feature-experience-heading"] audio').length
  );
  if (audioCount !== 1) throw new Error(`Expected 1 audio element, got ${audioCount}`);

  // 4. Open overlays in Dark Mode (Profile menu, Notifications, Cart, Sprout)
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  await page.locator('button[aria-label="Account menu"]').click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOT_DIR, "navbar-dark-menu.png") });
  await page.keyboard.press("Escape");

  // Sprout dark check
  await page.locator('button[aria-label*="Sprout" i], button[title*="Sprout" i]').first().click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOT_DIR, "home-dark-sprout.png") });
  await page.locator('button[aria-label*="Close" i]').first().click().catch(() => {});

  // 5. Navigate through all major routes in Dark Mode
  const routes = [
    ["/restaurants", "discover-dark.png"],
    ["/restaurants/R001", "restaurant-detail-dark.png"],
    ["/explore", "ai-hub-dark.png"],
    ["/orders", null],
    ["/passport", "passport-dark.png"],
    ["/favorites", null],
    ["/savings", null],
    ["/profile", null],
  ];
  for (const [route, shot] of routes) {
    await page.goto(`${FRONTEND_URL}${route}`, { waitUntil: "networkidle" });
    const stillDark = await page.evaluate(() => document.documentElement.classList.contains("dark"));
    if (!stillDark) throw new Error(`Theme lost on route ${route}`);
    if (shot) {
      await page.screenshot({ path: path.join(SHOT_DIR, shot) });
    }
  }
  console.log("All 8 authenticated routes stayed in Dark Mode: OK");

  // 6. Responsive checks across all 6 widths in Dark Mode on Home (FEC card + Navbar)
  await page.goto(`${FRONTEND_URL}/`, { waitUntil: "networkidle" });
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.waitForTimeout(200);
    const m = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    console.log(`Width ${w}px:`, m);
    if (m.scrollWidth > m.clientWidth) {
      throw new Error(`Horizontal overflow at ${w}px: ${m.scrollWidth} > ${m.clientWidth}`);
    }
    if (w === 390) {
      await fec.scrollIntoViewIfNeeded();
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(SHOT_DIR, "fec-dark-390.png") });
    }
  }

  // 7. Switch back to Light Mode, refresh, verify persistence
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('button[aria-label="Switch to light mode"]').click();
  await page.waitForTimeout(200);
  await page.reload({ waitUntil: "networkidle" });
  const backToLight = await page.evaluate(() => ({
    dataset: document.documentElement.dataset.theme,
    hasDarkClass: document.documentElement.classList.contains("dark"),
    stored: localStorage.getItem("twiggy_genie_theme"),
  }));
  console.log("Back to light after reload:", backToLight);
  if (backToLight.hasDarkClass || backToLight.stored !== "light") {
    throw new Error("Light mode did not persist after reload!");
  }

  await ctx.close();
  await browser.close();
  console.log("\nALL THEME, CARD CONTROL, ROUTE & RESPONSIVE CHECKS PASSED!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
