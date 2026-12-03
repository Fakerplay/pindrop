"use client";

import { useEffect, useState } from "react";
import Downloader from "./Downloader";
import { SOURCES, type Source } from "@/lib/sources";

function Mark() {
  // A map pin that doubles as a drop: the point is the download direction.
  return (
    <svg className="mark" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.5c-4.3 0-7.5 3.2-7.5 7.4 0 4.6 4.6 9 6.6 11.1.5.5 1.3.5 1.8 0 2-2.1 6.6-6.5 6.6-11.1 0-4.2-3.2-7.4-7.5-7.4Z" fill="currentColor" />
      <path d="M12 6.8v5.6m0 0-2.4-2.3m2.4 2.3 2.4-2.3" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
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
        <span className="muted small">Video downloader</span>
      </header>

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
