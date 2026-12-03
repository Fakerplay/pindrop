import { YOUTUBE_ENABLED } from "./flags";

// Client-side description of each download source. The Downloader component
// renders the same UI for every source from this config.

export type Item = {
  key: string;
  title: string;
  subtitle?: string;
  link: string;
  thumbnail?: string;
  previewUrl?: string; // playable in the browser (Pinterest only)
  duration?: number; // ms
  dims?: string;
  fileName: string;
  downloadUrl: (inline?: boolean) => string;
};

export type Resolved = { items: Item[]; note: string };

export type LinkSummary = {
  links: string[]; // unique supported links, in order
  duplicates: number;
  unsupported: string[];
  hasText: boolean; // anything typed at all
};

export type Source = {
  id: "pinterest" | "youtube";
  tab: string;
  headline: [string, string];
  intro: string;
  label: string;
  placeholder: string;
  helper: string;
  noun: string; // "Pinterest link"
  example?: string;
  help: { title: string; steps: string[] };
  isSupported: (url: string) => boolean;
  resolve: (url: string) => Promise<Resolved>;
  zipName: string;
};

// ---------- shared helpers ----------

const URL_RE = /(https?:\/\/[^\s,;"'<>]+|(?:www\.|m\.)?[a-z0-9-]+\.[a-z.]{2,}\/[^\s,;"'<>]*)/gi;

export function summarise(text: string, source: Source): LinkSummary {
  const found = (text.match(URL_RE) || []).map((s) => s.replace(/[).\]]+$/, ""));
  const seen = new Set<string>();
  const links: string[] = [];
  const unsupported: string[] = [];
  let duplicates = 0;
  for (const raw of found) {
    if (!source.isSupported(raw)) {
      unsupported.push(raw);
      continue;
    }
    // Hosts are case-insensitive; pin.it codes and YouTube IDs are not.
    const bare = raw.replace(/^https?:\/\//i, "").replace(/^(www|m)\./i, "").replace(/\/+$/, "");
    const cut = bare.search(/[/?#]/);
    const norm = cut < 0 ? bare.toLowerCase() : bare.slice(0, cut).toLowerCase() + bare.slice(cut);
    if (seen.has(norm)) duplicates++;
    else {
      seen.add(norm);
      links.push(raw);
    }
  }
  return { links, duplicates, unsupported, hasText: text.trim().length > 0 };
}

export const slug = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "clip";

export const fmtDur = (ms?: number) => {
  if (!ms) return "";
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

async function post<T>(endpoint: string, url: string): Promise<T> {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Failed");
  return data;
}

// ---------- Pinterest ----------

type PinClip = { url: string; width?: number; height?: number; duration?: number };
type Pin = { pinId: string; title: string; thumbnail?: string; link: string; clips: PinClip[] };

export const pinterest: Source = {
  id: "pinterest",
  tab: "Pinterest",
  headline: ["Download Pinterest videos.", "One or a hundred."],
  intro: "Paste pins, short links or whole boards, one per line.",
  label: "Paste Pinterest links",
  placeholder: "https://pin.it/abc123",
  helper: "Pins, short links and public boards supported",
  noun: "Pinterest link",
  // Set NEXT_PUBLIC_PINTEREST_EXAMPLE to a public pin you have permission to use.
  example: process.env.NEXT_PUBLIC_PINTEREST_EXAMPLE || undefined,
  help: {
    title: "Where do I find the link?",
    steps: [
      "On a pin, tap Share (the arrow icon) and choose Copy link. That gives you a pin.it short link.",
      "On desktop, open the pin and copy the address from your browser bar. It looks like pinterest.com/pin/…",
      "For a whole board, open the board and copy its address, such as pinterest.com/username/board-name. The board must be public.",
    ],
  },
  isSupported: (u) => /(^|\/\/|\.)(pinterest\.[a-z.]+|pin\.it)\//i.test(u) || /^(www\.)?pinterest\.|^pin\.it/i.test(u),
  zipName: "pinterest-videos",
  async resolve(url) {
    const data = await post<{ kind: string; results: Pin[]; boardName?: string; scanned?: number; partial?: boolean }>("/api/resolve", url);
    const items: Item[] = (data.results || []).flatMap((pin) =>
      pin.clips.map((clip, index) => {
        const fileName = `${slug(pin.title)}${/^\d+$/.test(pin.pinId) ? `-${pin.pinId}` : ""}${pin.clips.length > 1 ? `-${index + 1}` : ""}.mp4`;
        return {
          key: `pin:${pin.pinId}:${index}`,
          title: pin.title + (pin.clips.length > 1 ? ` · ${index + 1}/${pin.clips.length}` : ""),
          link: pin.link,
          thumbnail: pin.thumbnail,
          previewUrl: clip.url,
          duration: clip.duration,
          dims: clip.height ? `${clip.width}×${clip.height}` : "MP4",
          fileName,
          downloadUrl: (inline) =>
            `/api/download?url=${encodeURIComponent(clip.url)}&name=${encodeURIComponent(fileName)}${inline ? "&inline=1" : ""}`,
        };
      })
    );
    const n = items.length;
    const note =
      data.kind === "board"
        ? `${data.boardName}: ${plural(n, "video")} from ${data.scanned} pins${data.partial ? " (first page only)" : ""}`
        : n ? plural(n, "clip") : "No video found";
    return { items, note };
  },
};

// ---------- YouTube ----------

type YtFormat = { id: string; label: string; ext: "mp4" | "m4a"; kind: "video" | "audio"; size?: number };
type YtVideo = { id: string; title: string; author?: string; thumbnail?: string; duration?: number; link: string; formats: YtFormat[] };

export const youtube: Source = {
  id: "youtube",
  tab: "YouTube",
  headline: ["Download YouTube videos.", "One or a hundred."],
  intro: "Paste videos, Shorts or playlists, one per line.",
  label: "Paste YouTube links",
  placeholder: "https://youtu.be/abc123xyz00",
  helper: "Videos, Shorts and public playlists supported",
  noun: "YouTube link",
  // Set NEXT_PUBLIC_YOUTUBE_EXAMPLE to a video you have permission to download (e.g. your own or Creative Commons).
  example: process.env.NEXT_PUBLIC_YOUTUBE_EXAMPLE || undefined,
  help: {
    title: "Where do I find the link?",
    steps: [
      "On a video or Short, tap Share and choose Copy link. That gives you a youtu.be link.",
      "On desktop, copy the address from your browser bar. It looks like youtube.com/watch?v=…",
      "For a playlist, open it and copy the address with list= in it. The playlist must be public or unlisted.",
    ],
  },
  isSupported: (u) => /(^|\/\/|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)\//i.test(u) || /^(www\.|m\.)?(youtube\.com|youtu\.be)/i.test(u),
  zipName: "youtube-videos",
  async resolve(url) {
    const data = await post<{ kind: string; results: YtVideo[]; playlistName?: string; scanned?: number }>("/api/youtube/resolve", url);
    const items: Item[] = (data.results || []).flatMap((v) => {
      const fmt = v.formats.find((f) => f.kind === "video") || v.formats[0];
      if (!fmt) return [];
      const fileName = `${slug(v.title)}-${v.id}.${fmt.ext}`;
      return [{
        key: `yt:${v.id}`,
        title: v.title,
        subtitle: v.author,
        link: v.link,
        thumbnail: v.thumbnail,
        duration: v.duration,
        dims: fmt.label,
        fileName,
        downloadUrl: (inline?: boolean) =>
          `/api/youtube/download?id=${v.id}&f=${fmt.id}&name=${encodeURIComponent(fileName)}${inline ? "&inline=1" : ""}`,
      }];
    });
    const n = items.length;
    const note = data.kind === "playlist"
      ? `${data.playlistName}: ${plural(n, "video")} of ${data.scanned}`
      : n ? `Ready · ${items[0].dims}` : "No video found";
    return { items, note };
  },
};

export const SOURCES = YOUTUBE_ENABLED ? [pinterest, youtube] : [pinterest];
