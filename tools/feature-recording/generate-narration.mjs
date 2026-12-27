import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { ROOT_DIR, VIDEOS_DIR } from "./recording-config.mjs";

const execFileAsync = promisify(execFile);

const AUDIO_OUT_DIR = path.join(ROOT_DIR, "frontend/public/audio/features");
const RAW_AUDIO_DIR = path.join(ROOT_DIR, "tools/feature-recording/.raw-audio");
const NARRATION_MANIFEST_PATH = path.join(
  ROOT_DIR,
  "tools/feature-recording/narration-manifest.json",
);

const VOICE = "en-US-AriaNeural";

const NARRATIONS = [
  {
    id: "restaurant-discovery",
    title: "Restaurant Discovery & Smart Filtering",
    route: "/restaurants",
    script:
      "Restaurant Discovery helps you find safe kitchens fast. Open Discover, search by dish or filter by city and cuisine, then open any matching restaurant for verified details.",
  },
  {
    id: "restaurant-map",
    title: "Interactive Restaurant Map",
    route: "/restaurants?view=map",
    script:
      "Need nearby options? Switch to the Map tab in Discover, tap any kitchen pin to inspect ratings and hours, and pick closer dining spots effortlessly.",
  },
  {
    id: "restaurant-details",
    title: "Menu Exploration & Allergen Transparency",
    route: "/restaurants/R001",
    script:
      "Menu Exploration keeps dining transparent. Open any restaurant to browse its menu, search dishes, check spice and Jain tags, and review declared allergen info before ordering.",
  },
  {
    id: "cart-ordering",
    title: "Smart Cart & Order Preview",
    route: "/restaurants/R001",
    script:
      "Ready to eat? Add safe dishes from the menu, open the Cart drawer, adjust quantities, and click Preview Order to verify your total and delivery ETA.",
  },
  {
    id: "order-tracking",
    title: "Live Order Tracking & Reorder",
    route: "/orders",
    script:
      "Track meals anytime on My Orders. Click Refresh to check live status stages, submit reviews, or reorder safely.",
  },
  {
    id: "favorites",
    title: "Favorites & Availability Alerts",
    route: "/favorites",
    script:
      "Save go-to spots with Favorites. Tap Favorite on any restaurant, then visit Favorites to manage saved picks and availability alerts.",
  },
  {
    id: "notifications",
    title: "Smart Notifications Center",
    route: "/orders",
    script:
      "Stay updated with Smart Notifications. Click the bell icon anytime to view order alerts.",
  },
  {
    id: "sprout-ai",
    title: "Sprout AI Dining Companion",
    route: "/explore",
    script:
      "Meet Sprout, your AI dining companion. Open the bottom-right launcher, ask in English or Hinglish, and get real, profile-safe dish recommendations.",
  },
  {
    id: "smart-dining-hub",
    title: "Smart Dining Hub",
    route: "/explore",
    script:
      "Explore AI Hub for smarter planning. Generate a budget meal plan, or switch to Fridge-to-Food to match ingredients into real dishes.",
  },
  {
    id: "group-dining",
    title: "Group Dining & Shared Cart",
    route: "/restaurants?group=start",
    script:
      "Ordering with friends? Click Start Group Order on any restaurant to create a shareable link. Friends join from their own browser, add their personal dishes, and everyone sees one synchronized shared cart with clear ownership before checkout.",
  },
  {
    id: "guided-group-poll",
    title: "Guided Group Dining Poll & Compatibility",
    route: "/restaurants?group=start",
    script:
      "Can't agree on food? Open the Guided Group Poll inside Group Dining to collect everyone's diet and spice preferences and preview group taste compatibility.",
  },
  {
    id: "profile-preferences",
    title: "Dietary Profile, Allergens & Addresses",
    route: "/profile",
    script:
      "Customize your Profile anytime. Set your diet, allergens, budget, and addresses for safer discovery.",
  },
  {
    id: "food-passport",
    title: "Food Passport & Achievements",
    route: "/passport",
    script:
      "Track your culinary journey in Food Passport. Open Passport to view cuisines explored, cities tasted, and badges earned from orders.",
  },
  {
    id: "savings-analytics",
    title: "Dining Savings & Spend Analytics",
    route: "/savings",
    script:
      "Monitor your food budget in Dining Savings. Open Savings from your account menu to review monthly spending and delivery fee savings.",
  },
];

