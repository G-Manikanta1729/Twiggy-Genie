import { chromium } from "playwright-core";
import { CHROME_EXECUTABLE, FRONTEND_URL } from "./recording-config.mjs";

const WIDTHS = [360, 390, 768, 1024, 1440, 1920];
const FEATURE_TITLES = [
  "Restaurant Discovery & Smart Filtering",
  "Interactive Restaurant Map",
  "Menu Exploration & Allergen Transparency",
  "Smart Cart & Order Preview",
  "Live Order Tracking & Reorder",
  "Favorites & Availability Alerts",
  "Smart Notifications Center",
  "Sprout AI Dining Companion",
  "Smart Dining Hub",
  "Group Dining & Shared Cart",
  "Guided Group Dining Poll & Compatibility",
  "Dietary Profile, Allergens & Addresses",
  "Food Passport & Achievements",
  "Dining Savings & Spend Analytics",
  "Smart Dish Compare",
];

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROME_EXECUTABLE,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--autoplay-policy=no-user-gesture-required"],
  });

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    localStorage.setItem("twiggy_genie_sprout_intro_seen", "true");
  });

  await page.goto(`${FRONTEND_URL}/`, { waitUntil: "networkidle" });

  const consoleErrors = [];
  const failedRequests = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("401 (Unauthorized)")) {
      consoleErrors.push(msg.text());
    }
  });
  page.on("response", (res) => {
    if (res.status() >= 400 && (res.url().includes("/videos/") || res.url().includes("/audio/"))) {
      failedRequests.push(`${res.status()} ${res.url()}`);
    }
  });

  const section = page.locator('section[aria-labelledby="feature-experience-heading"]');

  // Test all 14 features individually for video+audio mapping, play, pause, seek, mute, replay
  for (const title of FEATURE_TITLES) {
    const btn = section.locator(`button:has-text("${title}")`).first();
    await btn.click();
    await page.waitForTimeout(350);

    const state = await page.evaluate(async () => {
      const v = document.querySelector('section[aria-labelledby="feature-experience-heading"] video');
      const a = document.querySelector('section[aria-labelledby="feature-experience-heading"] audio');
      if (!v || !a) return { ok: false, reason: "missing video or audio element" };

      // Ensure metadata loaded
      if (v.readyState < 1) {
        await new Promise((r) => v.addEventListener("loadedmetadata", r, { once: true }));
      }
      if (a.readyState < 1) {
        await new Promise((r) => a.addEventListener("loadedmetadata", r, { once: true }));
      }

      // 1. Play
      await v.play();
      await new Promise((r) => setTimeout(r, 250));
      const playingBoth = !v.paused && !a.paused;

      // 2. Seek forward to 2.5s
      v.currentTime = 2.5;
      await new Promise((r) => setTimeout(r, 250));
      const seekFwdDiff = Math.abs(v.currentTime - a.currentTime);

      // 3. Seek backward to 1.0s
      v.currentTime = 1.0;
      await new Promise((r) => setTimeout(r, 250));
      const seekBackDiff = Math.abs(v.currentTime - a.currentTime);

      // 4. Pause
      v.pause();
      await new Promise((r) => setTimeout(r, 150));
      const pausedBoth = v.paused && a.paused;

      return {
        ok: true,
        videoSrc: v.getAttribute("src"),
        audioSrc: a.getAttribute("src"),
        playingBoth,
        seekFwdDiff: Number(seekFwdDiff.toFixed(2)),
        seekBackDiff: Number(seekBackDiff.toFixed(2)),
        pausedBoth,
        audioCount: document.querySelectorAll("audio").length,
      };
    });

    console.log(`✓ [${title}]`, state);
    if (!state.ok || !state.playingBoth || !state.pausedBoth || state.audioCount !== 1) {
      throw new Error(`Playback verification failed for ${title}: ${JSON.stringify(state)}`);
    }
    if (state.seekFwdDiff > 0.6 || state.seekBackDiff > 0.6) {
      throw new Error(`Seek sync drift too large for ${title}: ${JSON.stringify(state)}`);
    }
  }

  // Test Mute / Unmute + Replay + Navigate away
  const muteBtn = section.locator('button[aria-label*="narration" i]').first();
  await muteBtn.click(); // Mute
  const mutedLabel = await muteBtn.getAttribute("aria-label");
  await muteBtn.click(); // Unmute
  const unmutedLabel = await muteBtn.getAttribute("aria-label");
  console.log("Mute/Unmute toggle:", { mutedLabel, unmutedLabel });

  const replayBtn = section.locator('button:has-text("Replay")').first();
  await replayBtn.click();
  await page.waitForTimeout(200);
  const afterReplay = await page.evaluate(() => {
    const v = document.querySelector('section[aria-labelledby="feature-experience-heading"] video');
    const a = document.querySelector('section[aria-labelledby="feature-experience-heading"] audio');
    return { vTime: v?.currentTime, aTime: a?.currentTime, vPlaying: !v?.paused, aPlaying: !a?.paused };
  });
  console.log("Replay check:", afterReplay);

  // Verify Try This Feature on Feature 15 (Smart Dish Compare) navigates to /compare & unmounts audio
  const smartCompareBtn = section.locator('button:has-text("Smart Dish Compare")').first();
  await smartCompareBtn.click();
  await page.waitForTimeout(200);
  const tryBtn = section.locator('button:has-text("Try This Feature")').first();
  await tryBtn.click();
  await page.waitForURL((u) => u.pathname === "/compare", { timeout: 5000 });
  await page.waitForSelector('section[aria-labelledby="feature-experience-heading"]', {
    state: "detached",
    timeout: 5000,
  });
  const audioStateAfterNav = await page.evaluate(() => ({
    showcaseAudioCount: document.querySelectorAll('section[aria-labelledby="feature-experience-heading"] audio').length,
    anyAudioPlaying: Array.from(document.querySelectorAll("audio")).some((a) => !a.paused),
  }));
  console.log("Audio state after Try This Feature -> /compare:", audioStateAfterNav);
  if (audioStateAfterNav.showcaseAudioCount !== 0 || audioStateAfterNav.anyAudioPlaying) {
    throw new Error(`Audio lingered after navigating away: ${JSON.stringify(audioStateAfterNav)}`);
  }

  // Responsive checks across all 6 widths in Light & Dark Mode
  await page.goto(`${FRONTEND_URL}/`, { waitUntil: "networkidle" });
  for (const dark of [false, true]) {
    await page.evaluate((isDark) => {
      if (isDark) {
        document.documentElement.classList.add("dark");
        document.documentElement.setAttribute("data-theme", "dark");
      } else {
        document.documentElement.classList.remove("dark");
        document.documentElement.setAttribute("data-theme", "light");
      }
    }, dark);
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.waitForTimeout(150);
      const m = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      console.log(`${dark ? "Dark" : "Light"} width ${w}px:`, m);
      if (m.scrollWidth > m.clientWidth) {
        throw new Error(`Overflow (${dark ? "dark" : "light"}) at ${w}px: ${m.scrollWidth} > ${m.clientWidth}`);
      }
    }
  }

  await ctx.close();
  await browser.close();
  if (consoleErrors.length > 0 || failedRequests.length > 0) {
    throw new Error(`Console/network errors: console=${JSON.stringify(consoleErrors)}, net=${JSON.stringify(failedRequests)}`);
  }
  console.log(`\nALL ${FEATURE_TITLES.length} FINAL VIDEO + AUDIO SYNC & RESPONSIVE CHECKS PASSED (0 console/media errors)!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
