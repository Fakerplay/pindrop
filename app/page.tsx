"use client";

import { useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { analyzeLinks, type Platform } from "@/lib/links";

type Clip = { url: string; width?: number; height?: number; duration?: number };
type Pin = { pinId: string; title: string; thumbnail?: string; link: string; clips: Clip[] };
type Item = { key: string; pin: Pin; clip: Clip; index: number; source: string };
type Job = { input: string; status: "queued" | "working" | "done" | "error"; note?: string };

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "clip";
const fileName = (it: Item) => `${slug(it.pin.title)}-${it.pin.pinId}${it.pin.clips.length > 1 ? `-${it.index + 1}` : ""}.mp4`;
const proxy = (it: Item, inline = false) =>
  it.pin.pinId.startsWith("yt-") ? `/api/youtube/download?id=${encodeURIComponent(it.pin.pinId.slice(3))}&name=${encodeURIComponent(fileName(it))}${inline ? "&inline=1" : ""}` :
  `/api/download?url=${encodeURIComponent(it.clip.url)}&name=${encodeURIComponent(fileName(it))}${inline ? "&inline=1" : ""}`;
const fmtDur = (ms?: number) => {
  if (!ms) return "";
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export default function Home() {
  const [platform, setPlatform] = useState<Platform>("pinterest");
  return <main className="wrap">
    <header className="top"><a className="brand" href="/" aria-label="PinDrop home"><svg width="28" height="32" viewBox="0 0 28 32" fill="none" aria-hidden="true"><path d="M14 2C14 2 3 13 3 19a11 11 0 0 0 22 0C25 13 14 2 14 2Z" fill="currentColor"/><path d="M14 14v10m-4-4 4 4 4-4" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg><span>PinDrop</span></a><span className="muted tagline">Good references. Within reach.</span></header>
    <div className="tabs" role="tablist" aria-label="Video platform">
      {(["pinterest", "youtube"] as Platform[]).map((p, i) => <button key={p} id={`${p}-tab`} role="tab" aria-selected={platform === p} aria-controls={`${p}-panel`} tabIndex={platform === p ? 0 : -1} onClick={() => setPlatform(p)} onKeyDown={(e) => {
        if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) { e.preventDefault(); const next = e.key === "Home" ? "pinterest" : e.key === "End" ? "youtube" : i === 0 ? "youtube" : "pinterest"; setPlatform(next); document.getElementById(`${next}-tab`)?.focus(); }
      }}>{p === "pinterest" ? "Pinterest" : "YouTube"}</button>)}
    </div>
    {(["pinterest", "youtube"] as Platform[]).map(p => <section key={p} id={`${p}-panel`} role="tabpanel" aria-labelledby={`${p}-tab`} hidden={platform !== p}><Downloader platform={p}/></section>)}
    <footer className="muted small foot">Only download content you own or have permission to use.</footer>
  </main>;
}

function Downloader({ platform }: { platform: Platform }) {
  const platformName = platform === "pinterest" ? "Pinterest" : "YouTube";
  const [text, setText] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [zipProgress, setZipProgress] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const analysis = useMemo(() => analyzeLinks(text, platform), [text, platform]);
  const { links } = analysis;

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const content = await f.text();
    setText((t) => [t.trim(), content.trim()].filter(Boolean).join("\n"));
    e.target.value = "";
  }

  async function fetchAll() {
    if (!links.length || busy) return;
    setBusy(true);
    const queue: Job[] = links.map((input) => ({ input, status: "queued" }));
    setJobs(queue);
    const update = (i: number, patch: Partial<Job>) =>
      setJobs((js) => js.map((j, k) => (k === i ? { ...j, ...patch } : j)));

    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length) {
        const i = cursor++;
        update(i, { status: "working" });
        try {
          const res = await fetch(platform === "youtube" ? "/api/youtube/resolve" : "/api/resolve", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: queue[i].input }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Failed");
          const pins: Pin[] = data.results || [];
          const newItems: Item[] = pins.flatMap((pin) =>
            pin.clips.map((clip, index) => ({ key: `${pin.pinId}:${index}`, pin, clip, index, source: queue[i].input }))
          );
          setItems((prev) => {
            const have = new Set(prev.map((p) => p.key));
            return [...prev, ...newItems.filter((n) => !have.has(n.key))];
          });
          setSelected((s) => new Set([...s, ...newItems.map((n) => n.key)]));
          const n = newItems.length;
          update(i, {
            status: n ? "done" : "error",
            note: data.kind === "board"
              ? `${data.boardName}: ${n} video${n === 1 ? "" : "s"} from ${data.scanned} pins`
              : n ? `${n} clip${n === 1 ? "" : "s"}` : "No video found",
          });
        } catch (err) {
          update(i, { status: "error", note: (err as Error).message });
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setBusy(false);
  }

  function toggle(key: string) {
    setSelected((s) => {
      const n = new Set(s);
      n.has(key) ? n.delete(key) : n.add(key);
      return n;
    });
  }
  const allSelected = items.length > 0 && selected.size === items.length;
  const chosen = items.filter((i) => selected.has(i.key));

  function downloadOne(it: Item) {
    const a = document.createElement("a");
    a.href = proxy(it);
    a.download = fileName(it);
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function downloadEach() {
    for (const it of chosen) {
      downloadOne(it);
      await new Promise((r) => setTimeout(r, 700)); // browsers throttle rapid multi-downloads
    }
  }

  async function downloadZip() {
    if (!chosen.length) return;
    const zip = new JSZip();
    let done = 0;
    let failed = 0;
    setZipProgress(`Fetching 0 / ${chosen.length}`);
    const queue = [...chosen];
    const worker = async () => {
      while (queue.length) {
        const it = queue.shift()!;
        try {
          const res = await fetch(proxy(it, true));
          if (!res.ok) throw new Error();
          zip.file(fileName(it), await res.arrayBuffer());
        } catch {
          failed++;
        }
        setZipProgress(`Fetching ${++done} / ${chosen.length}`);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (failed === chosen.length) { setZipProgress("No videos downloaded. Find the videos again and retry."); return; }
    setZipProgress("Building ZIP…");
    const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${platform}-videos-${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    setZipProgress(failed ? `Done — ${failed} clip(s) failed` : null);
  }

  function clearAll() {
    setItems([]);
    setSelected(new Set());
    setJobs([]);
  }

  return (
    <>
      <section className="hero">
        <h1>Download {platformName} videos.<br/><span>One or a hundred.</span></h1>
        <p className="muted">Your next reference is a link away. Find it, preview it, save it.</p>
      </section>
      <section className="card input" aria-label={`${platformName} links`}>
        <label className="inputLabel" htmlFor={`${platform}-links`}>Paste {platformName} links</label>
        <p id={`${platform}-hint`} className="muted small helper">{platform === "pinterest" ? "Pins, pin.it short links and public boards supported." : "Public videos and Shorts up to 20 minutes. No playlists."} One per line.</p>
        <textarea id={`${platform}-links`} aria-describedby={`${platform}-hint ${platform}-feedback`}
          value={text} rows={Math.min(10, Math.max(4, text.split("\n").length))}
          onChange={(e) => setText(e.target.value)}
          placeholder={platform === "pinterest" ? "https://pinterest.com/pin/…" : "https://youtube.com/watch?v=…"}
          spellCheck={false}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); fetchAll(); } }}
        />
        <div id={`${platform}-feedback`} className={`feedback small ${analysis.unsupported ? "warning" : "muted"}`} role="status" aria-live="polite">
          {!text.trim() ? "Add a link to get started" : <>{links.length} unique {platformName} link{links.length === 1 ? "" : "s"}{analysis.duplicates > 0 && ` · ${analysis.duplicates} duplicate${analysis.duplicates === 1 ? "" : "s"} removed`}{analysis.unsupported > 0 && ` · ${analysis.unsupported} unsupported entr${analysis.unsupported === 1 ? "y" : "ies"} ignored`}{!links.length && ` — paste a valid ${platformName} link.`}</>}
        </div>
        <div className="row inputActions">
          <button className="ghost" onClick={() => fileRef.current?.click()}>Upload .txt / .csv</button>
          <input ref={fileRef} type="file" accept=".txt,.csv,text/plain,text/csv" hidden onChange={onFile} />
          <button className="primary findButton" disabled={!links.length || busy} onClick={fetchAll}>{busy ? "Finding videos…" : "Find videos"}</button>
        </div>
        <p className="muted small previewHint">Preview and select videos before downloading.</p>
      </section>
      <details className="help"><summary>Where do I find the link?</summary><p>{platform === "pinterest" ? "Open a pin in Pinterest, choose Share, then Copy link. For a public board, copy its URL from your browser’s address bar." : "Open a video or Short in YouTube, choose Share, then Copy link. Paste it above. Playlist and channel links are not supported."}</p><p>For several videos, paste one link per line or upload a text/CSV file containing links. Duplicate links are automatically removed.</p></details>
      {platform === "youtube" && <p className="muted small youtubeNote">Downloads include sound. Available quality depends on the video; private, restricted and live streams are not supported.</p>}
      {jobs.length > 0 && (
        <section className="jobs" aria-label="Video lookup progress" aria-live="polite">
          {jobs.map((j, i) => (
            <div key={i} className={`job ${j.status}`}>
              <span className="pill">{j.status === "working" ? "…" : j.status === "done" ? "✓" : j.status === "error" ? "!" : "·"}</span>
              <span className="jobUrl">{j.input}</span>
              <span className="muted small">{j.note}</span>
            </div>
          ))}
        </section>
      )}

      {items.length > 0 && (
        <>
          <section className="toolbar">
            <label className="check">
              <input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(items.map((i) => i.key)))} />
              {selected.size} of {items.length} selected
            </label>
            <div className="row gap">
              {zipProgress && <span className="muted small">{zipProgress}</span>}
              <button className="ghost" onClick={clearAll}>Clear</button>
              <button className="ghost" disabled={!chosen.length} onClick={downloadEach}>Download separately</button>
              <button className="primary" disabled={!chosen.length || !!zipProgress?.startsWith("Fetch") || zipProgress === "Building ZIP…"} onClick={downloadZip}>
                Download ZIP ({chosen.length})
              </button>
            </div>
          </section>

          <section className="grid">
            {items.map((it) => (
              <article key={it.key} className={`tile ${selected.has(it.key) ? "on" : ""}`}>
                <div className={`media ${platform === "youtube" ? "landscape" : ""}`}>
                  <video
                    src={it.clip.url}
                    poster={it.pin.thumbnail}
                    muted
                    loop
                    playsInline
                    preload="none"
                    controls={platform === "youtube"}
                    onMouseEnter={(e) => { if (platform === "pinterest") e.currentTarget.play().catch(() => {}); }}
                    onMouseLeave={(e) => e.currentTarget.pause()}
                  />
                  <input type="checkbox" className="tick" aria-label={`Select ${it.pin.title}`} checked={selected.has(it.key)} onChange={() => toggle(it.key)} />
                  {it.clip.duration ? <span className="dur">{fmtDur(it.clip.duration)}</span> : null}
                </div>
                <div className="meta">
                  <a href={it.pin.link} target="_blank" rel="noreferrer" className="title" title={it.pin.title}>
                    {it.pin.title}
                    {it.pin.clips.length > 1 ? ` · ${it.index + 1}/${it.pin.clips.length}` : ""}
                  </a>
                  <div className="row">
                    <span className="muted small">{it.clip.height ? `${it.clip.width}×${it.clip.height}` : "MP4"}</span>
                    <button className="link" onClick={() => downloadOne(it)}>Download</button>
                  </div>
                </div>
              </article>
            ))}
          </section>
        </>
      )}

    </>
  );
}
