import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { chromium } from "playwright-core";
import {
  BACKEND_URL,
  CHROME_EXECUTABLE,
  DEMO_USER,
  FRONTEND_URL,
  MANIFEST_PATH,
  POSTERS_DIR,
  ROOT_DIR,
  VIDEOS_DIR,
  VIEWPORT,
} from "./recording-config.mjs";

const execFileAsync = promisify(execFile);

const FEATURE_ID = "smart-dish-compare";
const FEATURE_TITLE = "Smart Dish Compare";
const FEATURE_ROUTE = "/compare";

const AUDIO_DIR = path.join(ROOT_DIR, "frontend/public/audio/features");
const FINAL_VIDEOS_DIR = path.join(ROOT_DIR, "frontend/public/videos/final");
const WORK_DIR = path.join(ROOT_DIR, "tools/feature-recording/.raw-f15");
const NARRATION_MANIFEST_PATH = path.join(
  ROOT_DIR,
  "tools/feature-recording/narration-manifest.json",
);
const FINAL_MANIFEST_PATH = path.join(
  ROOT_DIR,
  "tools/feature-recording/final-production-manifest.json",
);

const VOICE = "en-US-AriaNeural";
const RATE = "+4%";

const SCRIPT =
  "Smart Dish Compare lets you evaluate up to six dishes across different restaurants side by side before ordering. While browsing any menu, click the compact Compare button on a dish card—its state switches immediately to Added, and a floating comparison basket tracks your picks across pages while preventing duplicates. Navigate to another restaurant to add dishes from a different kitchen, then expand the basket to review your list or remove any unwanted dish. When ready, click Final Compare to open your comparison workspace. Here, Smart Dish Compare displays your mandatory dietary and allergen guardrails alongside previous delivered-order insights, clearly labeled as unconfirmed suggestions. Select optional ingredient and taste preferences, or click Skip and Continue anytime without weakening safety checks. In the final report, Sprout compares real prices, dietary and Jain suitability, spice levels, and allergen transparency, declaring category winners only when catalogue evidence supports them. Click Add Recommended to Cart to order safely using Twiggy Genie's validated cart.";

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

async function inspectMedia(filePath) {
  let stderr = "";
  try {
    await execFileAsync(ffmpegPath, ["-i", filePath]);
  } catch (err) {
    stderr = String(err.stderr || "");
  }
  const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const durationSec = durMatch
    ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
    : 0;
  const videoMatch = stderr.match(/Video:\s*([^,\n]+),\s*([^,\n]+),\s*(\d+x\d+)/);
  const fpsMatch = stderr.match(/(\d+(?:\.\d+)?)\s*fps/);
  const audioMatch = stderr.match(/Audio:\s*([^,\n]+)/);
  return {
    durationSec,
    videoCodec: videoMatch ? videoMatch[1].trim() : null,
    pixelFormat: videoMatch ? videoMatch[2].trim().split("(")[0].trim() : null,
    resolution: videoMatch ? videoMatch[3].trim() : null,
    fps: fpsMatch ? Number(fpsMatch[1]) : null,
    audioCodec: audioMatch ? audioMatch[1].trim() : null,
  };
}

async function synthesizeNarration(finalMp3) {
  ensureDir(AUDIO_DIR);
  ensureDir(WORK_DIR);
  const rawMp3 = path.join(WORK_DIR, `${FEATURE_ID}.raw.mp3`);

  const tts = new MsEdgeTTS();
  await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(SCRIPT, { rate: RATE });
  await new Promise((resolve, reject) => {
    const ws = fs.createWriteStream(rawMp3);
    audioStream.pipe(ws);
    ws.on("finish", resolve);
    ws.on("error", reject);
    audioStream.on("error", reject);
  });

  await execFileAsync(ffmpegPath, [
    "-y",
    "-i",
    rawMp3,
    "-af",
    "adelay=200|200,loudnorm=I=-16:TP=-1.5:LRA=11",
    "-c:a",
    "libmp3lame",
    "-b:a",
    "128k",
    "-ar",
    "44100",
    finalMp3,
  ]);

  return inspectMedia(finalMp3);
}

