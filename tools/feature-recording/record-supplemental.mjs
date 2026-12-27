import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import { chromium } from "playwright-core";
import {
  BACKEND_URL,
  CHROME_EXECUTABLE,
  DEMO_GUEST,
  DEMO_USER,
  FRONTEND_URL,
  ROOT_DIR,
  VIEWPORT,
} from "./recording-config.mjs";

const execFileAsync = promisify(execFile);

const SUPP_DIR = path.join(ROOT_DIR, "tools/feature-recording/supplemental-clips");
const RAW_SUPP_DIR = path.join(ROOT_DIR, "tools/feature-recording/.raw-supp");

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

async function apiRequest(urlPath, { method = "GET", body, cookie } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${BACKEND_URL}${urlPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  const rawCookie = setCookie.map((c) => c.split(";")[0]).join("; ");
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json, rawCookie };
}

async function setupDemoState() {
  let auth = await apiRequest("/api/auth/login", {
    method: "POST",
    body: { email: DEMO_USER.email, password: DEMO_USER.password },
  });
  if (!auth.ok) {
    auth = await apiRequest("/api/auth/register", {
      method: "POST",
      body: DEMO_USER,
    });
  }
  const cookie = auth.rawCookie;

  // Ensure profile defaults
  await apiRequest("/api/profile", {
    method: "PATCH",
    cookie,
    body: {
      city: DEMO_USER.city,
      diet: DEMO_USER.diet,
      allergens: DEMO_USER.allergens,
      budget: DEMO_USER.budget,
    },
  });

  // Ensure 1 safe placed order exists for cancellation / tracking
  const profile = await apiRequest("/api/profile", { cookie });
  const addressId = profile.json?.addresses?.[0]?.id;
  const menuRes = await apiRequest(
    "/api/restaurants/R001/menu?respectProfile=true&onlySafe=true",
    { cookie },
  );
  const safeDishes = (menuRes.json?.items ?? menuRes.json?.dishes ?? []).filter(
    (d) => d.vegType === "veg",
  );

  // Create a fresh disposable demo order so Cancel Order is available in order-tracking-part2
  let freshOrderId = null;
  if (addressId && safeDishes[0]) {
    await apiRequest("/api/cart", { method: "DELETE", cookie });
    await apiRequest("/api/cart/items", {
      method: "POST",
      cookie,
      body: { dishId: safeDishes[0].id, quantity: 1 },
    });
    const prev = await apiRequest("/api/orders/preview", {
      method: "POST",
      cookie,
      body: { addressId },
    });
    const cid = prev.json?.preview?.confirmationId;
    if (cid) {
      const ord = await apiRequest("/api/orders", {
        method: "POST",
        cookie,
        body: { confirmationId: cid },
      });
      freshOrderId = ord.json?.order?.id ?? null;
    }
    await apiRequest("/api/cart", { method: "DELETE", cookie });
  }

  // Ensure R001 and its first dish are favorited for favorites-part2
  await apiRequest("/api/favorites/restaurants/R001", { method: "POST", cookie });
  if (safeDishes[0]) {
    await apiRequest(`/api/favorites/dishes/${safeDishes[0].id}`, {
      method: "POST",
      cookie,
    });
  }

  return { cookie, addressId, safeDish: safeDishes[0], freshOrderId };
}

async function getStorageState(browser) {
  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    localStorage.setItem("twiggy_genie_sprout_intro_seen", "true");
  });
  await page.goto(`${FRONTEND_URL}/login`, { waitUntil: "networkidle" });
  await page.fill('input[type="email"]', DEMO_USER.email);
  await page.fill('input[type="password"]', DEMO_USER.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 15000 });
  await page.waitForTimeout(400);
  const state = await ctx.storageState();
  await ctx.close();
  return state;
}

async function transcodeSupp(rawWebm, outMp4) {
  await execFileAsync(ffmpegPath, [
    "-y",
    "-ss",
    "00:00:01",
    "-i",
    rawWebm,
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "24",
    "-pix_fmt",
    "yuv420p",
    "-r",
    "30",
    "-movflags",
    "+faststart",
    "-an",
    outMp4,
  ]);
}

