import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { ROOT_DIR, VIDEOS_DIR } from "./recording-config.mjs";

const execFileAsync = promisify(execFile);

const SUPP_DIR = path.join(ROOT_DIR, "tools/feature-recording/supplemental-clips");
const AUDIO_DIR = path.join(ROOT_DIR, "frontend/public/audio/features");
const FINAL_VIDEOS_DIR = path.join(ROOT_DIR, "frontend/public/videos/final");
const RAW_AUDIO_DIR = path.join(ROOT_DIR, "tools/feature-recording/.raw-audio-p2");
const FINAL_MANIFEST_PATH = path.join(
  ROOT_DIR,
  "tools/feature-recording/final-production-manifest.json",
);

const VOICE = "en-US-AriaNeural";
const RATE = "+4%";

const FEATURES = [
  {
    id: "restaurant-discovery",
    title: "Restaurant Discovery & Smart Filtering",
    clips: [
      { path: path.join(VIDEOS_DIR, "restaurant-discovery.mp4") },
      { path: path.join(SUPP_DIR, "restaurant-discovery-part2.mp4") },
    ],
    script:
      "Restaurant Discovery helps you narrow down 120 restaurant listings across six cities without manually checking every menu. Here on the Discover page, you can type a restaurant or dish keyword in the search box, choose a specific city, pick a cuisine from the dropdown, sort by rating or price, and toggle Open now only. When you are signed in, your saved dietary, allergen, and budget guardrails are applied automatically on the server. Each card shows the restaurant's rating, city, cuisine, price tier, and open status. Click any card to open its full menu—making restaurant discovery fast, structured, and personalized.",
  },
  {
    id: "restaurant-map",
    title: "Interactive Restaurant Map",
    clips: [
      { path: path.join(SUPP_DIR, "restaurant-map-intro.mp4") },
      { path: path.join(VIDEOS_DIR, "restaurant-map.mp4") },
      { path: path.join(SUPP_DIR, "restaurant-map-part2.mp4") },
    ],
    script:
      "The Interactive Restaurant Map gives you a visual coordinate view of mapped restaurants inside Discover. On the Discover page, click the Map toggle button next to List. Every restaurant in the current filter results with available latitude and longitude coordinates appears as a clickable pin—green for open restaurants and grey for closed ones. Clicking any pin updates the preview card on the right with that restaurant's photo, rating, cuisine, and opening hours. From there, click View Menu to jump straight to its dishes. It is a clean, visual way to compare mapped options before ordering.",
  },
  {
    id: "restaurant-details",
    title: "Menu Exploration & Allergen Transparency",
    clips: [
      { path: path.join(VIDEOS_DIR, "restaurant-details.mp4") },
      { path: path.join(SUPP_DIR, "restaurant-details-part2.mp4") },
    ],
    script:
      "Menu Exploration and Allergen Transparency help you inspect every dish before it reaches your cart. Open any restaurant from Discover to view its header details and full menu. Using the menu controls, you can search dishes by name, filter by veg, egg, or non-veg, choose a spice level, toggle Jain-friendly only, or hide dishes blocked by your saved profile. Each dish card displays its dietary mark, prep time, price, and declared allergen status. If declared allergens match your profile—or if allergen information is missing or unavailable—the system flags the dish rather than guessing. Expand Allergen transparency on any dish to review the exact safety check before ordering.",
  },
  {
    id: "cart-ordering",
    title: "Smart Cart & Order Preview",
    clips: [
      { path: path.join(VIDEOS_DIR, "cart-ordering.mp4") },
      { path: path.join(SUPP_DIR, "cart-ordering-part2.mp4") },
    ],
    script:
      "Smart Cart and Order Preview keep every checkout transparent and controlled. After adding safe dishes from a restaurant menu, click Cart in the top header to open the slide-over drawer. Adjust quantities with the plus and minus buttons, remove items, and choose one of your saved delivery addresses. Next, click Preview Order. The backend verifies your cart, calculates the delivery fee and estimated arrival time, checks your saved budget, and issues a verified preview. If an order exceeds two thousand rupees, an extra high-value approval checkbox is required before placing it. You always see the complete breakdown before confirming.",
  },
  {
    id: "order-tracking",
    title: "Live Order Tracking & Reorder",
    clips: [
      { path: path.join(VIDEOS_DIR, "order-tracking.mp4") },
      { path: path.join(SUPP_DIR, "order-tracking-part2.mp4") },
    ],
    script:
      "Live Order Tracking and Reorder let you manage every meal after checkout. Open My Orders from your Home dashboard or account menu. Click Refresh anytime to fetch the latest server status—the button shows a loading state while updating your five-stage tracker from Placed through Delivered. While an order is still in an eligible early stage, you can cancel it directly from the card. For delivered orders, you can submit a verified star rating and review for the restaurant and dishes, or click Reorder to re-check current availability, prices, and your dietary guardrails before adding those items back to your cart.",
  },
  {
    id: "favorites",
    title: "Favorites & Availability Alerts",
    clips: [
      { path: path.join(VIDEOS_DIR, "favorites.mp4") },
      { path: path.join(SUPP_DIR, "favorites-part2.mp4") },
    ],
    script:
      "Favorites and Availability Alerts keep your preferred restaurants and dishes organized in one place. While browsing any restaurant page, click Favorite to save the kitchen, or tap the heart icon on individual dishes. Later, open Favorites from your account menu to see your saved restaurants and dishes together. From this page, you can jump straight to a saved restaurant's menu, add a saved dish directly to your cart, remove items you no longer want, or manage availability alerts so you are notified when a closed favorite restaurant opens again.",
  },
  {
    id: "notifications",
    title: "Smart Notifications Center",
    clips: [
      { path: path.join(SUPP_DIR, "notifications-part1.mp4") },
      { path: path.join(VIDEOS_DIR, "notifications.mp4") },
      { path: path.join(SUPP_DIR, "notifications-part2.mp4") },
    ],
    script:
      "The Smart Notifications Center keeps you informed as you browse Twiggy Genie. Whenever you are signed in, the bell icon in the top header tracks your unread alerts for order updates, group dining activity, and restaurant availability. When a new notification arrives during polling, after your initial interaction with the page, a subtle chime plays and a temporary popup appears in the top-right corner for thirty seconds. Click the bell icon anytime to open the dropdown list, click an alert to navigate directly to its page, or click Mark all read to clear your unread badge.",
  },
  {
    id: "sprout-ai",
    title: "Sprout AI Dining Companion",
    clips: [
      { path: path.join(VIDEOS_DIR, "sprout-ai.mp4") },
      { path: path.join(SUPP_DIR, "sprout-ai-part2.mp4") },
    ],
    script:
      "Sprout is Twiggy Genie's AI dining companion, accessible on every page from the bottom-right launcher. Click the Sprout icon to open the chat panel. You can type in English or Hinglish, and the panel also provides microphone and Listen controls. Ask Sprout a real question—such as finding vegetarian dishes under three hundred rupees in Bengaluru. Sprout queries the live restaurant and dish catalogue through backend tools while applying your saved dietary, allergen, and budget guardrails on the server. Tool activity badges show which actions ran, and you can also ask Sprout to navigate pages, add items to your cart, or start a new conversation anytime.",
  },
  {
    id: "smart-dining-hub",
    title: "Smart Dining Hub",
    clips: [
      { path: path.join(VIDEOS_DIR, "smart-dining-hub.mp4"), start: 0, end: 5.5 },
      { path: path.join(SUPP_DIR, "smart-dining-hub-meal-actions.mp4") },
      { path: path.join(VIDEOS_DIR, "smart-dining-hub.mp4"), start: 5.5, end: 8.93 },
      { path: path.join(SUPP_DIR, "smart-dining-hub-part2.mp4") },
    ],
    script:
      "The Smart Dining Hub brings five planning tools together under AI Hub in the top navigation bar. First, the Meal Planner generates an initial full-day plan from real catalogue dishes. You can adjust your daily budget, select specific meal slots, generate an updated plan, swap in a cheaper option, and click Add to cart on any slot. Second, Fridge-to-Food matches ingredients you select, like paneer or tomato, to compatible dishes. Third, Food Moods suggests profile-safe dishes tailored to your current craving. Fourth, Decision Arena compares two restaurants side by side across ratings, price, prep time, and safe dish counts. Finally, Budget Optimizer builds meal combinations that maximize value within your chosen spending limit.",
  },
  {
    id: "group-dining",
    title: "Group Dining & Shared Cart",
    clips: [
      { path: path.join(VIDEOS_DIR, "group-dining.mp4") },
      { path: path.join(SUPP_DIR, "group-dining-guest.mp4") },
      { path: path.join(SUPP_DIR, "group-dining-preview.mp4") },
    ],
    script:
      "Group Dining and Shared Cart make ordering together straightforward across separate devices. From a restaurant page, click Start Group Order to open a dedicated group room with a shareable link. Copy and send that link to friends. When a participant opens the link in their own browser, they enter their name and click Join—no separate account needed. Each person adds their own dishes from the menu, and every item is tagged with its owner's name so participants cannot modify another member's selections. Both the organizer and guests see the shared cart synchronize with per-person subtotals. Once everyone is ready, the organizer locks the cart and opens the group checkout preview for final approval.",
  },
  {
    id: "guided-group-poll",
    title: "Guided Group Dining Poll & Compatibility",
    clips: [
      { path: path.join(VIDEOS_DIR, "guided-group-poll.mp4") },
      { path: path.join(SUPP_DIR, "guided-group-poll-stages.mp4") },
    ],
    script:
      "When a group needs help deciding what to order, the Guided Group Dining Poll inside every Group Order room walks everyone through seven clear stages. In Stage One, Members, participants join the session. In Stage Two, Preferences, each member completes a quick five-step check for cuisines, dietary mode, budget, spice level, and notes. Stage Three, Discover Dishes, surfaces compatible dishes, and Stage Four, My Selections, lets each member shortlist their favorites. In Stage Five, Group Analysis, Sprout calculates group taste compatibility and dietary overlap. Finally, in Stage Six, Final Decision, the organizer approves the winning selections, and Stage Seven adds those approved dishes straight into the Shared Cart.",
  },
  {
    id: "profile-preferences",
    title: "Dietary Profile, Allergens & Addresses",
    clips: [
      { path: path.join(VIDEOS_DIR, "profile-preferences.mp4") },
      { path: path.join(SUPP_DIR, "profile-preferences-part2.mp4") },
    ],
    script:
      "Your Dietary Profile, Allergens, and Addresses page is where you configure your personal rules on Twiggy Genie. Open it from your account dropdown or the Manage Profile link on the Home dashboard. On the left, choose your preferred city, default budget, dietary preference—Vegetarian, Jain, Eggetarian, or Non-Veg—and select any allergens to block, then click Save Preferences. Those settings are stored in your account and enforced by the backend across discovery, menus, and Sprout AI. On the right, you can add a new delivery address, with optional latitude and longitude coordinates for ETA calculations.",
  },
  {
    id: "food-passport",
    title: "Food Passport & Achievements",
    clips: [
      { path: path.join(VIDEOS_DIR, "food-passport.mp4") },
      { path: path.join(SUPP_DIR, "food-passport-part2.mp4") },
    ],
    script:
      "Food Passport turns your real order history into a personal culinary milestone tracker. Open Food Passport from your Home dashboard or account dropdown. The statistics displayed here are calculated from completed orders recorded in your account. At the top, you can review your total orders, cuisines explored, and cities tasted across the six supported cities. Below, the achievement grid shows badges you have already unlocked alongside locked milestones with their exact requirements, giving you a clear view of your dining journey.",
  },
  {
    id: "savings-analytics",
    title: "Dining Savings & Spend Analytics",
    clips: [
      { path: path.join(VIDEOS_DIR, "savings-analytics.mp4") },
      { path: path.join(SUPP_DIR, "savings-analytics-part2.mp4") },
    ],
    script:
      "Dining Savings and Spend Analytics give you an honest breakdown of your food spending. Open Dining Savings from your account dropdown to view metrics calculated from your real, non-cancelled orders. The summary cards show your total spend, order count, average order value, and estimated delivery-fee savings—representing the thirty-five-rupee delivery fee waived on qualifying orders of four hundred ninety-nine rupees or more. Below, the monthly spending chart and restaurant breakdown help you spot trends and keep your dining budget on track.",
  },
];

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

