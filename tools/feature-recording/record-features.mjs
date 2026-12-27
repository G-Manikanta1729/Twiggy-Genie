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
  MANIFEST_PATH,
  POSTERS_DIR,
  RAW_VIDEOS_DIR,
  VIDEOS_DIR,
  VIEWPORT,
} from "./recording-config.mjs";

const execFileAsync = promisify(execFile);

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

async function ensureDemoAccountAndData() {
  // 1. Register or login demo user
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
  if (!auth.ok || !auth.rawCookie) {
    throw new Error(
      `Failed to authenticate demo user (${auth.status}): ${JSON.stringify(auth.json)}`,
    );
  }
  const cookie = auth.rawCookie;

  // 2. Ensure at least one delivery address
  const profile = await apiRequest("/api/profile", { cookie });
  let addressId = profile.json?.addresses?.[0]?.id;
  if (!addressId) {
    const addrRes = await apiRequest("/api/profile/addresses", {
      method: "POST",
      cookie,
      body: {
        label: "Demo Home",
        line1: "42 Indiranagar 100ft Rd",
        area: "Indiranagar",
        city: "Bengaluru",
        pincode: "560038",
        lat: 12.9784,
        lng: 77.6408,
        isDefault: true,
      },
    });
    addressId = addrRes.json?.address?.id;
  }

  // 3. Find a real open restaurant in Bengaluru with safe veg dishes
  const restList = await apiRequest(
    "/api/restaurants?city=Bengaluru&onlyOpen=true&limit=10",
    { cookie },
  );
  const restaurants = restList.json?.items ?? restList.json?.restaurants ?? [];
  if (restaurants.length === 0) {
    throw new Error("No open Bengaluru restaurants found in dataset.");
  }

  let sampleRestaurant = restaurants[0];
  let sampleDishes = [];
  for (const r of restaurants) {
    const menuRes = await apiRequest(
      `/api/restaurants/${encodeURIComponent(r.id)}/menu?respectProfile=true&onlySafe=true`,
      { cookie },
    );
    const dishes = (menuRes.json?.dishes ?? menuRes.json?.items ?? []).filter(
      (d) => d.vegType === "veg" && d.price <= 400,
    );
    if (dishes.length >= 2) {
      sampleRestaurant = r;
      sampleDishes = dishes;
      break;
    }
  }
  if (sampleDishes.length === 0) {
    throw new Error("Could not find suitable safe dishes for demo setup.");
  }

  // 4. Ensure at least 1 safe test order exists for Orders/Notifications/Passport/Savings
  const ordersRes = await apiRequest("/api/orders", { cookie });
  const existingOrders = ordersRes.json?.orders ?? [];
  if (existingOrders.length === 0 && addressId) {
    await apiRequest("/api/cart", { method: "DELETE", cookie });
    await apiRequest("/api/cart/items", {
      method: "POST",
      cookie,
      body: { dishId: sampleDishes[0].id, quantity: 1 },
    });
    const previewRes = await apiRequest("/api/orders/preview", {
      method: "POST",
      cookie,
      body: { addressId },
    });
    const confirmationId = previewRes.json?.preview?.confirmationId;
    if (confirmationId) {
      await apiRequest("/api/orders", {
        method: "POST",
        cookie,
        body: { confirmationId },
      });
    }
  }

  // Clear cart so cart-ordering starts clean
  await apiRequest("/api/cart", { method: "DELETE", cookie });

  return {
    cookie,
    sampleRestaurantId: sampleRestaurant.id,
    sampleRestaurantName: sampleRestaurant.name,
    sampleDish: sampleDishes[0],
  };
}

async function getAuthenticatedStorageState(browser) {
  const context = await browser.newContext({ viewport: VIEWPORT });
  const page = await context.newPage();
  await page.addInitScript(() => {
    try {
      localStorage.setItem("twiggy_genie_sprout_intro_seen", "true");
    } catch {
      // ignore
    }
  });
  await page.goto(`${FRONTEND_URL}/login`, { waitUntil: "networkidle" });
  await page.fill('input[type="email"]', DEMO_USER.email);
  await page.fill('input[type="password"]', DEMO_USER.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.includes("/login"), {
    timeout: 15000,
  });
  await page.waitForTimeout(500);
  const storageState = await context.storageState();
  await context.close();
  return storageState;
}

