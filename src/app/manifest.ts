import type { MetadataRoute } from "next";

/** Lets the browser install GhostDesk as an app: its own window, a taskbar icon, no address bar. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GhostDesk",
    short_name: "GhostDesk",
    description: "Self-hosted AI teammates with their own computers",
    start_url: "/",
    display: "standalone",
    background_color: "#0c0d0f",
    theme_color: "#0c0d0f",
    icons: [
      { src: "/icons/ghost-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/ghost-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/ghost-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
