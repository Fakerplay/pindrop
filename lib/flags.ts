// YouTube needs yt-dlp and a home internet connection, so it's on for local
// development and off for hosted production builds (e.g. Vercel).
// Override with NEXT_PUBLIC_ENABLE_YOUTUBE=1 (force on) or =0 (force off).
const flag = process.env.NEXT_PUBLIC_ENABLE_YOUTUBE;
export const YOUTUBE_ENABLED = flag === "1" || flag === "true" || (flag === undefined && process.env.NODE_ENV === "development");