async function ensureDemoAuthState(browser) {
  // Ensure demo user exists & cart is cleared via API without logging credentials
  let authRes = await fetch(`${BACKEND_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: DEMO_USER.email, password: DEMO_USER.password }),
  });
  if (!authRes.ok) {
    authRes = await fetch(`${BACKEND_URL}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(DEMO_USER),
    });
  }
  if (!authRes.ok) {
    throw new Error(`Demo auth failed (${authRes.status})`);
  }
  const setCookies = authRes.headers.getSetCookie?.() ?? [];
  const cookieHeader = setCookies.map((c) => c.split(";")[0]).join("; ");

  // Reset cart cleanly so "Add Recommended to Cart" works cleanly
  await fetch(`${BACKEND_URL}/api/cart`, {
    method: "DELETE",
    headers: { Cookie: cookieHeader },
  });

  const authCtx = await browser.newContext({ viewport: VIEWPORT });
  const page = await authCtx.newPage();
  await page.goto(`${FRONTEND_URL}/login`, { waitUntil: "networkidle" });
  await page.evaluate(() => {
    localStorage.setItem("twiggy_genie_sprout_intro_seen", "true");
    // Clear any prior compare items for fresh demo recording
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith("twiggy_smart_dish_compare_")) {
        localStorage.removeItem(k);
      }
    }
  });
  await page.fill('input[type="email"]', DEMO_USER.email);
  await page.fill('input[type="password"]', DEMO_USER.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 15000 });

  const statePath = path.join(WORK_DIR, "storage-state.json");
  await authCtx.storageState({ path: statePath });
  await authCtx.close();
  return statePath;
}

async function smoothScroll(page, topPx) {
  await page.evaluate((y) => {
    window.scrollTo({ top: y, behavior: "smooth" });
  }, topPx);
}

async function waitToTarget(startMs, targetSec) {
  const elapsed = (Date.now() - startMs) / 1000;
  const remaining = targetSec - elapsed;
  if (remaining > 0.05) {
    await new Promise((r) => setTimeout(r, remaining * 1000));
  }
}

