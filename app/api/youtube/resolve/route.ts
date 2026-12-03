import { NextResponse } from "next/server";
import { getYouTubeVideo } from "@/lib/youtube";
import { youtubeId } from "@/lib/links";
export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  let url: unknown;
  try { ({ url } = await req.json()); } catch { return NextResponse.json({ error: "Send a valid video link." }, { status: 400 }); }
  if (typeof url !== "string" || url.length > 2048 || !youtubeId(url)) return NextResponse.json({ error: "Use a YouTube video or Shorts link. Playlists and channels aren't supported." }, { status: 400 });
  try {
    return NextResponse.json({ kind: "video", results: [await getYouTubeVideo(url)] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const friendly = /^(Live streams|This video|Unsupported video|Unable to read|YouTube is refusing)/.test(message) ? message : "YouTube couldn't provide this video right now. Try again later or use another public video.";
    return NextResponse.json({ error: friendly }, { status: 422 });
  }
}