async function createAuthContext(browser, storageState, { authenticated = true } = {}) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    ...(authenticated && storageState ? { storageState } : {}),
    recordVideo: {
      dir: RAW_VIDEOS_DIR,
      size: VIEWPORT,
    },
  });

  const page = await context.newPage();

  // Skip SproutWelcome overlay so recordings open straight onto the app UI
  await page.addInitScript(() => {
    try {
      localStorage.setItem("twiggy_genie_sprout_intro_seen", "true");
    } catch {
      // ignore
    }
  });

  return { context, page };
}

async function transcodeAndPoster(rawWebmPath, mp4Path, posterPath) {
  await execFileAsync(ffmpegPath, [
    "-y",
    "-ss",
    "00:00:01",
    "-i",
    rawWebmPath,
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "26",
    "-pix_fmt",
    "yuv420p",
    "-r",
    "30",
    "-movflags",
    "+faststart",
    "-an",
    mp4Path,
  ]);

  await execFileAsync(ffmpegPath, [
    "-y",
    "-ss",
    "00:00:03",
    "-i",
    mp4Path,
    "-vframes",
    "1",
    "-q:v",
    "80",
    posterPath,
  ]);
}

async function smoothScroll(page, y, steps = 8) {
  const delta = y / steps;
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, delta);
    await page.waitForTimeout(120);
  }
}

async function recordFeature(browser, storageState, spec, setup) {
  const mp4Path = path.join(VIDEOS_DIR, `${spec.id}.mp4`);
  const posterPath = path.join(POSTERS_DIR, `${spec.id}.webp`);
  console.log(`\n▶ Recording [${spec.id}] ${spec.title}...`);

  const { context, page } = await createAuthContext(browser, storageState, {
    authenticated: spec.authenticated !== false,
  });

  let note = null;
  try {
    await spec.run(page, browser, setup, (n) => {
      note = n;
    });
    await page.waitForTimeout(1000);
  } finally {
    const video = page.video();
    await context.close();
    const rawPath = await video?.path();
    if (!rawPath || !fs.existsSync(rawPath)) {
      throw new Error(`No raw video produced for ${spec.id}`);
    }
    await transcodeAndPoster(rawPath, mp4Path, posterPath);
  }

  const stats = fs.statSync(mp4Path);
  const sizeKb = Math.round(stats.size / 1024);
  console.log(`  ✓ Saved ${spec.id}.mp4 (${sizeKb} KB) + ${spec.id}.webp`);

  return {
    id: spec.id,
    title: spec.title,
    route: spec.route(setup),
    videoPath: `/videos/features/${spec.id}.mp4`,
    posterPath: `/videos/posters/${spec.id}.webp`,
    status: "recorded",
    recordedAt: new Date().toISOString(),
    viewport: `${VIEWPORT.width}x${VIEWPORT.height}`,
    sizeKb,
    captured: true,
    limitation: note,
  };
}

