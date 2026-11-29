import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "PinDrop — Pinterest video downloader", description: "Download Pinterest video clips, one at a time or in bulk." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
