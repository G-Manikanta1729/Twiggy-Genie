# Twiggy Genie — Feature Recording Tooling

Isolated browser-recording utility using `playwright-core` (against system Google Chrome) and `ffmpeg-static` to capture genuine 1280×720 H.264 MP4 demonstrations and WebP posters for the Feature Experience Center.

## Usage

1. Ensure the backend (`http://localhost:4000`) and frontend (`http://localhost:5173`) are running.
2. Install dependencies inside this folder only:
   ```bash
   npm install
   ```
3. Run the recorder:
   ```bash
   npm run record
   ```

Outputs are written to:
- `frontend/public/videos/features/*.mp4`
- `frontend/public/videos/posters/*.webp`
- `tools/feature-recording/recording-manifest.json`
