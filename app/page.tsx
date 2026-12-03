"use client";

import { useEffect, useState } from "react";
import Downloader from "./Downloader";
import { SOURCES, type Source } from "@/lib/sources";

// Pixel-art pin with a download arrow, drawn on a 10×10 grid.
const PIN_ROWS = [[3, 6], [2, 7], [1, 8], [1, 8], [1, 8], [1, 8], [1, 8], [2, 7], [3, 6], [4, 5]];
const ARROW = new Set(["4,2", "5,2", "4,3", "5,3", "3,4", "4,4", "5,4", "6,4", "4,5", "5,5"]);

function Mark() {
  const cells: React.ReactElement[] = [];
  PIN_ROWS.forEach(([a, b], y) => {
    for (let x = a; x <= b; x++) {
      cells.push(<rect key={`${x},${y}`} x={x} y={y} width="1" height="1" fill={ARROW.has(`${x},${y}`) ? "var(--bg)" : "currentColor"} />);
    }
  });
  return (
    <svg className="mark" width="30" height="30" viewBox="0 0 10 10" shapeRendering="crispEdges" aria-hidden="true">
      {cells}
    </svg>
  );
}

export default function Home() {
  const [tab, setTab] = useState<Source["id"]>("pinterest");

  // Keep the tab in the URL hash so /#youtube can be shared.
  useEffect(() => {
    const sync = () => {
      const h = window.location.hash.slice(1);
      if (SOURCES.some((s) => s.id === h)) setTab(h as Source["id"]);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  function choose(id: Source["id"]) {
    setTab(id);
    history.replaceState(null, "", `#${id}`);
  }

  return (
    <main className="wrap">
      <header className="top">
        <div className="brand">
          <Mark />
          <span className="wordmark">PinDrop</span>
        </div>
        <span className="hud"><span className="hudSub">Video downloader</span><span className="coin"><span className="blink">Insert link</span></span></span>
      </header>

      {SOURCES.length > 1 && (
      <div className="tabsRow">
      <div className="tabs" role="tablist" aria-label="Video source">
        {SOURCES.map((s) => (
          <button
            key={s.id}
            role="tab"
            id={`tab-${s.id}`}
            aria-selected={tab === s.id}
            aria-controls={`panel-${s.id}`}
            className={`tab ${tab === s.id ? "on" : ""}`}
            onClick={() => choose(s.id)}
          >
            {s.tab}
          </button>
        ))}
      </div>
      </div>
      )}

      {/* Both panels stay mounted so each tab keeps its own links and results. */}
      {SOURCES.map((s) => (
        <div key={s.id} role="tabpanel" id={`panel-${s.id}`} aria-labelledby={`tab-${s.id}`} hidden={tab !== s.id}>
          <Downloader source={s} others={SOURCES.filter((o) => o.id !== s.id)} onSwitch={choose} />
        </div>
      ))}

      <footer className="muted small foot">
        Works with public content only. Download only what you own or have permission to use, and follow each platform&apos;s terms.
      </footer>
    </main>
  );
}
