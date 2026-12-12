import type { Metadata, Viewport } from "next";
import "./globals.css";

// Everything is set in Helvetica Neue, a system font, so no fonts are loaded.

export const metadata: Metadata = {
  title: "critiq",
  description:
    "A daily creative writing game. One new photo every 24 hours: write what it brings up, in your own words. Every piece carries a record of how it was written.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-paper text-ink">{children}</body>
    </html>
  );
}