async function main() {
  ensureDir(VIDEOS_DIR);
  ensureDir(POSTERS_DIR);
  ensureDir(RAW_VIDEOS_DIR);

  console.log("Preparing demo account & safe test data...");
  const setup = await ensureDemoAccountAndData();
  console.log(
    `Using restaurant: ${setup.sampleRestaurantName} (${setup.sampleRestaurantId})`,
  );

  const browser = await chromium.launch({
    executablePath: CHROME_EXECUTABLE,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  console.log("Capturing authenticated session state...");
  const storageState = await getAuthenticatedStorageState(browser);

  const featureSpecs = [
    {
      id: "restaurant-discovery",
      title: "Restaurant Discovery & Smart Filtering",
      route: () => "/restaurants",
      run: async (page) => {
        await page.goto(`${FRONTEND_URL}/restaurants`, {
          waitUntil: "networkidle",
        });
        await page.waitForTimeout(1200);
        const searchInput = page.locator('input[placeholder*="Search"]').first();
        if (await searchInput.isVisible()) {
          await searchInput.click();
          await searchInput.type("Dosa", { delay: 90 });
          await page.waitForTimeout(1400);
          await searchInput.fill("");
          await page.waitForTimeout(900);
        }
        await smoothScroll(page, 420);
        await page.waitForTimeout(1000);
        const firstCard = page.locator('a[href^="/restaurants/"]').first();
        if (await firstCard.isVisible()) {
          await firstCard.click();
          await page.waitForLoadState("networkidle");
          await page.waitForTimeout(1800);
        }
      },
    },
    {
      id: "restaurant-map",
      title: "Interactive Restaurant Map",
      route: () => "/restaurants?view=map",
      run: async (page) => {
        await page.goto(`${FRONTEND_URL}/restaurants?view=map`, {
          waitUntil: "networkidle",
        });
        await page.waitForTimeout(2000);
        const markerBtn = page
          .locator("button[aria-label*='Select'], button[title]")
          .first();
        if (await markerBtn.isVisible().catch(() => false)) {
          await markerBtn.click();
          await page.waitForTimeout(1500);
        }
        await smoothScroll(page, 300);
        await page.waitForTimeout(1800);
      },
    },
    {
      id: "restaurant-details",
      title: "Menu Exploration & Allergen Transparency",
      route: (s) => `/restaurants/${s.sampleRestaurantId}`,
      run: async (page, _b, s) => {
        await page.goto(
          `${FRONTEND_URL}/restaurants/${encodeURIComponent(s.sampleRestaurantId)}`,
          { waitUntil: "networkidle" },
        );
        await page.waitForTimeout(1400);
        await smoothScroll(page, 380);
        await page.waitForTimeout(1400);
        const menuSearch = page.locator('input[placeholder*="dish" i], input[placeholder*="menu" i]').first();
        if (await menuSearch.isVisible().catch(() => false)) {
          await menuSearch.type("Masala", { delay: 90 });
          await page.waitForTimeout(1200);
          await menuSearch.fill("");
          await page.waitForTimeout(900);
        }
        await smoothScroll(page, 320);
        await page.waitForTimeout(1500);
      },
    },
    {
      id: "cart-ordering",
      title: "Smart Cart & Order Preview",
      route: (s) => `/restaurants/${s.sampleRestaurantId}`,
      run: async (page, _b, s) => {
        await page.goto(
          `${FRONTEND_URL}/restaurants/${encodeURIComponent(s.sampleRestaurantId)}`,
          { waitUntil: "networkidle" },
        );
        await page.waitForTimeout(1200);
        await smoothScroll(page, 340);
        await page.waitForTimeout(800);
        const addBtn = page.locator('button:has-text("Add")').first();
        if (await addBtn.isVisible()) {
          await addBtn.click();
          await page.waitForTimeout(1200);
        }
        const cartBtn = page.locator('button:has-text("Cart")').first();
        if (await cartBtn.isVisible()) {
          await cartBtn.click();
          await page.waitForTimeout(1400);
        }
        const plusBtn = page
          .locator('aside button[aria-label*="Increase" i], div[role="dialog"] button:has-text("+")')
          .first();
        if (await plusBtn.isVisible().catch(() => false)) {
          await plusBtn.click();
          await page.waitForTimeout(1100);
        }
        const previewBtn = page
          .locator('button:has-text("Preview Order")')
          .first();
        if (await previewBtn.isVisible().catch(() => false)) {
          await previewBtn.click();
          await page.waitForTimeout(2200);
        }
      },
    },
    {
      id: "order-tracking",
      title: "Live Order Tracking & Reorder",
      route: () => "/orders",
      run: async (page) => {
        await page.goto(`${FRONTEND_URL}/orders`, { waitUntil: "networkidle" });
        await page.waitForTimeout(1500);
        const refreshBtn = page.locator('button:has-text("Refresh")').first();
        if (await refreshBtn.isVisible().catch(() => false)) {
          await refreshBtn.click();
          await page.waitForTimeout(1600);
        }
        await smoothScroll(page, 320);
        await page.waitForTimeout(1800);
      },
    },
    {
      id: "favorites",
      title: "Favorites & Availability Alerts",
      route: () => "/favorites",
      run: async (page, _b, s) => {
        await page.goto(
          `${FRONTEND_URL}/restaurants/${encodeURIComponent(s.sampleRestaurantId)}`,
          { waitUntil: "networkidle" },
        );
        await page.waitForTimeout(1000);
        const favBtn = page.locator('button:has-text("Favorite")').first();
        if (await favBtn.isVisible().catch(() => false)) {
          await favBtn.click();
          await page.waitForTimeout(1100);
        }
        await page.goto(`${FRONTEND_URL}/favorites`, {
          waitUntil: "networkidle",
        });
        await page.waitForTimeout(1800);
        await smoothScroll(page, 260);
        await page.waitForTimeout(1400);
      },
    },
    {
      id: "notifications",
      title: "Smart Notifications Center",
      route: () => "/orders",
      run: async (page) => {
        await page.goto(`${FRONTEND_URL}/orders`, { waitUntil: "networkidle" });
        await page.waitForTimeout(1200);
        const bellBtn = page
          .locator('button[aria-label*="notification" i], header button:has(svg.lucide-bell)')
          .first();
        if (await bellBtn.isVisible().catch(() => false)) {
          await bellBtn.click();
          await page.waitForTimeout(2600);
        }
      },
    },
    {
      id: "sprout-ai",
      title: "Sprout AI Dining Companion",
      route: () => "/",
      run: async (page, _b, _s, setNote) => {
        await page.goto(`${FRONTEND_URL}/`, { waitUntil: "networkidle" });
        await page.waitForTimeout(1000);
        const launcher = page
          .locator('button[aria-label*="Sprout" i], button[title*="Sprout" i]')
          .first();
        await launcher.click();
        await page.waitForTimeout(1000);
        const input = page
          .locator('input[placeholder*="Ask Sprout" i], textarea[placeholder*="Ask Sprout" i]')
          .first();
        await input.fill("Find vegetarian dishes under 300 in Bengaluru");
        await page.waitForTimeout(500);
        await input.press("Enter");
        // Wait for live Groq response (up to 10s)
        try {
          await page.waitForFunction(
            () => {
              const text = document.body.innerText;
              return (
                text.includes("₹") &&
                !text.includes("Sprout is thinking")
              );
            },
            { timeout: 10000 },
          );
          await page.waitForTimeout(2200);
        } catch {
          setNote("Groq response took longer than 10s or encountered a limit.");
          await page.waitForTimeout(1500);
        }
      },
    },
    {
      id: "smart-dining-hub",
      title: "Smart Dining Hub (Meal Planner & Fridge-to-Food)",
      route: () => "/explore",
      run: async (page) => {
        await page.goto(`${FRONTEND_URL}/explore`, { waitUntil: "networkidle" });
        await page.waitForTimeout(1200);
        const generateBtn = page
          .locator('button:has-text("Generate")')
          .first();
        if (await generateBtn.isVisible().catch(() => false)) {
          await generateBtn.click();
          await page.waitForTimeout(2400);
        }
        const fridgeTab = page
          .locator('button:has-text("Fridge-to-Food")')
          .first();
        if (await fridgeTab.isVisible().catch(() => false)) {
          await fridgeTab.click();
          await page.waitForTimeout(1000);
          const paneerChip = page.locator('button:has-text("paneer")').first();
          if (await paneerChip.isVisible().catch(() => false)) {
            await paneerChip.click();
            await page.waitForTimeout(600);
          }
          const findBtn = page
            .locator('button:has-text("Find Matching Dishes")')
            .first();
          if (await findBtn.isVisible().catch(() => false)) {
            await findBtn.click();
            await page.waitForTimeout(2000);
          }
        }
      },
    },
    {
      id: "group-dining",
      title: "Group Dining & Shared Cart",
      route: () => "/restaurants?group=start",
      run: async (page, browserInstance, s) => {
        await page.goto(
          `${FRONTEND_URL}/restaurants/${encodeURIComponent(s.sampleRestaurantId)}`,
          { waitUntil: "networkidle" },
        );
        await page.waitForTimeout(1000);
        const startGroupBtn = page
          .locator('button:has-text("Start Group Order")')
          .first();
        await startGroupBtn.click();
        await page.waitForURL((url) => url.pathname.startsWith("/group/"), {
          timeout: 15000,
        });
        await page.waitForTimeout(1400);

        const groupUrl = page.url();

        // Second isolated browser context joins as a guest participant and adds a dish
        const guestContext = await browserInstance.newContext({
          viewport: VIEWPORT,
        });
        const guestPage = await guestContext.newPage();
        await guestPage.addInitScript(() => {
          localStorage.setItem("twiggy_genie_sprout_intro_seen", "true");
        });
        await guestPage.goto(groupUrl, { waitUntil: "networkidle" });
        const nameInput = guestPage
          .locator('input[placeholder*="name" i]')
          .first();
        if (await nameInput.isVisible().catch(() => false)) {
          await nameInput.fill(DEMO_GUEST.name);
          const joinBtn = guestPage.locator('button:has-text("Join")').first();
          await joinBtn.click();
          await guestPage.waitForTimeout(1200);
          const guestAdd = guestPage.locator('button:has-text("Add")').first();
          if (await guestAdd.isVisible().catch(() => false)) {
            await guestAdd.click();
            await guestPage.waitForTimeout(1000);
          }
        }
        await guestContext.close();

        // Reload or wait for poll sync on organizer view
        await page.reload({ waitUntil: "networkidle" });
        await page.waitForTimeout(1600);
        await smoothScroll(page, 360);
        await page.waitForTimeout(1600);
      },
    },
    {
      id: "guided-group-poll",
      title: "Guided Group Dining Poll & Compatibility",
      route: () => "/restaurants?group=start",
      run: async (page, _b, s) => {
        await page.goto(
          `${FRONTEND_URL}/restaurants/${encodeURIComponent(s.sampleRestaurantId)}`,
          { waitUntil: "networkidle" },
        );
        await page.waitForTimeout(800);
        const startGroupBtn = page
          .locator('button:has-text("Start Group Order")')
          .first();
        await startGroupBtn.click();
        await page.waitForURL((url) => url.pathname.startsWith("/group/"), {
          timeout: 15000,
        });
        await page.waitForTimeout(1200);
        await smoothScroll(page, 320);
        await page.waitForTimeout(1000);
        const pollBtn = page
          .locator('button:has-text("Start Guided Poll"), button:has-text("Submit Preferences"), button:has-text("Launch")')
          .first();
        if (await pollBtn.isVisible().catch(() => false)) {
          await pollBtn.click();
          await page.waitForTimeout(1600);
        }
        await smoothScroll(page, 260);
        await page.waitForTimeout(1600);
      },
    },
    {
      id: "food-passport",
      title: "Food Passport & Achievements",
      route: () => "/passport",
      run: async (page) => {
        await page.goto(`${FRONTEND_URL}/passport`, {
          waitUntil: "networkidle",
        });
        await page.waitForTimeout(1500);
        await smoothScroll(page, 400);
        await page.waitForTimeout(1800);
      },
    },
    {
      id: "profile-preferences",
      title: "Dietary Profile, Allergens & Addresses",
      route: () => "/profile",
      run: async (page) => {
        await page.goto(`${FRONTEND_URL}/profile`, {
          waitUntil: "networkidle",
        });
        await page.waitForTimeout(1500);
        await smoothScroll(page, 420);
        await page.waitForTimeout(1800);
      },
    },
    {
      id: "savings-analytics",
      title: "Dining Savings & Spend Analytics",
      route: () => "/savings",
      run: async (page) => {
        await page.goto(`${FRONTEND_URL}/savings`, {
          waitUntil: "networkidle",
        });
        await page.waitForTimeout(1600);
        await smoothScroll(page, 340);
        await page.waitForTimeout(1800);
      },
    },
  ];

  const results = [];
  for (const spec of featureSpecs) {
    try {
      const entry = await recordFeature(browser, storageState, spec, setup);
      results.push(entry);
    } catch (err) {
      console.error(`  ✗ Failed [${spec.id}]:`, err.message);
      results.push({
        id: spec.id,
        title: spec.title,
        route: spec.route(setup),
        videoPath: `/videos/features/${spec.id}.mp4`,
        posterPath: `/videos/posters/${spec.id}.webp`,
        status: "failed",
        recordedAt: new Date().toISOString(),
        viewport: `${VIEWPORT.width}x${VIEWPORT.height}`,
        sizeKb: 0,
        captured: false,
        limitation: err.message,
      });
    }
  }

  await browser.close();
  fs.rmSync(RAW_VIDEOS_DIR, { recursive: true, force: true });

  fs.writeFileSync(
    MANIFEST_PATH,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        viewport: `${VIEWPORT.width}x${VIEWPORT.height}`,
        features: results,
      },
      null,
      2,
    ),
  );
  console.log(`\nManifest written to ${MANIFEST_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
