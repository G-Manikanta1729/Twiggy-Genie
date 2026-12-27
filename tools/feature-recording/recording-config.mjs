import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, "../..");
export const VIDEOS_DIR = path.join(ROOT_DIR, "frontend/public/videos/features");
export const POSTERS_DIR = path.join(ROOT_DIR, "frontend/public/videos/posters");
export const RAW_VIDEOS_DIR = path.join(__dirname, ".raw-videos");
export const MANIFEST_PATH = path.join(__dirname, "recording-manifest.json");

export const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:5173";
export const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:4000";

export const CHROME_EXECUTABLE =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

export const VIEWPORT = { width: 1280, height: 720 };

// Dedicated demo account (created/verified via /api/auth/register or /api/auth/login)
export const DEMO_USER = {
  name: "Genie Demo",
  email: "genie.demo.showcase@twiggygenie.local",
  password: "DemoShowcase!2026",
  city: "Bengaluru",
  diet: "veg",
  allergens: ["peanuts"],
  budget: 800,
};

export const DEMO_GUEST = {
  name: "Aarav Guest",
};
