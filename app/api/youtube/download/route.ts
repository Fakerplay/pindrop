// Streams a YouTube format through our server. Stream URLs are tied to the IP
// that requested them, so the browser can't fetch them directly.
import { yt } from "@/lib/youtube";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id") || "";
  const itag = Number(searchParams.get("itag"));
  if (!/^[\w-]{11}$/.test(id) || !Number.isInteger(itag)) return new Response("Bad request", { status: 400 });
  const raw = (searchParams.get("name") || `youtube-${id}`).replace(/[^\w\-. ]+/g, "").slice(0, 80) || `youtube-${id}`;

  try {
    const api = await yt();
    const info = await api.getBasicInfo(id);
    const format = info.chooseFormat({ itag, type: "video+audio", format: "any" });
    const ext = format.mime_type.startsWith("audio/") ? "m4a" : "mp4";
    const stream = await info.download({ itag, type: "video+audio", format: "any" });
    const headers = new Headers({
      "Content-Type": format.mime_type.split(";")[0] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    if (format.content_length) headers.set("Content-Length", String(format.content_length));
    if (searchParams.get("inline") !== "1") {
      const name = raw.endsWith(`.${ext}`) ? raw : `${raw.replace(/\.(mp4|m4a)$/, "")}.${ext}`;
      headers.set("Content-Disposition", `attachment; filename="${name}"`);
    }
    return new Response(stream as unknown as ReadableStream, { status: 200, headers });
  } catch (e) {
    return new Response(`Download failed: ${(e as Error).message}`, { status: 502 });
  }
}
