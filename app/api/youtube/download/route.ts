import { spawn } from "node:child_process";
import { Readable } from "node:stream";
import ffmpeg from "ffmpeg-static";
import { getYouTubeStreams } from "@/lib/youtube";
export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const id = params.get("id") || "";
  if (!/^[\w-]{11}$/.test(id)) return new Response("Invalid video ID", { status: 400 });
  const name = (params.get("name") || `youtube-${id}.mp4`).replace(/[^\w. -]/g, "").slice(0, 100);
  try {
    const { videoUrl, audioUrl } = await getYouTubeStreams(`https://www.youtube.com/watch?v=${id}`);
    if (!ffmpeg) throw new Error("Video processing unavailable");
    const args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-rw_timeout", "20000000", "-i", videoUrl];
    if (audioUrl) args.push("-rw_timeout", "20000000", "-i", audioUrl, "-map", "0:v:0", "-map", "1:a:0");
    args.push("-c", "copy", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1");
    const child = spawn(ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"] });
    const stop = () => { child.kill("SIGKILL"); };
    const timer = setTimeout(stop, 240000);
    req.signal.addEventListener("abort", stop, { once: true });
    child.stderr.resume();
    const cleanup = () => { clearTimeout(timer); req.signal.removeEventListener("abort", stop); };
    child.once("error", (error) => { cleanup(); child.stdout.destroy(error); });
    child.once("close", (code) => { cleanup(); if (code !== 0) child.stdout.destroy(new Error("Video download failed")); });
    child.stdout.once("close", stop);
    // Wait until media actually arrives, so source failures become a proper HTTP
    // error instead of saving a zero-byte MP4. readable doesn't consume bytes.
    await new Promise<void>((resolve, reject) => {
      const ready = () => { if (!child.stdout.readableLength) { failed(); return; } remove(); resolve(); };
      const failed = () => { remove(); reject(new Error("Video source unavailable")); };
      const remove = () => { child.stdout.off("readable", ready); child.off("error", failed); child.off("close", failed); child.stdout.off("error", failed); };
      child.stdout.once("readable", ready); child.stdout.once("error", failed); child.once("error", failed); child.once("close", failed);
    });
    const headers = new Headers({ "Content-Type": "video/mp4", "Cache-Control": "no-store" });
    if (params.get("inline") !== "1") headers.set("Content-Disposition", `attachment; filename="${name}"`);
    return new Response(Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>, { headers });
  } catch {
    return new Response("YouTube couldn't provide this download. Find the video again and retry.", { status: 502 });
  }
}
