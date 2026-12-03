import "./globals.css";
import type { Metadata } from "next";

import { YOUTUBE_ENABLED } from "@/lib/flags";

const sources = YOUTUBE_ENABLED ? "Pinterest and YouTube" : "Pinterest";
export const metadata: Metadata = { title: `PinDrop — ${sources} video downloader`, description: `Download ${sources} videos, one at a time or in bulk.` };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500&family=Silkscreen&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