async function smoothScroll(page, y, steps = 8) {
  const delta = y / steps;
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, delta);
    await page.waitForTimeout(140);
  }
}

async function recordClip(browser, storageState, name, fn, { authenticated = true } = {}) {
  const outMp4 = path.join(SUPP_DIR, `${name}.mp4`);
  if (fs.existsSync(outMp4) && fs.statSync(outMp4).size > 10_000) {
    console.log(`\n↷ Skipping existing [${name}]`);
    return;
  }
  console.log(`\n▶ Recording supplemental [${name}]...`);
  const ctx = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    ...(authenticated && storageState ? { storageState } : {}),
    recordVideo: { dir: RAW_SUPP_DIR, size: VIEWPORT },
  });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    localStorage.setItem("twiggy_genie_sprout_intro_seen", "true");
  });

  try {
    await fn(page, ctx);
    await page.waitForTimeout(800);
  } finally {
    const v = page.video();
    await ctx.close();
    const rawPath = await v?.path();
    if (!rawPath || !fs.existsSync(rawPath)) {
      throw new Error(`Missing raw video for ${name}`);
    }
    await transcodeSupp(rawPath, outMp4);
  }
  const kb = Math.round(fs.statSync(outMp4).size / 1024);
  console.log(`  ✓ Saved ${name}.mp4 (${kb} KB)`);
}

