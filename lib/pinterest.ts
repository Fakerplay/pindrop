// Pinterest extraction helpers (server-side only)

export type Clip = { url: string; width?: number; height?: number; duration?: number };
export type PinResult = { pinId: string; title: string; thumbnail?: string; link: string; clips: Clip[] };

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const BASE = "https://www.pinterest.com";

async function resource(name: string, options: Record<string, unknown>, sourceUrl = "/") {
  const qs = new URLSearchParams({
    source_url: sourceUrl,
    data: JSON.stringify({ options, context: {} }),
  });
  const res = await fetch(`${BASE}/resource/${name}/get/?${qs}`, {
    headers: {
      "User-Agent": UA,
      Accept: "application/json, text/javascript, */*; q=0.01",
      "X-Requested-With": "XMLHttpRequest",
      "X-Pinterest-AppState": "active",
      Referer: BASE + "/",
    },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${name} returned ${res.status}`);
  const json = await res.json();
  return json?.resource_response;
}

// ---------- input parsing ----------

export type Target =
  | { kind: "pin"; id: string }
  | { kind: "board"; username: string; slug: string; section?: string };

const RESERVED = new Set(["pin", "search", "ideas", "today", "settings", "business", "_", "resource", "explore"]);

export async function parseTarget(raw: string): Promise<Target> {
  let input = raw.trim();
  if (/^\d{6,}$/.test(input)) return { kind: "pin", id: input };
  if (!/^https?:\/\//i.test(input)) input = "https://" + input;

  let url = new URL(input);
  // Short links (pin.it/xxxx) → follow redirects
  if (/(^|\.)pin\.it$/i.test(url.hostname)) {
    const res = await fetch(url, { redirect: "follow", headers: { "User-Agent": UA } });
    url = new URL(res.url);
    // Some short links land on an intermediate URL with the real one in a query param
    const inner = url.searchParams.get("url");
    if (inner) url = new URL(inner);
  }
  if (!/pinterest\./i.test(url.hostname)) throw new Error("Not a Pinterest link");

  const pin = url.pathname.match(/\/pin\/(?:[^/]*--)?(\d+)/);
  if (pin) return { kind: "pin", id: pin[1] };

  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length >= 2 && !RESERVED.has(parts[0])) {
    return { kind: "board", username: parts[0], slug: parts[1], section: parts[2] };
  }
  throw new Error("Couldn't recognise this link — use a pin or board URL");
}

// ---------- video picking ----------

type VideoList = Record<string, { url?: string; width?: number; height?: number; duration?: number }>;

function hlsToMp4(u: string) {
  // v1.pinimg.com/videos/mc/hls/ab/cd/ef/hash.m3u8 → .../720p/ab/cd/ef/hash.mp4
  return u.replace(/\/hls\//, "/720p/").replace(/\.m3u8(\?.*)?$/, ".mp4");
}

export function bestFromList(list?: VideoList | null): Clip | null {
  if (!list) return null;
  const entries = Object.values(list).filter((v) => v && v.url);
  const mp4 = entries.filter((v) => /\.mp4(\?|$)/.test(v.url!));
  if (mp4.length) {
    const best = mp4.sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0))[0];
    return { url: best.url!, width: best.width, height: best.height, duration: best.duration };
  }
  const hls = entries.find((v) => /\.m3u8/.test(v.url!));
  if (hls) return { url: hlsToMp4(hls.url!), width: hls.width, height: hls.height, duration: hls.duration };
  return null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function clipsFromPin(pin: any): Clip[] {
  const clips: Clip[] = [];
  const main = bestFromList(pin?.videos?.video_list);
  if (main) clips.push(main);
  // Idea / story pins: one clip per page
  const pages = pin?.story_pin_data?.pages || [];
  for (const page of pages) {
    for (const block of page?.blocks || []) {
      const c = bestFromList(block?.video?.video_list);
      if (c) clips.push(c);
    }
  }
  // Carousel / other nested shapes — last resort deep scan
  if (!clips.length) deepScan(pin, clips);
  const seen = new Set<string>();
  return clips.filter((c) => (seen.has(c.url) ? false : (seen.add(c.url), true)));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function deepScan(obj: any, out: Clip[], depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 8) return;
  if (obj.video_list) {
    const c = bestFromList(obj.video_list);
    if (c) out.push(c);
    return;
  }
  for (const v of Object.values(obj)) deepScan(v, out, depth + 1);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toResult(pin: any, id: string, clips: Clip[]): PinResult {
  return {
    pinId: id,
    title: (pin?.title || pin?.grid_title || pin?.description || "").trim().slice(0, 120) || `Pin ${id}`,
    thumbnail: pin?.images?.["736x"]?.url || pin?.images?.orig?.url || pin?.images?.["474x"]?.url,
    link: `${BASE}/pin/${id}/`,
    clips,
  };
}

// ---------- pins ----------

export async function getPin(id: string): Promise<PinResult> {
  let pin: unknown = null;
  try {
    const r = await resource("PinResource", { id, field_set_key: "detailed" }, `/pin/${id}/`);
    pin = r?.data;
    const clips = clipsFromPin(pin);
    if (clips.length) return toResult(pin, id, clips);
  } catch {
    /* fall through to HTML scrape */
  }
  return scrapePinHtml(id, pin);
}

async function scrapePinHtml(id: string, apiPin: unknown): Promise<PinResult> {
  const res = await fetch(`${BASE}/pin/${id}/`, { headers: { "User-Agent": UA, Accept: "text/html" }, cache: "no-store" });
  if (!res.ok) throw new Error(`Pin page returned ${res.status}`);
  const html = (await res.text()).replace(/\\u002F/g, "/").replace(/\\\//g, "/");
  const mp4s = [...new Set(html.match(/https:\/\/v\d*\.pinimg\.com\/videos\/[^"'\s\\]+?\.mp4/g) || [])];
  const m3u8 = [...new Set(html.match(/https:\/\/v\d*\.pinimg\.com\/videos\/[^"'\s\\]+?\.m3u8/g) || [])];
  const rank = (u: string) => (/\/720p\//.test(u) ? 3 : /expMp4|t1\//.test(u) ? 2 : 1);
  let urls = mp4s.sort((a, b) => rank(b) - rank(a));
  if (!urls.length) urls = m3u8.map(hlsToMp4);
  // keep only best per video hash
  const byHash = new Map<string, string>();
  for (const u of urls) {
    const h = u.split("/").pop()!.replace(/\.\w+$/, "");
    if (!byHash.has(h)) byHash.set(h, u);
  }
  const clips = [...byHash.values()].map((url) => ({ url }));
  if (!clips.length) throw new Error("No video found on this pin");
  const title = html.match(/<title[^>]*>([^<]*)<\/title>/)?.[1]?.replace(/\s*\|\s*Pinterest.*$/, "") || "";
  const thumb = html.match(/property="og:image"\s+content="([^"]+)"/)?.[1];
  const r = toResult(apiPin || { title }, id, clips);
  if (!r.thumbnail && thumb) r.thumbnail = thumb;
  return r;
}

// ---------- boards ----------

export async function getBoardVideos(t: Extract<Target, { kind: "board" }>, limit = 300) {
  try {
    return await getBoardVideosApi(t, limit);
  } catch (e) {
    // Pinterest often refuses its resource API for logged-out requests (403).
    // Fall back to the public board page, which embeds the first page of pins.
    try {
      return await scrapeBoardHtml(t);
    } catch {
      throw e;
    }
  }
}

async function scrapeBoardHtml(t: Extract<Target, { kind: "board" }>) {
  const path = `/${t.username}/${t.slug}/${t.section ? t.section + "/" : ""}`;
  const res = await fetch(BASE + path, { headers: { "User-Agent": UA, Accept: "text/html" }, cache: "no-store" });
  if (!res.ok) throw new Error(`Board page returned ${res.status}`);
  const html = await res.text();
  const raw = html.match(/<script[^>]*id="__PWS_INITIAL_PROPS__"[^>]*>([\s\S]*?)<\/script>/)?.[1]
    || html.match(/<script[^>]*id="__PWS_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!raw) throw new Error("Couldn't read the board page");
  const data = JSON.parse(raw);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pins = new Map<string, any>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const walk = (o: any, depth = 0) => {
    if (!o || typeof o !== "object" || depth > 40) return;
    if (Array.isArray(o)) return o.forEach((x) => walk(x, depth + 1));
    if (o.type === "pin" && typeof o.id === "string") pins.set(o.id, { ...(pins.get(o.id) || {}), ...o });
    for (const v of Object.values(o)) walk(v, depth + 1);
  };
  walk(data);

  const boardName =
    html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/)?.[1]?.replace(/\s*\|.*$/, "") || t.slug.replace(/-/g, " ");
  const results: PinResult[] = [];
  let n = 0;
  for (const [id, p] of pins) {
    let clips = clipsFromPin(p);
    if (!clips.length && /^\d+$/.test(id) && (p.story_pin_data_id || p.is_video)) {
      try { clips = (await getPin(id)).clips; } catch { /* skip */ }
    }
    if (!clips.length) continue;
    n++;
    const numeric = /^\d+$/.test(id);
    const title = (p.title || p.grid_title || p.description || "").trim().slice(0, 120) || `${boardName} ${n}`;
    results.push({
      pinId: numeric ? id : `${t.slug}-${n}`,
      title,
      thumbnail: p.images?.["736x"]?.url || p.images?.orig?.url || p.images?.["474x"]?.url,
      link: numeric ? `${BASE}/pin/${id}/` : BASE + path,
      clips,
    });
  }
  if (!results.length) throw new Error("No videos found on this board page");
  return { boardName, scanned: pins.size, results, partial: true };
}

async function getBoardVideosApi(t: Extract<Target, { kind: "board" }>, limit = 300) {
  const board = await resource(
    "BoardResource",
    { username: t.username, slug: t.slug, field_set_key: "detailed" },
    `/${t.username}/${t.slug}/`
  );
  const boardId = board?.data?.id;
  if (!boardId) throw new Error("Board not found (is it public?)");

  let feedName = "BoardFeedResource";
  let baseOpts: Record<string, unknown> = { board_id: boardId, page_size: 25, board_url: `/${t.username}/${t.slug}/` };
  if (t.section) {
    const sec = await resource(
      "BoardSectionResource",
      { board_slug: t.slug, username: t.username, section_slug: t.section },
      `/${t.username}/${t.slug}/${t.section}/`
    );
    const sectionId = sec?.data?.id;
    if (sectionId) {
      feedName = "BoardSectionPinsResource";
      baseOpts = { section_id: sectionId, page_size: 25 };
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pins: any[] = [];
  let bookmark: string | undefined;
  for (let page = 0; page < 40 && pins.length < limit; page++) {
    const r = await resource(feedName, { ...baseOpts, ...(bookmark ? { bookmarks: [bookmark] } : {}) }, `/${t.username}/${t.slug}/`);
    const data = (r?.data || []).filter((p: { type?: string; id?: string }) => p?.id && (!p.type || p.type === "pin"));
    pins.push(...data);
    bookmark = r?.bookmark;
    if (!bookmark || bookmark === "-end-" || !data.length) break;
  }

  const results: PinResult[] = [];
  const needsDetail: string[] = [];
  for (const p of pins.slice(0, limit)) {
    const clips = clipsFromPin(p);
    if (clips.length) results.push(toResult(p, p.id, clips));
    else if (p.is_video || p.videos || p.story_pin_data_id || p.story_pin_data) needsDetail.push(p.id);
  }
  // Idea pins in feeds often lack video data → fetch details, 5 at a time
  for (let i = 0; i < needsDetail.length; i += 5) {
    const batch = await Promise.allSettled(needsDetail.slice(i, i + 5).map(getPin));
    for (const b of batch) if (b.status === "fulfilled" && b.value.clips.length) results.push(b.value);
  }
  return { boardName: board?.data?.name || t.slug, scanned: pins.length, results };
}