async function getMediaDuration(filePath) {
  try {
    await execFileAsync(ffmpegPath, ["-i", filePath]);
  } catch (err) {
    const stderr = String(err.stderr || "");
    const match = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (match) {
      return (
        Number(match[1]) * 3600 +
        Number(match[2]) * 60 +
        Number(match[3])
      );
    }
  }
  throw new Error(`Could not determine duration for ${filePath}`);
}

async function synthesizeToFile(text, outPath, rateStr) {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(text, { rate: rateStr });
  await new Promise((resolve, reject) => {
    const writeStream = fs.createWriteStream(outPath);
    audioStream.pipe(writeStream);
    writeStream.on("finish", resolve);
    writeStream.on("error", reject);
    audioStream.on("error", reject);
  });
}

async function main() {
  fs.mkdirSync(AUDIO_OUT_DIR, { recursive: true });
  fs.mkdirSync(RAW_AUDIO_DIR, { recursive: true });

  const manifestEntries = [];

  for (const item of NARRATIONS) {
    const videoPath = path.join(VIDEOS_DIR, `${item.id}.mp4`);
    const videoDuration = await getMediaDuration(videoPath);
    const rawMp3 = path.join(RAW_AUDIO_DIR, `${item.id}.raw.mp3`);
    const finalMp3 = path.join(AUDIO_OUT_DIR, `${item.id}.mp3`);

    // Try +6% rate first for natural, crisp product-demo pacing; bump if needed to fit videoDuration - 0.15s
    const candidateRates = ["+6%", "+14%", "+22%", "+30%"];
    let chosenRate = candidateRates[0];
    let audioDuration = 0;

    for (const rate of candidateRates) {
      await synthesizeToFile(item.script, rawMp3, rate);
      audioDuration = await getMediaDuration(rawMp3);
      chosenRate = rate;
      if (audioDuration <= videoDuration - 0.15) {
        break;
      }
    }

    // Normalize loudness (-16 LUFS) and add tiny 0.15s lead-in padding if room permits
    const padSec = audioDuration <= videoDuration - 0.35 ? 0.15 : 0;
    const filterChain =
      padSec > 0
        ? `adelay=${Math.round(padSec * 1000)}|${Math.round(padSec * 1000)},loudnorm=I=-16:TP=-1.5:LRA=11`
        : "loudnorm=I=-16:TP=-1.5:LRA=11";

    await execFileAsync(ffmpegPath, [
      "-y",
      "-i",
      rawMp3,
      "-af",
      filterChain,
      "-c:a",
      "libmp3lame",
      "-b:a",
      "128k",
      "-ar",
      "44100",
      finalMp3,
    ]);

    const finalDuration = await getMediaDuration(finalMp3);
    const sizeKb = Math.round(fs.statSync(finalMp3).size / 1024);

    console.log(
      `✓ [${item.id}] video=${videoDuration.toFixed(2)}s, audio=${finalDuration.toFixed(2)}s, rate=${chosenRate}, size=${sizeKb}KB`,
    );

    manifestEntries.push({
      id: item.id,
      title: item.title,
      route: item.route,
      voice: VOICE,
      rate: chosenRate,
      videoPath: `/videos/features/${item.id}.mp4`,
      audioPath: `/audio/features/${item.id}.mp3`,
      videoDurationSec: Number(videoDuration.toFixed(2)),
      audioDurationSec: Number(finalDuration.toFixed(2)),
      fitsWithinVideo: finalDuration <= videoDuration,
      sizeKb,
      script: item.script,
    });
  }

  fs.rmSync(RAW_AUDIO_DIR, { recursive: true, force: true });
  fs.writeFileSync(
    NARRATION_MANIFEST_PATH,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        voice: VOICE,
        features: manifestEntries,
      },
      null,
      2,
    ),
  );
  console.log(`\nNarration manifest written to ${NARRATION_MANIFEST_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
