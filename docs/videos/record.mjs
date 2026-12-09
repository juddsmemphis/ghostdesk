// Re-records the walkthrough videos in docs/videos from a running GhostDesk (use a throwaway BOTS_DIR and DATABASE_PATH,
// never your real desk). Needs Chrome. Usage, from the project root:
//   CHROME_DIR=<empty profile dir> DEMO_FILE=<any small file> node docs/videos/record.mjs <scenario> http://127.0.0.1:3003 docs/videos/<name>
// Scenarios: first-run, chat-approval, new-bot-team, routines (scheduled jobs), vault, library, computer.
// The chat scenarios need a model: point OLLAMA_BASE_URL at any Ollama (a scripted stand-in works), and leave OPENROUTER_API_KEY empty.
// Needs: DEMO_FILE named launch-plan.md (library); a bot named "ledger" and Docker running (computer); chat-approval run before new-bot-team on the same desk.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9333;
const W = 1440, H = 900;
const FRAME_MS = 150;
const OUT_W = 1280, OUT_H = 800;

const [scenario, baseUrl, outBase] = process.argv.slice(2);
const userDir = process.env.CHROME_DIR || path.join(process.cwd(), ".taste-skill", "chrome-demo");
const log = (...a) => console.error(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${userDir}`, "--headless=new", `--window-size=${W},${H}`, "--hide-scrollbars", "--no-first-run", "--disable-gpu", "--autoplay-policy=no-user-gesture-required", "about:blank"], { stdio: "ignore" });
process.on("exit", () => chrome.kill());

async function waitChrome() {
  for (let i = 0; i < 50; i++) {
    try { return await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch { await sleep(200); }
  }
  throw new Error("chrome did not start");
}

/** One DevTools session on a fresh tab. */
async function connect() {
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("ws error")); });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
  };
  const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => {
    const r = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  return { cdp, evaluate, close: () => ws.close() };
}

await waitChrome();
log("chrome up");
const { cdp, evaluate } = await connect();
await cdp("Page.enable");
await cdp("Runtime.enable");
await cdp("Page.bringToFront"); // screenshots of a background tab stall in headless Chrome
await cdp("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
// The caption bar and the fake cursor are added to every page the recorder opens.
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `
  function __ensure() {
    if (document.getElementById("__cap")) return;
    const cap = document.createElement("div"); cap.id = "__cap";
    cap.style.cssText = "position:fixed;left:50%;bottom:96px;transform:translateX(-50%);max-width:64%;padding:12px 20px;border-radius:14px;background:#15171a;color:#fff;font:500 20px/1.3 Inter,system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5);z-index:99999;opacity:0;transition:opacity .25s;pointer-events:none;text-align:center";
    const cur = document.createElement("div"); cur.id = "__cur";
    cur.style.cssText = "position:fixed;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;border:3px solid #c6f24e;background:rgba(198,242,78,.25);z-index:99999;pointer-events:none;transition:left .35s ease,top .35s ease,transform .12s;left:720px;top:450px";
    document.documentElement.append(cap, cur);
  }
  if (document.readyState !== "loading") __ensure(); else document.addEventListener("DOMContentLoaded", __ensure);
` });

// ---- frame capture
const frames = [];
let recording = false;
async function captureLoop() {
  while (recording) {
    const t0 = Date.now();
    try { const { data } = await Promise.race([cdp("Page.captureScreenshot", { format: "jpeg", quality: 80 }), sleep(2000).then(() => { throw new Error("shot timeout"); })]); frames.push(Buffer.from(data, "base64")); } catch (e) { log("frame skipped:", e.message); }
    await sleep(Math.max(0, FRAME_MS - (Date.now() - t0)));
  }
}

// ---- helpers used by scenarios
async function goto(url) {
  log("goto", url);
  await cdp("Page.navigate", { url });
  await waitFor("document.readyState === 'complete' && !!document.querySelector('main')", 15000);
  await sleep(600);
}
async function caption(text, hold = 1200) {
  log("caption:", text.slice(0, 50));
  await evaluate(`(() => { const c = document.getElementById("__cap"); if (!c) return; c.textContent = ${JSON.stringify(text)}; c.style.opacity = ${text ? 1 : 0}; })()`);
  await sleep(hold);
}
async function waitFor(expr, timeout = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { if (await evaluate(`!!(${expr})`)) return; await sleep(200); }
  throw new Error(`timeout waiting for ${expr}`);
}
const findJs = (text, scope = "button, a, label, [role=tab], [role=switch], option, span, p") =>
  `[...document.querySelectorAll(${JSON.stringify(scope)})].find((e) => e.textContent.trim() === ${JSON.stringify(text)} || (e.getAttribute && e.getAttribute("aria-label") === ${JSON.stringify(text)}))`;
async function rectOf(js) {
  const r = await evaluate(`(() => { const e = ${js}; if (!e) return null; e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  if (!r) throw new Error(`not found: ${js.slice(0, 80)}\n--- page text ---\n${(await evaluate("document.body.innerText")).slice(0, 600)}`);
  return r;
}
async function clickAt([x, y]) {
  await evaluate(`(() => { const c = document.getElementById("__cur"); if (c) { c.style.left = "${x}px"; c.style.top = "${y}px"; } })()`);
  await sleep(450);
  await evaluate(`(() => { const c = document.getElementById("__cur"); if (c) c.style.transform = "scale(.7)"; })()`);
  await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  await sleep(120);
  await evaluate(`(() => { const c = document.getElementById("__cur"); if (c) c.style.transform = ""; })()`);
  await sleep(400);
}
const clickText = async (text, scope) => clickAt(await rectOf(findJs(text, scope)));
const clickSel = async (sel) => clickAt(await rectOf(`document.querySelector(${JSON.stringify(sel)})`));
async function type(text, perChar = 28) {
  for (const ch of text) { await cdp("Input.insertText", { text: ch }); await sleep(perChar); }
  await sleep(300);
}
const press = async (key, code = key, keyCode) => { await cdp("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: keyCode }); await cdp("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode }); await sleep(300); };
const enter = () => press("Enter", "Enter", 13);
const hasText = (t) => `document.body.innerText.includes(${JSON.stringify(t)})`;

// ---- scenarios
const scenarios = {
  async "first-run"() {
    await goto(baseUrl);
    await caption("This is GhostDesk. Every bot is a ghost with its own memory and its own computer.", 2600);
    await caption("First thing: give it a brain. Paste an OpenRouter key, or run Ollama.", 2200);
    await clickSel('input[aria-label="OpenRouter key"]');
    await type("sk-or-v1-" + "demo".repeat(8), 18);
    await clickText("Save key");
    await waitFor(hasText("is listening"), 15000);
    await caption("That is the whole setup. The ghost is listening.", 2600);
    await caption("Start with a chip, or just talk to it like a colleague.", 2400);
    await caption("", 200);
  },
  async "chat-approval"() {
    await goto(baseUrl);
    await caption("Ask it to remember something.", 1200);
    await clickText("Remember something");
    await caption("Before it changes anything, it asks you. Nothing happens until you approve.", 2000);
    await waitFor(hasText("Needs your approval"), 90000);
    await sleep(1200);
    await clickText("Approve");
    await waitFor(hasText("Done"), 60000);
    await caption("Approved. It saved the note to its memory file, and it will remember next time.", 3000);
    await caption("", 200);
  },
  async "new-bot-team"() {
    await goto(baseUrl);
    await caption("Add another bot. Each one gets a personality, its own files and its own computer.", 2200);
    await clickText("New bot");
    await sleep(500);
    await type("Scout");
    await clickText("Researcher", "span");
    await sleep(500);
    await clickText("Create bot");
    await waitFor(hasText("Scout is listening"), 15000);
    await caption("Scout is a researcher. Bots can talk to each other: type @ and a name.", 2400);
    await clickSel('input[placeholder^="Message Scout"]');
    await type("@default what did I ask you to remember?", 24);
    await clickText("Send");
    await waitFor(hasText("replied"), 90000);
    await caption("Default answered in its own chat. Every bot-to-bot question goes through you.", 2600);
    await clickText("Default", "span");
    await sleep(1800);
    await caption("", 200);
  },
  async "routines"() {
    await goto(baseUrl);
    await caption("Scheduled jobs are tasks a bot does by itself, on a timetable. No cron to learn.", 2200);
    await clickText("Add a scheduled job");
    await caption("Pick a ready-made one to start from. You can change everything before saving.", 2400);
    await clickText("Use Morning brief");
    await sleep(900);
    await caption("It is filled in for you. Change the time or the wording if you like.", 2200);
    await clickText("Save job");
    await waitFor("!document.body.innerText.includes('Save job')", 10000);
    await sleep(600);
    await caption("Saved. It runs on its own and posts the result into the chat.", 2600);
    await clickSel('[role="switch"]');
    await caption("Pause it any time with the switch. The file behind it stays yours to edit.", 2600);
    await caption("", 200);
  },
  async "vault"() {
    await goto(baseUrl);
    await caption("The Vault holds logins your bots can use without ever seeing the password.", 2200);
    await clickText("Vault");
    await sleep(600);
    await clickText("New item ▾");
    await sleep(400);
    await clickText("Login");
    await sleep(500);
    await type("GitHub", 40);
    await clickSel('input[placeholder="example.com"]');
    await type("github.com", 40);
    await clickSel('input[type="text"][autocomplete="off"]');
    await type("ghost@example.com", 30);
    await clickSel('input[type="password"]');
    await type("correct-horse-battery", 30);
    await clickText("Save login");
    await waitFor("!document.body.innerText.includes('Save login')", 10000);
    await sleep(800);
    await caption("A bot sees only the name. Once you give it access, it can fill this in on github.com only, and only after you approve.", 3200);
    await caption("", 200);
  },
  async "library"() {
    await goto(baseUrl);
    await caption("Drop a file into the chat and it lands in the bot's workspace, where the bot can read it.", 2200);
    const { root } = await cdp("DOM.getDocument");
    const { nodeId } = await cdp("DOM.querySelector", { nodeId: root.nodeId, selector: "input[type=file]" });
    await cdp("DOM.setFileInputFiles", { nodeId, files: [process.env.DEMO_FILE] });
    await waitFor(hasText("I put a file in your workspace"), 15000);
    await clickText("Library", "[role=tab]");
    await waitFor(hasText("launch-plan.md"), 15000);
    await caption("Everything a bot makes or receives shows up in its Library.", 2400);
    await clickText("Personality", "[role=tab]");
    await caption("And its personality is plain files: who it is, what it remembers, what it does on a schedule.", 3000);
    await caption("", 200);
  },
  async "computer"() {
    await goto(baseUrl);
    await clickText("Ledger", "span");
    await sleep(800);
    await caption("Every bot has its own Linux computer with a real browser. Wake it up.", 2200);
    await clickText("Wake up");
    await waitFor("!!document.querySelector('iframe[title=\"Bot computer\"]')", 180000);
    await sleep(4000);
    await caption("Watch it work live. Take control to log in by hand, then hand it back.", 2600);
    await clickText("Take control");
    await sleep(2200);
    await clickText("Hand back");
    await caption("Snapshot the whole computer when it is set up right, and rewind if something goes wrong.", 3000);
    await caption("", 200);
  },
};

if (!scenarios[scenario]) { console.error("scenarios:", Object.keys(scenarios).join(", ")); process.exit(2); }
recording = true;
const loop = captureLoop();
let failed = false;
try {
  await scenarios[scenario]();
} catch (e) {
  failed = true;
  log("scenario failed:", e.message);
} finally {
  recording = false;
  await loop;
}
log(`${frames.length} frames captured`);
const framesDir = `${outBase}-frames`;
fs.rmSync(framesDir, { recursive: true, force: true });
fs.mkdirSync(framesDir, { recursive: true });
frames.forEach((f, i) => fs.writeFileSync(path.join(framesDir, `${String(i).padStart(4, "0")}.jpg`), f));
if (failed) { chrome.kill(); process.exit(1); }

// ---- encode: Chrome draws the frames on a canvas in real time and MediaRecorder encodes them.
log("encoding video in Chrome");
const enc = await connect();
await enc.cdp("Runtime.enable");
await enc.evaluate(`window.__frames = []`);
for (let i = 0; i < frames.length; i += 8) {
  await enc.evaluate(`window.__frames.push(${JSON.stringify(frames.slice(i, i + 8).map((b) => b.toString("base64")))}); window.__frames = window.__frames.flat(); 0`);
}
const result = await enc.evaluate(`(async () => {
  const imgs = await Promise.all(window.__frames.map((src) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = "data:image/jpeg;base64," + src; })));
  const c = document.createElement("canvas"); c.width = ${OUT_W}; c.height = ${OUT_H};
  const ctx = c.getContext("2d");
  ctx.drawImage(imgs[0], 0, 0, ${OUT_W}, ${OUT_H});
  const stream = c.captureStream(${Math.round(1000 / FRAME_MS)});
  const type = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 3500000 });
  const chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  const stopped = new Promise((r) => (rec.onstop = r));
  rec.start(500);
  const t0 = performance.now();
  for (let i = 0; i < imgs.length; i++) {
    ctx.drawImage(imgs[i], 0, 0, ${OUT_W}, ${OUT_H});
    const due = t0 + (i + 1) * ${FRAME_MS};
    await new Promise((r) => setTimeout(r, Math.max(0, due - performance.now())));
  }
  await new Promise((r) => setTimeout(r, 400));
  rec.stop();
  await stopped;
  const blob = new Blob(chunks, { type });
  const dataUrl = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
  return { type, data: dataUrl.split(",")[1] };
})()`);
const ext = result.type.startsWith("video/mp4") ? "mp4" : "webm";
fs.writeFileSync(`${outBase}.${ext}`, Buffer.from(result.data, "base64"));
log(`${outBase}.${ext}: ${(fs.statSync(`${outBase}.${ext}`).size / 1e6).toFixed(1)} MB (${result.type})`);
enc.close();
chrome.kill();
process.exit(0);
