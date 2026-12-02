/**
 * Leading `@name` tokens in a composer message pick the bots it goes to: `@scout @ledger text`, or `@all text`.
 * Unknown names are left in the text. Pure, so the browser and the tests share it.
 */
export function mentions(input: string, bots: string[]): { targets: string[]; text: string } {
  const targets: string[] = [];
  let text = input.trim();
  for (;;) {
    const m = /^@([a-z0-9_-]+)\s*/i.exec(text);
    if (!m) break;
    const id = m[1].toLowerCase();
    if (id === "all") targets.push(...bots.filter((b) => !targets.includes(b)));
    else if (bots.includes(id)) {
      if (!targets.includes(id)) targets.push(id);
    } else break;
    text = text.slice(m[0].length);
  }
  return { targets, text: text.trim() };
}
