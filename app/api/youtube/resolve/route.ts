import { NextResponse } from "next/server";
import { parseYouTube, getYouTubeVideo, getYouTubePlaylist } from "@/lib/youtube";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const { url } = await req.json();
    if (!url || typeof url !== "string") return NextResponse.json({ error: "Missing url" }, { status: 400 });
    const target = parseYouTube(url);
    if (target.kind === "video") {
      const video = await getYouTubeVideo(target.id);
      return NextResponse.json({ kind: "video", results: [video] });
    }
    const pl = await getYouTubePlaylist(target.id);
    return NextResponse.json({ kind: "playlist", ...pl });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message || "Failed" }, { status: 422 });
  }
}
