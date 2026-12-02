import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "GhostDesk",
  description: "Self-hosted AI teammates with their own computers",
  appleWebApp: { capable: true, title: "GhostDesk", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { themeColor: "#0c0d0f" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
