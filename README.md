# PinDrop: Pinterest and YouTube video downloader

Download Pinterest and YouTube videos one at a time or in bulk. Each source has its own tab (`/#pinterest`, `/#youtube`).

**Inputs:** pin URLs, pin.it short links, board URLs (including board sections), and .txt/.csv uploads containing links.
**YouTube inputs:** watch URLs, youtu.be links, Shorts and public playlists (up to 100 videos).
**Outputs:** individual MP4s (or M4A audio), or one ZIP of everything you select.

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
- `app/api/youtube/resolve` + `lib/youtube.ts`: reads video and playlist info with [youtubei.js](https://github.com/LuanRT/YouTube.js).
- `app/api/youtube/download`: streams the chosen format through the server (YouTube stream URLs only work from the IP that requested them).
- `lib/sources.ts`: per-tab copy, link matching and result mapping. Add a new source here and it gets its own tab.

## Hosted vs local
The YouTube tab is on with `npm run dev` and off in production builds (`npm run build` / Vercel), because YouTube blocks downloads from hosting servers. When it's off, the tab is hidden and the YouTube API routes return 404. Set `NEXT_PUBLIC_ENABLE_YOUTUBE=1` to force it on or `=0` to force it off (rebuild after changing it).

## YouTube setup (recommended)
YouTube downloads work best through yt-dlp. On a Mac:
```
brew install yt-dlp ffmpeg deno
```
Restart `npm run dev` afterwards. With ffmpeg you get up to 1080p MP4 with sound; without it, YouTube's combined files (usually 360p). Keep yt-dlp current with `brew upgrade yt-dlp` when YouTube downloads start failing. Set `YTDLP_PATH` / `FFMPEG_PATH` if they aren't on your PATH. Without yt-dlp, PinDrop falls back to youtubei.js, which YouTube often blocks.

## Optional settings
- `NEXT_PUBLIC_PINTEREST_EXAMPLE` / `NEXT_PUBLIC_YOUTUBE_EXAMPLE`: a link you have permission to use. When set, the tab shows a "Try an example" action that loads and runs it.

## Notes
- YouTube often blocks data-centre IPs (Vercel included) with a "confirm you're not a bot" check. The YouTube tab then shows that message; running PinDrop locally works.
- Only public pins and boards work.
- When Pinterest refuses its board API (common for logged-out requests), PinDrop reads the public board page instead, which only includes the first page of pins (about 25).
- Boards are capped at 300 pins per scan. Change `limit` in `getBoardVideos` to raise it.
- If a deployed instance starts returning errors, Pinterest may be rate-limiting Vercel's IPs. Running locally always works.