async function main() {
  ensureDir(SUPP_DIR);
  ensureDir(RAW_SUPP_DIR);

  const setup = await setupDemoState();
  const browser = await chromium.launch({
    executablePath: CHROME_EXECUTABLE,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const storageState = await getStorageState(browser);

  // 1. restaurant-discovery-part2
  await recordClip(browser, storageState, "restaurant-discovery-part2", async (page) => {
    await page.goto(`${FRONTEND_URL}/restaurants`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    const selects = page.locator("select");
    if ((await selects.count()) >= 3) {
      await selects.nth(0).selectOption("Bengaluru");
      await page.waitForTimeout(1800);
      await selects.nth(1).selectOption("South Indian");
      await page.waitForTimeout(1800);
      await selects.nth(2).selectOption("rating_desc");
      await page.waitForTimeout(1200);
    }
    const openCheckbox = page.locator('label:has-text("Open now only") input[type="checkbox"]').first();
    if (await openCheckbox.isVisible().catch(() => false)) {
      await openCheckbox.check();
      await page.waitForTimeout(1600);
    }
    await smoothScroll(page, 380);
    await page.waitForTimeout(3000);
    const card = page.locator('a[href^="/restaurants/"]').first();
    if (await card.isVisible()) {
      await card.click();
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(4500);
    }
  });

  // 2. restaurant-map-intro
  await recordClip(browser, storageState, "restaurant-map-intro", async (page) => {
    await page.goto(`${FRONTEND_URL}/restaurants`, { waitUntil: "networkidle" });
    await page.waitForTimeout(2500);
    const mapBtn = page.locator('button:has-text("Map")').first();
    await mapBtn.click();
    await page.waitForTimeout(4500);
  });

  // 3. restaurant-map-part2
  await recordClip(browser, storageState, "restaurant-map-part2", async (page) => {
    await page.goto(`${FRONTEND_URL}/restaurants?view=map`, { waitUntil: "networkidle" });
    await page.waitForTimeout(2000);
    const pins = page.locator('button[aria-label*="Select" i], button[title*="rating" i]');
    if ((await pins.count()) > 1) {
      await pins.nth(1).click();
      await page.waitForTimeout(4500);
    }
    const viewMenu = page.locator('a:has-text("View Menu"), a:has-text("Open Menu")').first();
    if (await viewMenu.isVisible().catch(() => false)) {
      await viewMenu.click();
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(5500);
    }
  });

  // 4. restaurant-details-part2
  await recordClip(browser, storageState, "restaurant-details-part2", async (page) => {
    await page.goto(`${FRONTEND_URL}/restaurants/R001`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await smoothScroll(page, 340);
    const jainCb = page.locator('label:has-text("Jain-friendly") input[type="checkbox"]').first();
    if (await jainCb.isVisible().catch(() => false)) {
      await jainCb.check();
      await page.waitForTimeout(2500);
      await jainCb.uncheck();
      await page.waitForTimeout(1500);
    }
    const hideCb = page.locator('label:has-text("Hide dishes blocked") input[type="checkbox"]').first();
    if (await hideCb.isVisible().catch(() => false)) {
      await hideCb.check();
      await page.waitForTimeout(2500);
    }
    await smoothScroll(page, 240);
    await page.waitForTimeout(3000);
    const transpBtn = page.locator('button:has-text("Allergen transparency"), summary:has-text("Allergen transparency")').first();
    if (await transpBtn.isVisible().catch(() => false)) {
      await transpBtn.click();
      await page.waitForTimeout(7500);
    }
  });

  // 5. cart-ordering-part2
  await recordClip(browser, storageState, "cart-ordering-part2", async (page) => {
    await page.goto(`${FRONTEND_URL}/restaurants/R001`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1000);
    await smoothScroll(page, 340);
    const addBtn = page.locator('button:has-text("Add")').first();
    if (await addBtn.isVisible()) {
      await addBtn.click();
      await page.waitForTimeout(1200);
    }
    await page.locator('header button:has-text("Cart")').first().click();
    await page.waitForTimeout(1800);
    const previewBtn = page.locator('button:has-text("Preview Order")').first();
    if (await previewBtn.isVisible().catch(() => false)) {
      await previewBtn.click();
      await page.waitForTimeout(4500);
    }
    // Increase quantity multiple times to demonstrate >₹2,000 high-value approval guard (without placing!)
    const plusBtn = page.locator('aside button[aria-label*="Increase" i], div[role="dialog"] button:has-text("+")').first();
    for (let i = 0; i < 6; i++) {
      if (await plusBtn.isVisible().catch(() => false)) {
        await plusBtn.click();
        await page.waitForTimeout(500);
      }
    }
    if (await previewBtn.isVisible().catch(() => false)) {
      await previewBtn.click();
      await page.waitForTimeout(6500);
    }
  });

  // 6. order-tracking-part2
  await recordClip(browser, storageState, "order-tracking-part2", async (page) => {
    await page.goto(`${FRONTEND_URL}/orders`, { waitUntil: "networkidle" });
    await page.waitForTimeout(2000);
    const cancelBtn = page.locator('button:has-text("Cancel Order")').first();
    if (await cancelBtn.isVisible().catch(() => false)) {
      await cancelBtn.click();
      await page.waitForTimeout(3500);
    }
    await smoothScroll(page, 350);
    await page.waitForTimeout(4500);
    const reorderBtn = page.locator('button:has-text("Reorder")').first();
    if (await reorderBtn.isVisible().catch(() => false)) {
      await reorderBtn.click();
      await page.waitForTimeout(6000);
    }
  });

  // 7. favorites-part2
  await recordClip(browser, storageState, "favorites-part2", async (page) => {
    await page.goto(`${FRONTEND_URL}/favorites`, { waitUntil: "networkidle" });
    await page.waitForTimeout(2500);
    await smoothScroll(page, 280);
    await page.waitForTimeout(3500);
    const addDishBtn = page.locator('button:has-text("Add")').first();
    if (await addDishBtn.isVisible().catch(() => false)) {
      await addDishBtn.click();
      await page.waitForTimeout(5500);
    }
    await smoothScroll(page, 220);
    await page.waitForTimeout(4500);
  });

  // 8. notifications-part1 & 9. notifications-part2
  await recordClip(browser, storageState, "notifications-part1", async (page) => {
    await page.goto(`${FRONTEND_URL}/orders`, { waitUntil: "networkidle" });
    await page.waitForTimeout(2000);
    // User clicks page to unlock notification audio
    await page.mouse.click(200, 200);
    await page.waitForTimeout(2000);
    // Trigger safe test order notification via API while page is open
    if (setup.addressId && setup.safeDish) {
      await apiRequest("/api/cart", { method: "DELETE", cookie: setup.cookie });
      await apiRequest("/api/cart/items", {
        method: "POST",
        cookie: setup.cookie,
        body: { dishId: setup.safeDish.id, quantity: 1 },
      });
      const prev = await apiRequest("/api/orders/preview", {
        method: "POST",
        cookie: setup.cookie,
        body: { addressId: setup.addressId },
      });
      const cid = prev.json?.preview?.confirmationId;
      if (cid) {
        await apiRequest("/api/orders", {
          method: "POST",
          cookie: setup.cookie,
          body: { confirmationId: cid },
        });
      }
      await apiRequest("/api/cart", { method: "DELETE", cookie: setup.cookie });
    }
    await page.waitForTimeout(8000);
  });

  await recordClip(browser, storageState, "notifications-part2", async (page) => {
    await page.goto(`${FRONTEND_URL}/orders`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    // Dismiss any active toast so it doesn't cover the dropdown's Mark all read button
    const toastClose = page.locator('div[aria-label="New notifications"] button').first();
    if (await toastClose.isVisible().catch(() => false)) {
      await toastClose.click();
      await page.waitForTimeout(400);
    }
    const bellBtn = page.locator('button[aria-label*="notification" i], header button:has(svg.lucide-bell)').first();
    await bellBtn.click();
    await page.waitForTimeout(3500);
    const markAll = page.locator('button:has-text("Mark all read")').first();
    if (await markAll.isVisible().catch(() => false)) {
      await markAll.click({ force: true });
      await page.waitForTimeout(4500);
    }
  });

  // 10. sprout-ai-part2
  await recordClip(browser, storageState, "sprout-ai-part2", async (page) => {
    await page.goto(`${FRONTEND_URL}/`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1000);
    await page.locator('button[aria-label*="Sprout" i], button[title*="Sprout" i]').first().click();
    await page.waitForTimeout(1200);
    const input = page.locator('input[placeholder*="Ask Sprout" i], textarea[placeholder*="Ask Sprout" i]').first();
    const waitEnabled = () =>
      page
        .waitForFunction(
          () => {
            const el = document.querySelector('input[placeholder*="Ask Sprout" i], textarea[placeholder*="Ask Sprout" i]');
            return el && !el.hasAttribute("disabled");
          },
          { timeout: 20000 },
        )
        .catch(() => false);

    await waitEnabled();
    await input.fill("Find vegetarian dishes under 300 in Bengaluru");
    await input.press("Enter");
    await page.waitForTimeout(1000);
    if (await waitEnabled()) {
      await page.waitForTimeout(1500);
      await input.fill("Add the first dish to my cart");
      await input.press("Enter");
      await page.waitForTimeout(1000);
      await waitEnabled();
      await page.waitForTimeout(1500);
      await input.fill("Open my orders");
      await input.press("Enter");
      await page.waitForTimeout(1000);
      await waitEnabled();
      await page.waitForTimeout(1500);
    }
    const histBtn = page.locator('button[title*="History" i], button[aria-label*="History" i]').first();
    if (await histBtn.isVisible().catch(() => false)) {
      await histBtn.click();
      await page.waitForTimeout(2000);
    }
    const newBtn = page.locator('button[title*="New" i], button[aria-label*="New" i]').first();
    if (await newBtn.isVisible().catch(() => false)) {
      await newBtn.click();
      await page.waitForTimeout(2000);
    }
  });

  // 11. smart-dining-hub-meal-actions & 12. smart-dining-hub-part2
  await recordClip(browser, storageState, "smart-dining-hub-meal-actions", async (page) => {
    await page.goto(`${FRONTEND_URL}/explore`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1000);
    const budgetInput = page.locator('input[type="number"]').first();
    if (await budgetInput.isVisible().catch(() => false)) {
      await budgetInput.fill("500");
      await page.waitForTimeout(600);
    }
    await page.locator('button:has-text("Generate Meal Plan")').first().click();
    await page.waitForTimeout(2500);
    const swapBtn = page.locator('button:has-text("Cheaper option")').first();
    if (await swapBtn.isVisible().catch(() => false)) {
      await swapBtn.click();
      await page.waitForTimeout(1500);
    }
    const addCartBtn = page.locator('button:has-text("Add to cart")').first();
    if (await addCartBtn.isVisible().catch(() => false)) {
      await addCartBtn.click();
      await page.waitForTimeout(1800);
    }
  });

  await recordClip(browser, storageState, "smart-dining-hub-part2", async (page) => {
    await page.goto(`${FRONTEND_URL}/explore`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1000);
    await page.locator('button:has-text("Fridge-to-Food")').first().click();
    await page.waitForTimeout(1200);
    const paneer = page.locator('button:has-text("paneer")').first();
    if (await paneer.isVisible().catch(() => false)) await paneer.click();
    await page.locator('button:has-text("Find Matching Dishes")').first().click();
    await page.waitForTimeout(3500);

    await page.locator('button:has-text("Food Moods")').first().click();
    await page.waitForTimeout(1200);
    const moodBtn = page.locator('button:has-text("Comfort"), button:has-text("Spicy")').first();
    if (await moodBtn.isVisible().catch(() => false)) {
      await moodBtn.click();
      await page.waitForTimeout(3500);
    }

    await page.locator('button:has-text("Decision Arena")').first().click();
    await page.waitForTimeout(1200);
    const compareBtn = page.locator('button:has-text("Compare")').first();
    if (await compareBtn.isVisible().catch(() => false)) {
      await compareBtn.click();
      await page.waitForTimeout(4500);
    }

    await page.locator('button:has-text("Budget Optimizer")').first().click();
    await page.waitForTimeout(1200);
    const optBtn = page.locator('button:has-text("Optimize")').first();
    if (await optBtn.isVisible().catch(() => false)) {
      await optBtn.click();
      await page.waitForTimeout(4500);
    }
  });

  // 13. group-dining-guest & 14. group-dining-preview (two real contexts!)
  let sharedGroupUrl = "";
  const orgCtx = await browser.newContext({ viewport: VIEWPORT, storageState });
  const orgPage = await orgCtx.newPage();
  await orgPage.addInitScript(() => {
    localStorage.setItem("twiggy_genie_sprout_intro_seen", "true");
  });
  await orgPage.goto(`${FRONTEND_URL}/restaurants/R001`, { waitUntil: "networkidle" });
  await orgPage.locator('button:has-text("Start Group Order")').first().click();
  await orgPage.waitForURL((u) => u.pathname.startsWith("/group/"), { timeout: 15000 });
  sharedGroupUrl = orgPage.url();
  const orgAdd = orgPage.locator('button:has-text("Add")').first();
  if (await orgAdd.isVisible().catch(() => false)) {
    await orgAdd.click();
    await orgPage.waitForTimeout(1000);
  }
  await orgCtx.close();

  await recordClip(
    browser,
    null,
    "group-dining-guest",
    async (page) => {
      await page.goto(sharedGroupUrl, { waitUntil: "networkidle" });
      await page.waitForTimeout(1200);
      const nameInput = page.locator('input[placeholder*="name" i]').first();
      if (await nameInput.isVisible().catch(() => false)) {
        await nameInput.fill(DEMO_GUEST.name);
        await page.locator('button:has-text("Join")').first().click();
        await page.waitForTimeout(1800);
      }
      const addBtns = page.locator('button:has-text("Add")');
      if ((await addBtns.count()) > 1) {
        await addBtns.nth(1).click();
        await page.waitForTimeout(2000);
      } else if ((await addBtns.count()) > 0) {
        await addBtns.first().click();
        await page.waitForTimeout(2000);
      }
      await smoothScroll(page, 380);
      await page.waitForTimeout(4500);
    },
    { authenticated: false },
  );

  await recordClip(browser, storageState, "group-dining-preview", async (page) => {
    await page.goto(sharedGroupUrl, { waitUntil: "networkidle" });
    await page.waitForTimeout(2000);
    await smoothScroll(page, 400);
    await page.waitForTimeout(3500);
    const lockBtn = page.locator('button:has-text("Lock")').first();
    if (await lockBtn.isVisible().catch(() => false)) {
      await lockBtn.click();
      await page.waitForTimeout(3000);
    }
    const checkoutBtn = page.locator('button:has-text("Checkout"), button:has-text("Preview")').first();
    if (await checkoutBtn.isVisible().catch(() => false)) {
      await checkoutBtn.click();
      await page.waitForTimeout(4500);
    }
  });

  // 15. guided-group-poll-stages
  await recordClip(browser, storageState, "guided-group-poll-stages", async (page) => {
    await page.goto(sharedGroupUrl, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await smoothScroll(page, 260);
    const stageLabels = [
      "2. Preferences",
      "3. Discover Dishes",
      "4. My Selections",
      "5. Group Analysis",
      "6. Final Decision",
      "7. Shared Cart",
    ];
    for (const label of stageLabels) {
      const tabBtn = page.locator(`button:has-text("${label}")`).first();
      if (await tabBtn.isVisible().catch(() => false)) {
        await tabBtn.click();
        await page.waitForTimeout(3500);
      }
    }
  });

  // 16. profile-preferences-part2
  await recordClip(browser, storageState, "profile-preferences-part2", async (page) => {
    await page.goto(`${FRONTEND_URL}/profile`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    const citySel = page.locator("select").first();
    if (await citySel.isVisible().catch(() => false)) {
      await citySel.selectOption("Mumbai");
      await page.waitForTimeout(1000);
      await citySel.selectOption("Bengaluru");
      await page.waitForTimeout(1000);
    }
    const budgetIn = page.locator('input[type="number"]').first();
    if (await budgetIn.isVisible().catch(() => false)) {
      await budgetIn.fill("900");
      await page.waitForTimeout(1000);
    }
    const jainCard = page.locator('button:has-text("Jain")').first();
    if (await jainCard.isVisible().catch(() => false)) {
      await jainCard.click();
      await page.waitForTimeout(1200);
    }
    const saveBtn = page.locator('button:has-text("Save Preferences")').first();
    if (await saveBtn.isVisible().catch(() => false)) {
      await saveBtn.click();
      await page.waitForTimeout(2500);
    }
    const addAddr = page.locator('button:has-text("Add address")').first();
    if (await addAddr.isVisible().catch(() => false)) {
      await addAddr.click();
      await page.waitForTimeout(3500);
    }
  });

  // 17. food-passport-part2
  await recordClip(browser, storageState, "food-passport-part2", async (page) => {
    await page.goto(`${FRONTEND_URL}/passport`, { waitUntil: "networkidle" });
    await page.waitForTimeout(3500);
    await smoothScroll(page, 260, 10);
    await page.waitForTimeout(4500);
    await smoothScroll(page, 260, 10);
    await page.waitForTimeout(4500);
  });

  // 18. savings-analytics-part2
  await recordClip(browser, storageState, "savings-analytics-part2", async (page) => {
    await page.goto(`${FRONTEND_URL}/savings`, { waitUntil: "networkidle" });
    await page.waitForTimeout(3500);
    await smoothScroll(page, 260, 10);
    await page.waitForTimeout(4500);
    await smoothScroll(page, 260, 10);
    await page.waitForTimeout(4500);
  });

  // Restore demo user defaults cleanly
  await apiRequest("/api/profile", {
    method: "PATCH",
    cookie: setup.cookie,
    body: {
      city: DEMO_USER.city,
      diet: DEMO_USER.diet,
      allergens: DEMO_USER.allergens,
      budget: DEMO_USER.budget,
    },
  });

  await browser.close();
  fs.rmSync(RAW_SUPP_DIR, { recursive: true, force: true });
  console.log("\nAll 18 supplemental clips recorded!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
