// YouTube via the yt-dlp command-line tool (preferred when it's installed).
// Install on a Mac with:  brew install yt-dlp ffmpeg
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import type { YtFormat, YtVideo } from "./youtube";

const run = promisify(execFile);
const BIN = process.env.YTDLP_PATH || "yt-dlp";
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

let caps: Promise<{ ytdlp: boolean; ffmpeg: boolean }> | null = null;
export function capabilities() {
  if (!caps) {
    const has = (bin: string, arg: string) => run(bin, [arg], { timeout: 10000 }).then(() => true, () => false);
    caps = Promise.all([has(BIN, "--version"), has(FFMPEG, "-version")]).then(([ytdlp, ffmpeg]) => ({ ytdlp, ffmpeg }));
  }
  return caps;
}

// Format keys the client sends back to the download route.
const SELECTORS: Record<string, string> = {
  best: "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/bv*[height<=1080]+ba/b[ext=mp4]/b",
  muxed: "b[ext=mp4][acodec!=none][vcodec!=none]/b",
  audio: "ba[ext=m4a]/ba",
};

function cleanError(stderr: string) {
  const line = stderr.split("\n").reverse().find((l) => /ERROR/.test(l)) || stderr.trim().split("\n").pop() || "yt-dlp failed";
  const msg = line.replace(/^ERROR:\s*(\[[^\]]+\]\s*[\w-]+:\s*)?/, "");
  if (/not a bot|sign in to confirm/i.test(msg)) return "YouTube asked to confirm you're not a bot. Try again later, or update yt-dlp with: brew upgrade yt-dlp";
  return msg;
}

async function ytdlp(args: string[], timeout = 90000) {
  try {
    const { stdout } = await run(BIN, ["--no-warnings", "--no-playlist", ...args], { timeout, maxBuffer: 64 * 1024 * 1024 });
    return stdout;
  } catch (e) {
    throw new Error(cleanError((e as { stderr?: string }).stderr || (e as Error).message));
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toVideo(j: any, ffmpeg: boolean): YtVideo {
  const fmts: YtFormat[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const list: any[] = j.formats || [];
  const maxH = Math.max(0, ...list.filter((f) => f.vcodec && f.vcodec !== "none" && (f.height || 0) <= 1080).map((f) => f.height || 0));
  const muxedH = Math.max(0, ...list.filter((f) => f.vcodec !== "none" && f.acodec !== "none" && f.ext === "mp4").map((f) => f.height || 0));
  if (ffmpeg && maxH) fmts.push({ id: "best", label: `${maxH}p MP4`, ext: "mp4", kind: "video" });
  else fmts.push({ id: "muxed", label: muxedH ? `${muxedH}p MP4` : "MP4", ext: "mp4", kind: "video" });
  fmts.push({ id: "audio", label: "Audio only (M4A)", ext: "m4a", kind: "audio" });
  const thumb = j.thumbnail || j.thumbnails?.slice(-1)[0]?.url;
  return {
    id: j.id,
    title: (j.title || "").trim().slice(0, 120) || `Video ${j.id}`,
    author: j.uploader || j.channel,
    thumbnail: thumb,
    duration: j.duration ? j.duration * 1000 : undefined,
    link: j.webpage_url || `https://www.youtube.com/watch?v=${j.id}`,
    formats: fmts,
  };
}

export async function ytdlpVideo(id: string): Promise<YtVideo> {
  const { ffmpeg } = await capabilities();
  const out = await ytdlp(["-J", `https://www.youtube.com/watch?v=${id}`]);
  return toVideo(JSON.parse(out), ffmpeg);
}

export async function ytdlpPlaylist(id: string, limit = 100) {
  const { ffmpeg } = await capabilities();
  const out = await ytdlp(["-J", "--flat-playlist", "--yes-playlist", "--playlist-end", String(limit), `https://www.youtube.com/playlist?list=${id}`]);
  const j = JSON.parse(out);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const entries: any[] = (j.entries || []).filter((e: any) => e?.id && /^[\w-]{11}$/.test(e.id));
  const results = entries.map((e) =>
    toVideo({ ...e, thumbnail: e.thumbnails?.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${e.id}/hqdefault.jpg`, formats: [] }, ffmpeg)
  );
  // Flat entries carry no format list, so label by capability.
  for (const r of results) r.formats[0] = ffmpeg ? { id: "best", label: "Best MP4 (≤1080p)", ext: "mp4", kind: "video" } : { id: "muxed", label: "MP4", ext: "mp4", kind: "video" };
  return { playlistName: j.title || "Playlist", scanned: entries.length, results };
}

// Downloads to a temp folder (merging needs a real file), then streams it and cleans up.
export async function ytdlpDownload(id: string, key: string) {
  const selector = SELECTORS[key];
  if (!selector) throw new Error("Unknown format");
  const dir = await mkdtemp(path.join(tmpdir(), "pindrop-"));
  const args = ["--no-warnings", "--no-playlist", "--no-part", "-f", selector, "-o", path.join(dir, "%(id)s.%(ext)s")];
  if (key === "best") args.push("--merge-output-format", "mp4");
  args.push(`https://www.youtube.com/watch?v=${id}`);

  await new Promise<void>((resolve, reject) => {
    const p = spawn(BIN, args);
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(cleanError(err)))));
  }).catch(async (e) => {
    await rm(dir, { recursive: true, force: true });
    throw e;
  });

  const file = (await readdir(dir)).find((f) => !f.endsWith(".part") && !f.endsWith(".ytdl"));
  if (!file) {
    await rm(dir, { recursive: true, force: true });
    throw new Error("yt-dlp finished but no file was written");
  }
  const full = path.join(dir, file);
  const { size } = await stat(full);
  const node = createReadStream(full);
  node.on("close", () => rm(dir, { recursive: true, force: true }));
  return { stream: Readable.toWeb(node) as unknown as ReadableStream, size, ext: path.extname(file).slice(1) };
}
