import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { createBot } from "./brain";
import { MockEmbeddingModelV4 } from "ai/test";
import { addKnowledge, addKnowledgeUrl, backfillEmbeddings, chunk, embedOverride, extractText, kbDir, knowledgePrompt, listKnowledge, readKnowledge, removeKnowledge, searchKnowledge } from "./knowledge";

test("web pages on the machine itself or its network cannot be kept, not even through a redirect", async () => {
  createBot("fetcher");
  for (const u of ["http://localhost:3000/api/vault", "http://app.localhost/", "http://127.0.0.1:11434/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://192.168.1.1/", "http://10.0.0.5/", "http://172.20.0.1/", "http://169.254.169.254/latest", "ftp://example.com/x"]) {
    await assert.rejects(addKnowledgeUrl("fetcher", u), /cannot be kept|Only http/);
  }
  // A public-looking name that resolves to the machine is refused too.
  const toLoopback = (async () => [{ address: "127.0.0.1", family: 4 }]) as unknown as typeof import("node:dns/promises").lookup;
  await assert.rejects(addKnowledgeUrl("fetcher", "https://127.0.0.1.nip.io/x", false, async () => new Response("x"), toLoopback), /cannot be kept/);
  // A public page that bounces to the machine: refused at the hop, and nothing is fetched from the local address.
  const seen: string[] = [];
  const bouncing: typeof fetch = async (input) => {
    seen.push(String(input));
    return new Response(null, { status: 302, headers: { location: "http://127.0.0.1:3000/api/chat?bot=default" } });
  };
  await assert.rejects(addKnowledgeUrl("fetcher", "https://innocent.example/doc", false, bouncing), /cannot be kept/);
  assert.deepEqual(seen, ["https://innocent.example/doc"]);
  // A real page is kept under its title, with its source recorded, and a second add of the same name is refused for bots.
  const page: typeof fetch = async () => new Response("<html><head><title>Opening Hours</title></head><body><p>Open 9 to 5.</p></body></html>", { status: 200, headers: { "content-type": "text/html" } });
  const item = await addKnowledgeUrl("fetcher", "https://innocent.example/hours", false, page);
  assert.equal(item.name, "Opening Hours.html");
  assert.match(readKnowledge("fetcher", item.name), /^Source: https:\/\/innocent\.example\/hours\n\nOpen 9 to 5\./);
  await assert.rejects(addKnowledgeUrl("fetcher", "https://innocent.example/hours", false, page), /already kept/);
  assert.equal((await addKnowledgeUrl("fetcher", "https://innocent.example/hours", true, page)).name, "Opening Hours.html");
});

test("html stripping handles a page full of unclosed tags without stalling", async () => {
  const nasty = "<script>".repeat(20000) + "tail";
  const t0 = Date.now();
  assert.equal(await extractText("x.html", Buffer.from(nasty)), "");
  assert.ok(Date.now() - t0 < 2000);
});

test("text is split into readable passages", () => {
  const paras = Array.from({ length: 6 }, (_, i) => `Paragraph ${i} ${"x".repeat(400)}`);
  const parts = chunk(paras.join("\n\n"), 1000);
  assert.equal(parts.length, 3); // two 400-ish paragraphs fit in 1000, so pairs
  assert.ok(parts.every((p) => p.length <= 1000));
  assert.equal(chunk("a".repeat(2500), 1000).length, 3); // one huge paragraph is cut
});

test("html and pptx are reduced to their words; pictures keep no text", async () => {
  assert.equal(await extractText("page.html", Buffer.from("<html><head><title>T</title><style>p{}</style></head><body><h1>Hours</h1><p>Open &amp; ready<br>at 9</p><script>x()</script></body></html>")), "Hours\nOpen & ready\nat 9");
  const pptx = zipSync({
    "ppt/slides/slide2.xml": strToU8("<p:sld><a:p><a:r><a:t>Second slide</a:t></a:r></a:p></p:sld>"),
    "ppt/slides/slide1.xml": strToU8("<p:sld><a:p><a:r><a:t>Welcome</a:t></a:r></a:p><a:p><a:r><a:t>Agenda</a:t></a:r></a:p></p:sld>"),
  });
  assert.equal(await extractText("deck.pptx", Buffer.from(pptx)), "Slide 1\nWelcome Agenda\n\nSlide 2\nSecond slide");
  assert.equal(await extractText("photo.png", Buffer.from([1, 2, 3])), "");
});

