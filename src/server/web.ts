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
    if (uddg) url = decodeURIComponent(uddg[1]);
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
  if (!res.ok) throw new Error(`search answered ${res.status}`);
  return parseDuckDuckGo(await res.text());
}

/** The readable text of a public page, at most `max` characters. */
export async function webRead(url: string, max = 12_000): Promise<string> {
  const res = await fetchPage(url);
  if (!res.ok) throw new Error(`the page answered ${res.status}`);
  const type = res.headers.get("content-type") ?? "";
  const body = await res.text();
  const text = /html/.test(type) || /^\s*</.test(body) ? stripHtml(body) : body;
  return text.length > max ? `${text.slice(0, max)}\n… (cut at ${max} characters; ask for a later part if you need it)` : text;
}

/** Standing orders every bot gets, so an old model still answers about today. */
export const WEB_RULES =
  "If a question concerns anything recent, changing, or outside what you know for certain (news, prices, versions, dates, events, the current state of a site or product), search the web first with web_search, read the best page with web_read, and say where the answer came from. Do not guess at current facts from memory.";