async function synthesizeNarration(text, rawMp3, finalMp3) {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(text, { rate: RATE });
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
}

async function main() {
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  fs.mkdirSync(FINAL_VIDEOS_DIR, { recursive: true });
  fs.mkdirSync(RAW_AUDIO_DIR, { recursive: true });

  const manifest = [];

  for (const feat of FEATURES) {
    console.log(`\n▶ Producing [${feat.id}] ${feat.title}...`);
    const rawMp3 = path.join(RAW_AUDIO_DIR, `${feat.id}.raw.mp3`);
    const finalMp3 = path.join(AUDIO_DIR, `${feat.id}.mp3`);
    const finalMp4 = path.join(FINAL_VIDEOS_DIR, `${feat.id}.mp4`);

    await synthesizeNarration(feat.script, rawMp3, finalMp3);
    const audioInfo = await inspectMedia(finalMp3);

    // Measure total raw visual duration of clips
    let visualSum = 0;
    const args = ["-y"];
    const filterParts = [];

    for (let i = 0; i < feat.clips.length; i++) {
      const c = feat.clips[i];
      if (!fs.existsSync(c.path)) {
        throw new Error(`Missing clip: ${c.path}`);
      }
      if (c.start !== undefined) {
        args.push("-ss", String(c.start));
      }
      if (c.end !== undefined) {
        args.push("-to", String(c.end));
      }
      args.push("-i", c.path);

      if (c.start !== undefined && c.end !== undefined) {
        visualSum += c.end - c.start;
      } else {
        const info = await inspectMedia(c.path);
        visualSum += info.durationSec;
      }

      filterParts.push(
        `[${i}:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v${i}]`,
      );
    }

    const concatInputs = feat.clips.map((_, i) => `[v${i}]`).join("");
    const padTail = Math.max(0.5, audioInfo.durationSec + 0.6 - visualSum);
    const filterComplex = `${filterParts.join(";")};${concatInputs}concat=n=${feat.clips.length}:v=1:a=0,tpad=stop_mode=clone:stop_duration=${padTail.toFixed(2)}[vout]`;

    const audioInputIdx = feat.clips.length;
    args.push("-i", finalMp3);
    args.push(
      "-filter_complex",
      filterComplex,
      "-map",
      "[vout]",
      "-map",
      `${audioInputIdx}:a`,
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
    );

    await execFileAsync(ffmpegPath, args);
    const finalInfo = await inspectMedia(finalMp4);
    const sizeKb = Math.round(fs.statSync(finalMp4).size / 1024);

    console.log(
      `  ✓ ${feat.id}.mp4: ${finalInfo.durationSec.toFixed(2)}s | audio=${audioInfo.durationSec.toFixed(2)}s | ${finalInfo.resolution} ${finalInfo.fps}fps ${finalInfo.videoCodec}/${finalInfo.audioCodec} (${sizeKb} KB)`,
    );

    manifest.push({
      id: feat.id,
      title: feat.title,
      finalVideoPath: `/videos/final/${feat.id}.mp4`,
      audioPath: `/audio/features/${feat.id}.mp3`,
      durationSec: Number(finalInfo.durationSec.toFixed(2)),
      audioDurationSec: Number(audioInfo.durationSec.toFixed(2)),
      resolution: finalInfo.resolution,
      fps: finalInfo.fps,
      videoCodec: finalInfo.videoCodec,
      pixelFormat: finalInfo.pixelFormat,
      audioCodec: finalInfo.audioCodec,
      sizeKb,
      supplementalClips: feat.clips
        .filter((c) => c.path.includes("supplemental-clips"))
        .map((c) => path.basename(c.path)),
    });
  }

  fs.rmSync(RAW_AUDIO_DIR, { recursive: true, force: true });
  fs.writeFileSync(
    FINAL_MANIFEST_PATH,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        voice: VOICE,
        rate: RATE,
        features: manifest,
      },
      null,
      2,
    ),
  );
  console.log(`\nFinal production manifest written to ${FINAL_MANIFEST_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
