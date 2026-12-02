import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { botDir } from "@/server/brain";
import { botOf, fail } from "@/server/http";

export const dynamic = "force-dynamic";

const workspace = (bot: string) => path.join(botDir(bot), "workspace");
// Anything that could carry script (html, svg) is served as plain text: a bot or a page could plant a file here.
const TYPES: Record<string, string> = {
  ".md": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".csv": "text/plain; charset=utf-8", ".json": "application/json",
  ".html": "text/plain; charset=utf-8", ".svg": "text/plain; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".gif": "image/gif", ".webp": "image/webp", ".pdf": "application/pdf", ".mp4": "video/mp4", ".mp3": "audio/mpeg",
};
const SAFE_HEADERS = { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" };

/**
 * A path inside the workspace, or throws. Resolved against the real folder so `..`, absolute paths and symlinks
 * (which the bot can create in its bind-mounted workspace) cannot reach outside it.
 */
function inside(bot: string, p: string, mustExist: boolean) {
  const root = fs.realpathSync(workspace(bot));
  const full = path.resolve(root, p);
  const real = mustExist ? fs.realpathSync(full) : path.join(fs.realpathSync(path.dirname(full)), path.basename(full));
  if (real !== root && !real.startsWith(root + path.sep)) throw new Error("Not found");
  return real;
}

type Entry = { path: string; size: number; mtime: number };
function walk(root: string, dir: string, depth: number, out: Entry[]) {
  if (!fs.existsSync(dir)) return;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (d.name.startsWith(".") || d.name === "node_modules") continue;
    const full = path.join(dir, d.name);
    if (d.isDirectory()) {
      if (depth > 0) walk(root, full, depth - 1, out);
    } else if (d.isFile()) {
      const st = fs.statSync(full);
      out.push({ path: path.relative(root, full).split(path.sep).join("/"), size: st.size, mtime: st.mtimeMs });
    }
  }
}

/** `?bot=` lists the bot's workspace files (newest first); `&path=` returns one file. */
export async function GET(req: Request) {
  try {
    const bot = botOf(req);
    const p = new URL(req.url).searchParams.get("path");
    if (!p) {
      const files: Entry[] = [];
      walk(workspace(bot), workspace(bot), 3, files);
      return Response.json({ files: files.sort((a, b) => b.mtime - a.mtime).slice(0, 200) });
    }
    if (!fs.existsSync(workspace(bot))) return new Response("Not found", { status: 404 });
    const full = inside(bot, p, true);
    if (!fs.statSync(full).isFile()) return new Response("Not found", { status: 404 });
    const type = TYPES[path.extname(full).toLowerCase()] ?? "application/octet-stream";
    return new Response(Readable.toWeb(fs.createReadStream(full)) as ReadableStream, {
      headers: { ...SAFE_HEADERS, "Content-Type": type, "Content-Disposition": `inline; filename="${path.basename(full).replace(/"/g, "")}"` },
    });
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? new Response("Not found", { status: 404 }) : fail(e);
  }
}

/** Multipart `file`: saved into the workspace under its own (sanitised) name, so the bot can open it from /workspace. */
export async function POST(req: Request) {
  try {
    const bot = botOf(req);
    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) throw new Error("No file");
    const name = path.basename(file.name).replace(/[^\w.\- ]+/g, "_") || "upload";
    fs.mkdirSync(workspace(bot), { recursive: true });
    fs.writeFileSync(inside(bot, name, false), Buffer.from(await file.arrayBuffer()));
    return Response.json({ path: name });
  } catch (e) {
    return fail(e);
  }
}
