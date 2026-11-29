"use client";

import { useMemo, useRef, useState } from "react";
import JSZip from "jszip";

type Clip = { url: string; width?: number; height?: number; duration?: number };
type Pin = { pinId: string; title: string; thumbnail?: string; link: string; clips: Clip[] };
type Item = { key: string; pin: Pin; clip: Clip; index: number; source: string };
type Job = { input: string; status: "queued" | "working" | "done" | "error"; note?: string };

const URL_RE = /(https?:\/\/[^\s,;"'<>]+|(?:www\.)?pinterest\.[a-z.]+\/[^\s,;"'<>]+|pin\.it\/[^\s,;"'<>]+)/gi;

function extractLinks(text: string) {
  const found = text.match(URL_RE) || [];
  return [...new Set(found.map((s) => s.replace(/[).\]]+$/, "")).filter((s) => /pinterest\.|pin\.it/i.test(s)))];
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "clip";
const fileName = (it: Item) => `${slug(it.pin.title)}-${it.pin.pinId}${it.pin.clips.length > 1 ? `-${it.index + 1}` : ""}.mp4`;
const proxy = (it: Item, inline = false) =>
  `/api/download?url=${encodeURIComponent(it.clip.url)}&name=${encodeURIComponent(fileName(it))}${inline ? "&inline=1" : ""}`;
const fmtDur = (ms?: number) => {
  if (!ms) return "";
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export default function Home() {
  const [text, setText] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [zipProgress, setZipProgress] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const links = useMemo(() => extractLinks(text), [text]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const content = await f.text();
    const found = extractLinks(content);
    setText((t) => [t.trim(), ...found].filter(Boolean).join("\n"));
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
          const res = await fetch("/api/resolve", {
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
    setZipProgress("Building ZIP…");
    const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `pinterest-videos-${new Date().toISOString().slice(0, 10)}.zip`;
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
    <main className="wrap">
      <header className="top">
        <div className="brand">
          <span className="dot" /> PinDrop
        </div>
        <span className="muted">Pinterest video downloader</span>
      </header>

      <section className="hero">
        <h1>Download Pinterest videos, one or a hundred.</h1>
        <p className="muted">Paste pin links, pin.it short links, or a whole board URL. One per line.</p>
      </section>

      <section className="card input">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={"https://www.pinterest.com/pin/1234567890/\nhttps://pin.it/abc123\nhttps://www.pinterest.com/username/board-name/"}
          spellCheck={false}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) fetchAll();
          }}
        />
        <div className="row">
          <div className="row gap">
            <button className="ghost" onClick={() => fileRef.current?.click()}>Upload .txt / .csv</button>
            <input ref={fileRef} type="file" accept=".txt,.csv,text/plain,text/csv" hidden onChange={onFile} />
            <span className="muted small">{links.length ? `${links.length} link${links.length === 1 ? "" : "s"} detected` : "No links yet"}</span>
          </div>
          <button className="primary" disabled={!links.length || busy} onClick={fetchAll}>
            {busy ? "Fetching…" : "Fetch videos"}
          </button>
        </div>
      </section>

      {jobs.length > 0 && (
        <section className="jobs">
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
                <div className="media" onClick={() => toggle(it.key)}>
                  <video
                    src={it.clip.url}
                    poster={it.pin.thumbnail}
                    muted
                    loop
                    playsInline
                    preload="none"
                    onMouseEnter={(e) => e.currentTarget.play().catch(() => {})}
                    onMouseLeave={(e) => e.currentTarget.pause()}
                  />
                  <input type="checkbox" className="tick" checked={selected.has(it.key)} readOnly />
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

      <footer className="muted small foot">
        Works with public pins and boards. Only download content you have the right to use.
      </footer>
    </main>
  );
}