test("a pdf gives up its text", async () => {
  const line = "BT /F1 18 Tf 50 700 Td (The alarm code is 4471.) Tj ET";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${line.length} >>\nstream\n${line}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offs: number[] = [];
  objs.forEach((o, i) => {
    offs.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  assert.match(await extractText("a.pdf", Buffer.from(pdf, "latin1")), /The alarm code is 4471\./);
});

test("a kept document is on disk, indexed, searchable by exact passage, readable, and removable", async () => {
  createBot("clerk");
  assert.equal(knowledgePrompt("clerk"), "");
  const item = await addKnowledge("clerk", "../../pricing (2026).md", Buffer.from("# Pricing\n\nThe audit is 1,500 dollars.\n\nHourly work is billed weekly, never monthly.\n"));
  assert.equal(item.name, "pricing (2026).md"); // no path escape
  assert.ok(fs.existsSync(path.join(kbDir("clerk"), "pricing (2026).md")));
  assert.equal(listKnowledge("clerk").length, 1);
  assert.match(knowledgePrompt("clerk"), /# Knowledge \(1 item\)[\s\S]*- pricing \(2026\)\.md \(1 KB/);

  const hits = await searchKnowledge("clerk", "billed weekly");
  assert.equal(hits.length, 1);
  assert.match(hits[0].text, /billed weekly, never monthly/);
  assert.equal(hits[0].how, "exact");
  assert.equal((await searchKnowledge("clerk", "unicorns")).length, 0);
  assert.equal((await searchKnowledge("clerk", "unicorns audit")).length, 1); // falls back to any word
  assert.equal(readKnowledge("clerk", "pricing (2026).md", 0, 9), "# Pricing");
  assert.equal(readKnowledge("clerk", "pricing (2026).md", 2, 1e9).length, 8000 > 100 ? readKnowledge("clerk", "pricing (2026).md").length - 2 : 0); // a huge `to` is capped
  assert.throws(() => readKnowledge("clerk", "nope.md"), /Nothing called/);

  await addKnowledge("clerk", "photo.png", Buffer.from([137, 80, 78, 71]));
  assert.match(knowledgePrompt("clerk"), /photo\.png \(1 KB, \d{4}-\d{2}-\d{2}, no text\)/);

  removeKnowledge("clerk", "pricing (2026).md");
  assert.equal(listKnowledge("clerk").length, 1);
  assert.equal((await searchKnowledge("clerk", "audit")).length, 0);
  assert.ok(!fs.existsSync(path.join(kbDir("clerk"), "pricing (2026).md")));
});

test("with an embedding model, a search finds passages by meaning, after the exact ones", async () => {
  createBot("sage");
  // A toy embedding: one dimension per topic, so synonyms land together.
  const topics = [/invoice|bill|payment|due/i, /tea|coffee|drink|espresso/i];
  const vec = (s: string) => [...topics.map((t) => (t.test(s) ? 1 : 0)), topics.some((t) => t.test(s)) ? 0 : 1];
  embedOverride.model = new MockEmbeddingModelV4({ doEmbed: async ({ values }) => ({ embeddings: values.map(vec), warnings: [] }) });
  try {
    await addKnowledge("sage", "invoice.md", Buffer.from("The invoice is due on the first."));
    await addKnowledge("sage", "tea.md", Buffer.from("We drink tea at four."));
    await addKnowledge("sage", "door.md", Buffer.from("The door code changes monthly."));
    const hits = await searchKnowledge("sage", "when is the bill payable");
    assert.deepEqual(hits.map((h) => [h.how, h.text]), [["meaning", "The invoice is due on the first."]]);
    const mixed = await searchKnowledge("sage", "tea");
    assert.deepEqual(mixed.map((h) => h.how), ["exact"]); // the same passage is not listed twice
    removeKnowledge("sage", "invoice.md");
    assert.deepEqual(await searchKnowledge("sage", "bill"), []);
    // Something kept while no model was set gets its vectors from the backfill.
    embedOverride.model = undefined;
    await addKnowledge("sage", "coffee.md", Buffer.from("Coffee is served at nine."));
    embedOverride.model = new MockEmbeddingModelV4({ doEmbed: async ({ values }) => ({ embeddings: values.map(vec), warnings: [] }) });
    assert.deepEqual((await searchKnowledge("sage", "espresso time")).map((h) => h.name), ["tea.md"]); // coffee.md has no vectors yet
    await backfillEmbeddings(["sage"]);
    assert.deepEqual((await searchKnowledge("sage", "espresso time")).map((h) => h.name).sort(), ["coffee.md", "tea.md"]);
  } finally {
    embedOverride.model = undefined;
  }
});
