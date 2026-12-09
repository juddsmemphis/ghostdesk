import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { createBot } from "./brain";
import { addKnowledge, addKnowledgeUrl, chunk, extractText, kbDir, knowledgePrompt, listKnowledge, readKnowledge, removeKnowledge, searchKnowledge } from "./knowledge";

test("web pages on the machine itself cannot be kept", async () => {
  createBot("fetcher");
  for (const u of ["http://localhost:3000/api/vault", "http://127.0.0.1:11434/", "http://[::1]/", "http://169.254.169.254/latest", "ftp://example.com/x"]) {
    await assert.rejects(addKnowledgeUrl("fetcher", u), /cannot be kept|Only http/);
  }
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

  const hits = searchKnowledge("clerk", "billed weekly");
  assert.equal(hits.length, 1);
  assert.match(hits[0].text, /billed weekly, never monthly/);
  assert.equal(searchKnowledge("clerk", "unicorns").length, 0);
  assert.equal(searchKnowledge("clerk", "unicorns audit").length, 1); // falls back to any word
  assert.equal(readKnowledge("clerk", "pricing (2026).md", 0, 9), "# Pricing");
  assert.throws(() => readKnowledge("clerk", "nope.md"), /Nothing called/);

  await addKnowledge("clerk", "photo.png", Buffer.from([137, 80, 78, 71]));
  assert.match(knowledgePrompt("clerk"), /photo\.png \(1 KB, \d{4}-\d{2}-\d{2}, no text\)/);

  removeKnowledge("clerk", "pricing (2026).md");
  assert.equal(listKnowledge("clerk").length, 1);
  assert.equal(searchKnowledge("clerk", "audit").length, 0);
  assert.ok(!fs.existsSync(path.join(kbDir("clerk"), "pricing (2026).md")));
});
