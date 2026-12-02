import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "GhostDesk", description: "Self-hosted AI teammate" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
