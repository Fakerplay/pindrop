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
- If a deployed instance starts returning errors, Pinterest may be rate-limiting Vercel's IPs. Running locally always works.
