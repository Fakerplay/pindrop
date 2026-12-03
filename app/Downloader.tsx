"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { fmtDur, summarise, type Item, type Source } from "@/lib/sources";

type Job = { input: string; status: "queued" | "working" | "done" | "error"; note?: string };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const MIN_ROWS = 4;
const MAX_ROWS = 14;

// Segmented pixel progress bar (purely visual).
function Segments({ done, total, count = 12 }: { done: number; total: number; count?: number }) {
  const filled = total ? Math.round((done / total) * count) : 0;
  return (
    <span className="segments" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
      {Array.from({ length: count }, (_, i) => <i key={i} className={i < filled ? "on" : ""} />)}
    </span>
  );
}

export default function Downloader({ source, others, onSwitch }: { source: Source; others: Source[]; onSwitch: (id: Source["id"]) => void }) {
  const [text, setText] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [zipProgress, setZipProgress] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  const summary = useMemo(() => summarise(text, source), [text, source]);
  const { links } = summary;

  // Start at four lines, grow with bulk input, then scroll.
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const line = parseFloat(getComputedStyle(el).lineHeight) || 22;
    const pad = 24;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, line * MIN_ROWS + pad), line * MAX_ROWS + pad)}px`;
  }, [text]);

  // Unsupported links that belong to another tab get a pointer there.
  const elsewhere = others.find((o) => summary.unsupported.some((u) => o.isSupported(u)));

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const content = await f.text();
    const found = summarise(content, source).links;
    setText((t) => [t.trim(), ...found].filter(Boolean).join("\n"));
    e.target.value = "";
  }

  async function findAll(list = links) {
    if (!list.length || busy) return;
    setBusy(true);
    const queue: Job[] = list.map((input) => ({ input, status: "queued" }));
    setJobs(queue);
    const update = (i: number, patch: Partial<Job>) => setJobs((js) => js.map((j, k) => (k === i ? { ...j, ...patch } : j)));

    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length) {
        const i = cursor++;
        update(i, { status: "working" });
        try {
          const { items: found, note } = await source.resolve(queue[i].input);
          setItems((prev) => {
            const have = new Set(prev.map((p) => p.key));
            return [...prev, ...found.filter((n) => !have.has(n.key))];
          });
          setSelected((s) => new Set([...s, ...found.map((n) => n.key)]));
          update(i, { status: found.length ? "done" : "error", note });
        } catch (err) {
          update(i, { status: "error", note: (err as Error).message });
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setBusy(false);
  }

  function tryExample() {
    if (!source.example) return;
    setText(source.example);
    findAll([source.example]);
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
    a.href = it.downloadUrl();
    a.download = it.fileName;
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
          const res = await fetch(it.downloadUrl(true));
          if (!res.ok) throw new Error();
          zip.file(it.fileName, await res.arrayBuffer());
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
    a.download = `${source.zipName}-${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    setZipProgress(failed ? `Done — ${failed} file(s) failed` : null);
  }

  function clearAll() {
    setItems([]);
    setSelected(new Set());
    setJobs([]);
  }

  // ---------- link summary line ----------
  const parts: string[] = [];
  if (links.length) parts.push(`${links.length} unique ${source.noun}${links.length === 1 ? "" : "s"}`);
  if (summary.duplicates) parts.push(`${plural(summary.duplicates, "duplicate")} removed`);
  if (summary.unsupported.length) parts.push(plural(summary.unsupported.length, "unsupported link"));
  const status = !summary.hasText
    ? { tone: "muted", text: "No links yet" }
    : parts.length
      ? { tone: links.length ? "ok" : "warn", text: parts.join(" · ") }
      : { tone: "warn", text: `No ${source.noun} found. Paste a full link, like ${source.placeholder}` };

  const inputId = `links-${source.id}`;
  const helperId = `${inputId}-helper`;
  const statusId = `${inputId}-status`;

  return (
    <>
      <section className="hero">
        <h1>
          {source.headline[0]}
          <br />
          <span className="muted-h">{source.headline[1]}</span>
        </h1>
        <p className="muted">{source.intro}</p>
      </section>

      <section className="card input">
        <div className="labelRow">
          <label htmlFor={inputId} className="label">{source.label}</label>
          {source.example && (
            <button type="button" className="link small" onClick={tryExample} disabled={busy}>Try an example</button>
          )}
        </div>
        <textarea
          id={inputId}
          ref={areaRef}
          rows={MIN_ROWS}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={source.placeholder}
          spellCheck={false}
          aria-describedby={`${helperId} ${statusId}`}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) findAll();
          }}
        />
        <p id={helperId} className="muted small helper">{source.helper}. One per line, or upload a .txt / .csv.</p>

        <div className="row actions">
          <div className="row gap">
            <button type="button" className="ghost" onClick={() => fileRef.current?.click()}>Upload .txt / .csv</button>
            <input ref={fileRef} type="file" accept=".txt,.csv,text/plain,text/csv" hidden onChange={onFile} />
            <span id={statusId} className={`small status ${status.tone}`} aria-live="polite" title={summary.unsupported.join("\n") || undefined}>
              {status.text}
              {elsewhere && (
                <>
                  {" · "}
                  <button type="button" className="link small" onClick={() => onSwitch(elsewhere.id)}>
                    {elsewhere.tab} links go in the {elsewhere.tab} tab
                  </button>
                </>
              )}
            </span>
          </div>
          <div className="cta">
            <button type="button" className="primary find" disabled={!links.length || busy} onClick={() => findAll()}>
              {busy ? "Finding…" : "Find videos"}
            </button>
            <span className="muted small">« Preview videos before downloading »</span>
          </div>
        </div>

        <details className="help">
          <summary>{source.help.title}</summary>
          <ol>
            {source.help.steps.map((s) => <li key={s}>{s}</li>)}
          </ol>
        </details>
      </section>

      {jobs.length > 0 && (
        <section className="jobs">
          <div className="jobsHead">
            <span className="px-label">{busy ? "⌛ Loading…" : "★ Scan complete"}</span>
            <Segments done={jobs.filter((j) => j.status === "done" || j.status === "error").length} total={jobs.length} />
          </div>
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
              {zipProgress && (
                <span className="zipProg">
                  {(() => {
                    const m = zipProgress.match(/(\d+) \/ (\d+)/);
                    return m ? <Segments done={+m[1]} total={+m[2]} count={8} /> : null;
                  })()}
                  <span className="muted small">{zipProgress}</span>
                </span>
              )}
              <button className="ghost" onClick={clearAll}>Clear</button>
              <button className="ghost" disabled={!chosen.length} onClick={downloadEach}>Download separately</button>
              <button className="primary zip" disabled={!chosen.length || !!zipProgress?.startsWith("Fetch") || zipProgress === "Building ZIP…"} onClick={downloadZip}>
                Download ZIP ({chosen.length})
              </button>
            </div>
          </section>

          <section className={`grid ${source.id}`}>
            {items.map((it) => (
              <article key={it.key} className={`tile ${selected.has(it.key) ? "on" : ""}`}>
                <div className="media" onClick={() => toggle(it.key)}>
                  {it.previewUrl ? (
                    <video
                      src={it.previewUrl}
                      poster={it.thumbnail}
                      muted
                      loop
                      playsInline
                      preload="none"
                      onMouseEnter={(e) => e.currentTarget.play().catch(() => {})}
                      onMouseLeave={(e) => e.currentTarget.pause()}
                    />
                  ) : it.thumbnail ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={it.thumbnail} alt="" loading="lazy" />
                  ) : null}
                  <input type="checkbox" className="tick" checked={selected.has(it.key)} readOnly aria-label={`Select ${it.title}`} />
                  {it.duration ? <span className="dur">{fmtDur(it.duration)}</span> : null}
                </div>
                <div className="meta">
                  <a href={it.link} target="_blank" rel="noreferrer" className="title" title={it.title}>{it.title}</a>
                  {it.subtitle && <span className="muted small ellipsis">{it.subtitle}</span>}
                  <div className="row">
                    <span className="muted small">{it.dims}</span>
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
