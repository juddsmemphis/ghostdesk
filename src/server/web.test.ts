import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDuckDuckGo, webRead } from "./web";

test("search results are pulled out of the results page, with the real link and the snippet", () => {
  const html = `
    <div class="result"><h2 class="result__title"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fnodejs.org%2Fen%2Fblog%2Frelease%2Fv26&amp;rut=abc">Node.js 26 &amp; friends</a></h2>
      <a class="result__snippet" href="x">The <b>latest</b> release notes.</a></div>
    <div class="result"><a class="result__a" href="https://example.com/page">Plain link</a><div class="result__snippet">A snippet.</div></div>
    <div class="result"><a class="result__a" href="//duckduckgo.com/y.js?ad=1">An ad</a></div>`;
  assert.deepEqual(parseDuckDuckGo(html), [
    { title: "Node.js 26 & friends", url: "https://nodejs.org/en/blog/release/v26", snippet: "The latest release notes." },
    { title: "Plain link", url: "https://example.com/page", snippet: "A snippet." },
  ]);
  assert.deepEqual(parseDuckDuckGo("<html>no results here</html>"), []);
});

test("reading a page refuses this machine's own addresses", async () => {
  await assert.rejects(webRead("http://localhost:3000/api/vault"), /cannot be kept/);
  await assert.rejects(webRead("http://192.168.0.1/"), /cannot be kept/);
});
