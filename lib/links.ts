export type Platform = "pinterest" | "youtube";
const PIN_HOST = /^(?:www\.|[a-z]{2}\.)?pinterest\.(?:com|co\.uk|co\.in|com\.au|ca|de|fr|es|it|jp|pt|ch|at|nl|se|dk|nz|ru|kr|com\.mx|com\.br)$/i;
export function youtubeId(raw: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!["https:", "http:"].includes(u.protocol)) return null;
    const host = u.hostname.toLowerCase();
    let id: string | null = null;
    if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
    if (["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"].includes(host)) {
      id = u.pathname === "/watch" ? u.searchParams.get("v") : u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] || null;
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch { return null; }
}
export function normalizeLink(raw: string, platform: Platform): string | null {
  const clean = raw.trim().replace(/[).\]]+$/, "");
  if (platform === "youtube") { const id = youtubeId(clean); return id ? `https://www.youtube.com/watch?v=${id}` : null; }
  try {
    const u = new URL(/^https?:\/\//i.test(clean) ? clean : `https://${clean}`);
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) return null;
    if (u.hostname === "pin.it" && /^\/[^/]+\/?$/.test(u.pathname)) return `https://pin.it${u.pathname.replace(/\/$/, "")}`;
    if (!PIN_HOST.test(u.hostname)) return null;
    const pin = u.pathname.match(/^\/pin\/(?:[^/]*--)?(\d+)\/?$/);
    if (pin) return `https://www.pinterest.com/pin/${pin[1]}/`;
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length < 2 || parts.length > 3 || ["pin", "search", "ideas", "today", "settings", "business", "resource", "explore", "_"].includes(parts[0])) return null;
    return `https://www.pinterest.com/${parts.join("/")}/`;
  } catch { return null; }
}
export function analyzeLinks(text: string, platform: Platform) {
  const tokens = text.split(/[\s,;"'<>]+/).filter(Boolean);
  const links: string[] = [], seen = new Set<string>();
  let duplicates = 0, unsupported = 0;
  for (const token of tokens) {
    const link = normalizeLink(token, platform);
    if (!link) { unsupported++; continue; }
    if (seen.has(link)) { duplicates++; continue; }
    seen.add(link); links.push(link);
  }
  return { links, duplicates, unsupported };
}
