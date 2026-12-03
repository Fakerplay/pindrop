// Streams a pinimg video through our domain so the browser can save it with a filename
// and so the client can bundle clips into a ZIP (bypasses CORS).
export const runtime = "edge";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const target = searchParams.get("url");
  const name = (searchParams.get("name") || "pinterest-video").replace(/[^\w\-. ]+/g, "").slice(0, 80) || "pinterest-video";
  if (!target) return new Response("Missing url", { status: 400 });

  let u: URL;
  try { u = new URL(target); } catch { return new Response("Bad url", { status: 400 }); }
  // Only proxy the supported media CDNs — never act as an open proxy
  if (u.protocol !== "https:" || !/(^|\.)pinimg\.com$/i.test(u.hostname)) {
    return new Response("Host not allowed", { status: 403 });
  }

  const upstream = await fetch(u, { redirect: "error", signal: AbortSignal.timeout(30000), headers: { Referer: "https://www.pinterest.com/", "User-Agent": "Mozilla/5.0" } });
  if (!upstream.ok || !upstream.body) return new Response(`Upstream ${upstream.status}`, { status: 502 });

  const headers = new Headers({
    "Content-Type": upstream.headers.get("content-type") || "video/mp4",
    "Cache-Control": "public, max-age=86400",
  });
  const len = upstream.headers.get("content-length");
  if (len) headers.set("Content-Length", len);
  if (searchParams.get("inline") !== "1") {
    headers.set("Content-Disposition", `attachment; filename="${name.endsWith(".mp4") ? name : name + ".mp4"}"`);
  }
  return new Response(upstream.body, { status: 200, headers });
}
