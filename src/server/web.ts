import { fetchPage, stripHtml } from "./knowledge";

/**
 * Looking things up without the bot computer: a DuckDuckGo search (no key, no cost) and a page read, both on the
 * host and both refusing this machine's own addresses (see fetchPage). Read-only, so neither asks for approval.
 */
export type Hit = { title: string; url: string; snippet: string };

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

/** Pull results out of DuckDuckGo's HTML page. shortcut: tied to their markup, revisit if results come back empty. */
export function parseDuckDuckGo(html: string, limit = 8): Hit[] {
  const hits: Hit[] = [];
  const links = [...html.matchAll(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
  links.forEach((m, i) => {
    if (hits.length >= limit) return;
    let url = decode(m[1]);
    const uddg = /[?&]uddg=([^&]+)/.exec(url);
    if (uddg) {
      try {
        url = decodeURIComponent(uddg[1]);
      } catch {
        return;
      }
    }
    if (url.startsWith("//")) url = `https:${url}`;
    if (!/^https?:\/\//.test(url) || /duckduckgo\.com\/y\.js/.test(url)) return;
    const block = html.slice(m.index! + m[0].length, links[i + 1]?.index ?? html.length);
    const snippet = /<(a|div)[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/\1>/.exec(block)?.[2] ?? "";
    hits.push({ title: decode(m[2]), url, snippet: decode(snippet) });
  });
  return hits;
}

export async function webSearch(query: string): Promise<Hit[]> {
  const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
    headers: { "User-Agent": "Mozilla/5.0 (GhostDesk)", Accept: "text/html" },
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.text();
  if (res.status === 202 || /anomaly|bots use DuckDuckGo too/i.test(body)) throw new Error("DuckDuckGo is rate-limiting searches from this machine right now; try again in a minute");
  if (!res.ok) throw new Error(`search answered ${res.status}`);
  return parseDuckDuckGo(body);
}

const READ_BYTES = 5 * 1024 * 1024;

/** The readable text of a public page, at most `max` characters (and at most 5 MB read). */
export async function webRead(url: string, max = 12_000): Promise<string> {
  const res = await fetchPage(url);
  if (!res.ok) throw new Error(`the page answered ${res.status}`);
  if (Number(res.headers.get("content-length")) > READ_BYTES) throw new Error("that page is too large to read (over 5 MB)");
  const type = res.headers.get("content-type") ?? "";
  const body = Buffer.from(await res.arrayBuffer()).subarray(0, READ_BYTES).toString("utf8");
  const text = /html/.test(type) || /^\s*</.test(body) ? stripHtml(body) : body;
  return text.length > max ? `${text.slice(0, max)}\n… (cut at ${max} characters; ask for a later part if you need it)` : text;
}

/** Standing orders every bot gets, so an old model still answers about today. */
export const WEB_RULES =
  "If a question concerns anything recent, changing, or outside what you know for certain (news, prices, versions, dates, events, the current state of a site or product), search the web first with web_search, read the best page with web_read, and say where the answer came from. Do not guess at current facts from memory. Keep it short: one search, then read the one or two best pages, and answer. Search again only if what you read did not answer the question, and never repeat a search you already ran. You get at most two searches per reply.";