async function recordBrowserWalkthrough(audioDurationSec) {
  ensureDir(WORK_DIR);
  ensureDir(VIDEOS_DIR);
  ensureDir(POSTERS_DIR);

  const browser = await chromium.launch({
    executablePath: CHROME_EXECUTABLE,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  const posterPngPath = path.join(WORK_DIR, `${FEATURE_ID}-poster.png`);
  let recordedWebmPath;

  try {
    const storageStatePath = await ensureDemoAuthState(browser);

    const recCtx = await browser.newContext({
      viewport: VIEWPORT,
      storageState: storageStatePath,
      recordVideo: {
        dir: WORK_DIR,
        size: VIEWPORT,
      },
    });
    const page = await recCtx.newPage();

    // Pre-navigate to R001 before resetting video timeline marker? Actually recordVideo captures from newPage(), so go immediately to R001!
    await page.goto(`${FRONTEND_URL}/restaurants/R001`, { waitUntil: "networkidle" });
    await page.waitForSelector('button[aria-label^="Compare "]', { timeout: 15000 });

    const recStartMs = Date.now();
    const scale = audioDurationSec / 66.0;
    const t = (sec) => sec * scale;

    // Scene 1 (0 -> ~13s): Browse R001, scroll gently to menu, add 2 dishes to Compare
    await page.waitForTimeout(1600);
    await smoothScroll(page, 380);
    await page.waitForTimeout(1400);

    const r1Btn1 = page.locator('button[aria-label^="Compare "]').first();
    await r1Btn1.scrollIntoViewIfNeeded();
    await r1Btn1.click();
    await waitToTarget(recStartMs, t(7.5));

    const r1Btn2 = page.locator('button[aria-label^="Compare "]').first();
    await r1Btn2.scrollIntoViewIfNeeded();
    await r1Btn2.click();
    await page.locator('[aria-label="Dish Comparison Basket"]').waitFor({ state: "visible" });
    await waitToTarget(recStartMs, t(13.0));

    // Scene 2 (~13s -> ~25s): Navigate to R002, add 2 more dishes (4 total), expand basket, remove 1
    await page.goto(`${FRONTEND_URL}/restaurants/R002`, { waitUntil: "networkidle" });
    await page.waitForSelector('button[aria-label^="Compare "]', { timeout: 15000 });
    await smoothScroll(page, 380);
    await page.waitForTimeout(900);

    await page.locator('button[aria-label^="Compare "]').first().click();
    await page.waitForTimeout(800);
    await page.locator('button[aria-label^="Compare "]').first().click();
    await waitToTarget(recStartMs, t(18.5));

    const basket = page.locator('[aria-label="Dish Comparison Basket"]');
    const expandBtn = basket.locator('button[aria-expanded]').first();
    await expandBtn.click();
    await page.waitForTimeout(1400);

    // Remove the 4th item to demonstrate editing/removing from basket cleanly
    const removeBtn = basket.locator('button[aria-label$="from comparison"]').last();
    await removeBtn.click();
    await waitToTarget(recStartMs, t(25.0));

    // Scene 3 (~25s -> ~39s): Click Final Compare -> /compare prep screen (guardrails + order insights)
    await basket.getByRole("button", { name: /Final Compare/i }).first().click();
    await page.waitForURL((u) => u.pathname === "/compare", { timeout: 10000 });
    await page.getByText("Personalize Your Dish Comparison").waitFor({ state: "visible", timeout: 15000 });
    await smoothScroll(page, 180);
    await waitToTarget(recStartMs, t(38.5));

    // Scene 4 (~39s -> ~49s): Select optional ingredient & taste preference, then click Skip & Continue
    await smoothScroll(page, 420);
    await page.waitForTimeout(900);
    const paneerChip = page.getByRole("button", { name: "Paneer" }).first();
    if (await paneerChip.count()) await paneerChip.click();
    await page.waitForTimeout(900);
    const savoryChip = page.getByRole("button", { name: /Savory/i }).first();
    if (await savoryChip.count()) await savoryChip.click();
    await page.waitForTimeout(1200);

    await smoothScroll(page, 300);
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: /Skip & Continue/i }).first().click();
    await page.getByText("Sprout Final Recommendation").waitFor({ state: "visible", timeout: 15000 });
    await waitToTarget(recStartMs, t(49.0));

    // Scene 5 (~49s -> ~60s): Inspect Recommendation Hero + Category Breakdown + Detailed Cards
    await smoothScroll(page, 140);
    await page.waitForTimeout(1000);
    // Capture crisp 1280x720 poster image showing the Final Recommendation + Category Breakdown
    await page.screenshot({ path: posterPngPath });
    await waitToTarget(recStartMs, t(54.0));

    await smoothScroll(page, 620);
    await page.waitForTimeout(2500);
    await smoothScroll(page, 1120);
    await waitToTarget(recStartMs, t(60.0));

    // Scene 6 (~60s -> end): Scroll back up to Add Recommended to Cart and click it cleanly
    await smoothScroll(page, 120);
    await page.waitForTimeout(800);
    const addRecBtn = page.getByRole("button", { name: /Add Recommended to Cart/i });
    if (await addRecBtn.count()) {
      await addRecBtn.click();
      await page.getByText("Added dish to your cart.").waitFor({ state: "visible", timeout: 10000 });
    }
    await waitToTarget(recStartMs, audioDurationSec + 0.5);

    const videoObj = page.video();
    await recCtx.close();
    recordedWebmPath = await videoObj?.path();
  } finally {
    await browser.close();
  }

  if (!recordedWebmPath || !fs.existsSync(recordedWebmPath)) {
    throw new Error("Recorded WebM video was not found");
  }

  return { recordedWebmPath, posterPngPath };
}

function updateJsonManifestAdditive(manifestPath, matcher, newEntry, mutateRoot) {
  const existing = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const list = existing.features ?? [];
  const idx = list.findIndex(matcher);
  if (idx >= 0) {
    list[idx] = newEntry;
  } else {
    list.push(newEntry);
  }
  existing.features = list;
  if (mutateRoot) mutateRoot(existing);
  fs.writeFileSync(manifestPath, JSON.stringify(existing, null, 2));
}

