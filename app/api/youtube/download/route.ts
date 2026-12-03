// Streams a YouTube download through our server. Uses yt-dlp when installed,
// otherwise youtubei.js (stream URLs only work from the IP that requested them).
import { YOUTUBE_ENABLED } from "@/lib/flags";
import { yt } from "@/lib/youtube";
import { capabilities, ytdlpDownload } from "@/lib/ytdlp";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

const disabled = () => new Response("YouTube downloads are turned off on this server", { status: 404 });

export async function GET(req: Request) {
  if (!YOUTUBE_ENABLED) return disabled();
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id") || "";
  const f = searchParams.get("f") || "";
  if (!/^[\w-]{11}$/.test(id) || !/^(best|muxed|audio|\d+)$/.test(f)) return new Response("Bad request", { status: 400 });
  const base = (searchParams.get("name") || `youtube-${id}`).replace(/[^\w\-. ]+/g, "").replace(/\.(mp4|m4a|webm)$/, "").slice(0, 80) || `youtube-${id}`;
  const inline = searchParams.get("inline") === "1";

  const respond = (stream: ReadableStream, ext: string, size?: number) => {
    const headers = new Headers({ "Content-Type": ext === "m4a" ? "audio/mp4" : ext === "webm" ? "video/webm" : "video/mp4", "Cache-Control": "no-store" });
    if (size) headers.set("Content-Length", String(size));
    if (!inline) headers.set("Content-Disposition", `attachment; filename="${base}.${ext}"`);
    return new Response(stream, { status: 200, headers });
  };

  try {
    if (!/^\d+$/.test(f)) {
      if (!(await capabilities()).ytdlp) return new Response("yt-dlp is not installed", { status: 501 });
      const { stream, size, ext } = await ytdlpDownload(id, f);
      return respond(stream, ext, size);
    }
    const itag = Number(f);
    const api = await yt();
    const info = await api.getBasicInfo(id);
    const format = info.chooseFormat({ itag, type: "video+audio", format: "any" });
    const stream = await info.download({ itag, type: "video+audio", format: "any" });
    return respond(stream as unknown as ReadableStream, format.mime_type.startsWith("audio/") ? "m4a" : "mp4", format.content_length);
  } catch (e) {
    return new Response(`Download failed: ${(e as Error).message}`, { status: 502 });
  }
}
