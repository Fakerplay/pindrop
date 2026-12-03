// YouTube extraction helpers (server-side only)
import vm from "node:vm";
import { Innertube, Platform, UniversalCache } from "youtubei.js";
import { capabilities, ytdlpPlaylist, ytdlpVideo } from "./ytdlp";

// youtubei.js needs a JS evaluator to decipher stream URLs. Run the player
// snippet in a fresh V8 context rather than with eval in our own scope.
Platform.shim.eval = (data, env) => {
  const args = [env.n, env.sp, env.sig].map((v) => JSON.stringify(v ?? "")).join(", ");
  return vm.runInNewContext(`${data.output}\nprocess(${args})`, { URL, URLSearchParams, decodeURIComponent, encodeURIComponent }, { timeout: 2000 });
};

let client: Promise<Innertube> | null = null;
export function yt() {
  if (!client) {
    client = Innertube.create({ cache: new UniversalCache(false), generate_session_locally: true, retrieve_player: true }).catch((e) => {
      client = null;
      throw e;
    });
  }
  return client;
}

// ---------- input parsing ----------

export type YtTarget = { kind: "video"; id: string } | { kind: "playlist"; id: string };

export function parseYouTube(raw: string): YtTarget {
  let input = raw.trim();
  if (/^[\w-]{11}$/.test(input)) return { kind: "video", id: input };
  if (!/^https?:\/\//i.test(input)) input = "https://" + input;
  const url = new URL(input);
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  if (host === "youtu.be") {
    const id = url.pathname.slice(1, 12);
    if (/^[\w-]{11}$/.test(id)) return { kind: "video", id };
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const v = url.searchParams.get("v");
    if (v && /^[\w-]{11}$/.test(v)) return { kind: "video", id: v };
    const path = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/);
    if (path) return { kind: "video", id: path[1] };
    const list = url.searchParams.get("list");
    if (list) return { kind: "playlist", id: list };
  }
  throw new Error("Couldn't recognise this link — use a video, Shorts or playlist URL");
}

// ---------- videos ----------

export type YtFormat = { id: string; label: string; ext: "mp4" | "m4a"; kind: "video" | "audio"; size?: number };
export type YtVideo = { id: string; title: string; author?: string; thumbnail?: string; duration?: number; link: string; formats: YtFormat[] };

export async function getYouTubeVideo(id: string): Promise<YtVideo> {
  if ((await capabilities()).ytdlp) return ytdlpVideo(id);
  const api = await yt();
  const info = await api.getBasicInfo(id);
  const status = info.playability_status?.status;
  if (status && status !== "OK") {
    const reason = info.playability_status?.reason || `Video unavailable (${status})`;
    if (/not a bot|sign in to confirm/i.test(reason)) {
      throw new Error("YouTube is blocking these requests. Install yt-dlp (brew install yt-dlp ffmpeg) and restart PinDrop.");
    }
    throw new Error(reason);
  }

  const sd = info.streaming_data;
  const formats: YtFormat[] = [];
  // Progressive MP4s carry video and audio in one file — the only kind we can serve without remuxing.
  const muxed = (sd?.formats || []).filter((f) => f.mime_type.startsWith("video/mp4") && f.has_audio);
  muxed.sort((a, b) => (b.height || 0) - (a.height || 0));
  for (const f of muxed) {
    formats.push({ id: String(f.itag), label: `${f.quality_label || f.height + "p"} MP4`, ext: "mp4", kind: "video", size: f.content_length });
  }
  const audio = (sd?.adaptive_formats || [])
    .filter((f) => f.mime_type.startsWith("audio/mp4") && f.has_audio && !f.has_video)
    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
  if (audio) formats.push({ id: String(audio.itag), label: "Audio only (M4A)", ext: "m4a", kind: "audio", size: audio.content_length });
  if (!formats.length) throw new Error("No downloadable format for this video");

  const d = info.basic_info;
  const thumbs = d.thumbnail || [];
  return {
    id,
    title: (d.title || "").trim().slice(0, 120) || `Video ${id}`,
    author: d.author,
    thumbnail: thumbs.sort((a, b) => b.width - a.width).find((t) => t.width <= 1280)?.url || thumbs[0]?.url,
    duration: d.duration ? d.duration * 1000 : undefined,
    link: `https://www.youtube.com/watch?v=${id}`,
    formats,
  };
}

export async function getYouTubePlaylist(id: string, limit = 100) {
  if ((await capabilities()).ytdlp) return ytdlpPlaylist(id, limit);
  const api = await yt();
  let page = await api.getPlaylist(id);
  const ids: string[] = [];
  const collect = () => {
    for (const v of page.videos) {
      const vid = (v as { id?: string }).id;
      if (vid && /^[\w-]{11}$/.test(vid) && !ids.includes(vid)) ids.push(vid);
    }
  };
  collect();
  while (page.has_continuation && ids.length < limit) {
    page = await page.getContinuation();
    collect();
  }
  const results: YtVideo[] = [];
  const list = ids.slice(0, limit);
  for (let i = 0; i < list.length; i += 5) {
    const batch = await Promise.allSettled(list.slice(i, i + 5).map(getYouTubeVideo));
    for (const b of batch) if (b.status === "fulfilled") results.push(b.value);
  }
  return { playlistName: page.info?.title || "Playlist", scanned: ids.length, results };
}
