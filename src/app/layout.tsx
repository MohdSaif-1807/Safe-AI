import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Morning Ops Brief · Service Usage & Reliability",
  description:
    "30-day operational health, latency, error rate, and spend dashboard across 8 core services.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900">{children}</body>
    </html>
  );
}
