import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["better-sqlite3", "dockerode", "docker-modem", "ssh2"],
  distDir: process.env.NEXT_DIST_DIR || ".next", // lets a second instance (testing) run beside a dev server
};
export default config;
