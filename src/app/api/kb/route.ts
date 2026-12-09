import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { botOf, fail } from "@/server/http";
import { addKnowledge, addKnowledgeUrl, kbDir, listKnowledge, removeKnowledge, safeName } from "@/server/knowledge";

export const dynamic = "force-dynamic";

/** `?bot=` lists the bot's Knowledge; `&name=` returns that original file (never as something a browser would run). */
export async function GET(req: Request) {
  try {
    const bot = botOf(req);
    const name = new URL(req.url).searchParams.get("name");
    if (!name) return Response.json({ items: listKnowledge(bot) });
    const full = path.join(kbDir(bot), safeName(name));
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return new Response("Not found", { status: 404 });
    const ext = path.extname(full).toLowerCase();
    const type = [".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext) ? `image/${ext === ".jpg" ? "jpeg" : ext.slice(1)}` : ext === ".pdf" ? "application/pdf" : [".md", ".txt", ".csv", ".json", ".html", ".htm"].includes(ext) ? "text/plain; charset=utf-8" : "application/octet-stream";
    return new Response(Readable.toWeb(fs.createReadStream(full)) as ReadableStream, {
      headers: { "Content-Type": type, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox", "Content-Disposition": `inline; filename="${path.basename(full).replace(/"/g, "")}"` },
    });
  } catch (e) {
    return fail(e);
  }
}

/** Multipart `file`, or JSON `{ url }`: keeps it in the bot's Knowledge. */
export async function POST(req: Request) {
  try {
    const bot = botOf(req);
    if (req.headers.get("content-type")?.includes("multipart/form-data")) {
      const file = (await req.formData()).get("file");
      if (!(file instanceof File)) throw new Error("No file");
      await addKnowledge(bot, file.name, Buffer.from(await file.arrayBuffer()), true); // you may replace what you kept; a bot may not
    } else {
      const { url } = (await req.json()) as { url?: unknown };
      if (typeof url !== "string") throw new Error("url is required");
      await addKnowledgeUrl(bot, url, true);
    }
    return Response.json({ items: listKnowledge(bot) });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  try {
    const bot = botOf(req);
    const name = new URL(req.url).searchParams.get("name");
    if (!name) throw new Error("name is required");
    removeKnowledge(bot, name);
    return Response.json({ items: listKnowledge(bot) });
  } catch (e) {
    return fail(e);
  }
}
