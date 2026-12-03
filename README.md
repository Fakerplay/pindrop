# PinDrop: Pinterest video downloader

Download Pinterest video clips one at a time or in bulk.

**Inputs:** pin URLs, pin.it short links, board URLs (including board sections), and .txt/.csv uploads containing links.
**Outputs:** individual MP4s, or one ZIP of everything you select.

## Deploy to Vercel (about 2 minutes)
1. Push this folder to a new GitHub repo.
2. Go to vercel.com → Add New → Project → import the repo → Deploy. No env vars needed.

Or with the CLI: `npm i -g vercel && vercel --prod`

## Run locally
```
npm install
npm run dev     # http://localhost:3000
```

## How it works
- `app/api/resolve`: turns a link into video URLs using Pinterest's public web endpoints, with an HTML-scrape fallback.
- `app/api/download`: an edge stream proxy for the pinimg.com CDN only, so files save with clean names and can be zipped.
- `lib/pinterest.ts`: all the extraction logic. If Pinterest changes its markup, this is the only file to edit.

## Notes
- Only public pins and boards work.
- Boards are capped at 300 pins per scan. Change `limit` in `getBoardVideos` to raise it.
- If a deployed instance starts returning errors, Pinterest may be rate-limiting Vercel's IPs. Try again later; availability depends on Pinterest.

## Pinterest + YouTube workspace

The tabs keep independent inputs, selections and results. Inputs accept text/CSV,
normalize supported URL variants and report duplicate/unsupported entries. The
responsive form has persistent labels, keyboard-accessible tabs, focus states and
platform-specific instructions.

YouTube uses `youtubei.js` to resolve public videos and Shorts. Player transforms
run in an isolated QuickJS WASM context with memory/time limits. The download
endpoint accepts a validated video ID (never arbitrary URLs), selects H.264 MP4 up
to 1080p plus AAC audio, and uses `ffmpeg-static` to mux both into a streaming MP4
without transcoding. Videos are capped at 20 minutes and live streams, playlists,
private/restricted videos and DRM formats are unsupported. The binary is included
in Vercel's function trace. No API key or login cookies are required.

YouTube may refuse requests from hosting providers or change its player behavior.
A successful build is not proof that YouTube downloads work from the deployment.
Before promoting a preview, verify an actual MP4 download with both audio and video
on the deployment. Long downloads are also subject to Vercel plan/runtime limits.
Do not bypass YouTube access controls when a source is unavailable.

Validation: `npm test` (Node 22.6+), then `npm run build`.