async function main() {
  const finalMp3 = path.join(AUDIO_DIR, `${FEATURE_ID}.mp3`);
  const featureMp4 = path.join(VIDEOS_DIR, `${FEATURE_ID}.mp4`);
  const finalMp4 = path.join(FINAL_VIDEOS_DIR, `${FEATURE_ID}.mp4`);
  const posterWebp = path.join(POSTERS_DIR, `${FEATURE_ID}.webp`);

  console.log("1. Synthesizing Feature 15 narration audio...");
  const audioInfo = await synthesizeNarration(finalMp3);
  console.log(
    `   ✓ Audio generated: ${finalMp3} (${audioInfo.durationSec.toFixed(2)}s)`,
  );

  console.log("2. Recording genuine 1280x720 browser demonstration...");
  const { recordedWebmPath, posterPngPath } = await recordBrowserWalkthrough(
    audioInfo.durationSec,
  );
  console.log(`   ✓ Recorded raw WebM: ${recordedWebmPath}`);

  console.log("3. Encoding muted source MP4 & crisp WebP poster...");
  await execFileAsync(ffmpegPath, [
    "-y",
    "-i",
    recordedWebmPath,
    "-vf",
    "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30",
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "24",
    "-pix_fmt",
    "yuv420p",
    "-an",
    "-movflags",
    "+faststart",
    featureMp4,
  ]);

  await execFileAsync(ffmpegPath, [
    "-y",
    "-i",
    posterPngPath,
    "-vf",
    "scale=1280:720",
    "-quality",
    "88",
    posterWebp,
  ]);

  console.log("4. Assembling synchronized final MP4...");
  const featureVidInfo = await inspectMedia(featureMp4);
  const padTail = Math.max(
    0.5,
    audioInfo.durationSec + 0.6 - featureVidInfo.durationSec,
  );

  await execFileAsync(ffmpegPath, [
    "-y",
    "-i",
    featureMp4,
    "-i",
    finalMp3,
    "-filter_complex",
    `[0:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p,tpad=stop_mode=clone:stop_duration=${padTail.toFixed(2)}[vout]`,
    "-map",
    "[vout]",
    "-map",
    "1:a",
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
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-ar",
    "44100",
    "-movflags",
    "+faststart",
    "-shortest",
    finalMp4,
  ]);

  const finalVidInfo = await inspectMedia(finalMp4);
  const finalSizeKb = Math.round(fs.statSync(finalMp4).size / 1024);
  const featureSizeKb = Math.round(fs.statSync(featureMp4).size / 1024);
  const audioSizeKb = Math.round(fs.statSync(finalMp3).size / 1024);

  console.log(
    `   ✓ Final MP4: ${finalVidInfo.durationSec.toFixed(2)}s | audio=${audioInfo.durationSec.toFixed(2)}s | ${finalVidInfo.resolution} ${finalVidInfo.fps}fps (${finalSizeKb} KB)`,
  );

  // Clean temp workspace
  fs.rmSync(WORK_DIR, { recursive: true, force: true });

  console.log("5. Updating manifests additively...");
  updateJsonManifestAdditive(
    MANIFEST_PATH,
    (f) => f.id === FEATURE_ID,
    {
      id: FEATURE_ID,
      title: FEATURE_TITLE,
      route: FEATURE_ROUTE,
      videoPath: `/videos/features/${FEATURE_ID}.mp4`,
      posterPath: `/videos/posters/${FEATURE_ID}.webp`,
      status: "recorded",
      recordedAt: new Date().toISOString(),
      viewport: "1280x720",
      sizeKb: featureSizeKb,
      captured: true,
      limitation: null,
    },
  );

  updateJsonManifestAdditive(
    NARRATION_MANIFEST_PATH,
    (f) => f.id === FEATURE_ID,
    {
      id: FEATURE_ID,
      title: FEATURE_TITLE,
      route: FEATURE_ROUTE,
      audioPath: `/audio/features/${FEATURE_ID}.mp3`,
      videoPath: `/videos/features/${FEATURE_ID}.mp4`,
      videoDurationSec: Number(featureVidInfo.durationSec.toFixed(2)),
      audioDurationSec: Number(audioInfo.durationSec.toFixed(2)),
      sizeKb: audioSizeKb,
      script: SCRIPT,
    },
  );

  updateJsonManifestAdditive(
    FINAL_MANIFEST_PATH,
    (f) => f.id === FEATURE_ID,
    {
      id: FEATURE_ID,
      title: FEATURE_TITLE,
      finalVideoPath: `/videos/final/${FEATURE_ID}.mp4`,
      audioPath: `/audio/features/${FEATURE_ID}.mp3`,
      durationSec: Number(finalVidInfo.durationSec.toFixed(2)),
      audioDurationSec: Number(audioInfo.durationSec.toFixed(2)),
      resolution: finalVidInfo.resolution,
      fps: finalVidInfo.fps,
      videoCodec: finalVidInfo.videoCodec,
      pixelFormat: finalVidInfo.pixelFormat,
      audioCodec: finalVidInfo.audioCodec,
      sizeKb: finalSizeKb,
      supplementalClips: [],
    },
  );

  console.log("FEATURE 15 PRODUCTION COMPLETE.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
