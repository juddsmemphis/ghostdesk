# GhostDesk

**A self-hosted AI teammate that has its own computer.**

![GhostDesk: your bots on the left, the chat in the middle, and the open bot's scheduled jobs, triggers and connected apps on the right (demo desk)](docs/screenshot.png)

![The bot's own computer, awake: you can watch its screen live and take over the mouse (a stand-in page here, not a real account)](docs/computer.png)

GhostDesk runs persistent bots on your machine. Each bot has its personality and memory in plain Markdown files, its own isolated Linux desktop with a real browser, and a rule that it asks you before it does anything risky. You can watch its screen live, take over the mouse to log in by hand, and rewind the whole computer if something goes wrong.

It is an open source alternative to hosted agent products: your files, your models, your keys. Nothing leaves your machine except calls to the model provider you choose.

## See it work

Short captioned walkthroughs, recorded from the real app (about 8 to 20 seconds each). The replies in videos 2, 3 and 6 come from a scripted stand-in model so they always come out the same; everything else is the app as it is:

1. [First run](docs/videos/01-first-run.mp4): paste a key, and the ghost is listening.
2. [Chat and approval](docs/videos/02-chat-approval.mp4): it asks before it changes anything.
3. [A second bot, and bots talking](docs/videos/03-new-bot-team.mp4): create Scout, then `@default` from Scout's chat.
4. [Scheduled jobs](docs/videos/04-routines.mp4): pick a ready-made job, a task on a schedule, no cron to learn.
5. [The Vault](docs/videos/05-vault.mp4): a login the bot can use but never see.
6. [Library](docs/videos/06-library.mp4): drop in a file, find everything the bot makes.
7. [Its own computer](docs/videos/07-computer.mp4): wake it, watch it, take control.

## Features

- **Isolated bot computers.** Every bot gets its own Docker container: Ubuntu 24.04 with Python, Node.js and Chromium, running a full desktop. The bot's shell and browser tools run inside it, with only `bots/<id>/workspace/` shared with your disk.
- **Live screen with takeover.** Watch the bot work through an embedded noVNC view. Click **Take control** to use the mouse and keyboard yourself (for example to sign in to a site with 2FA), then **Hand back**. The bot reuses that logged-in browser session.
- **Snapshot and rewind.** Save the computer's state (installed packages, browser profile) and restore it later.
- **Knowledge that is never forgotten.** Each bot has a permanent filing cabinet (Library tab): drop in PDFs, Word and PowerPoint files, web pages, Markdown, pictures, recordings, videos, anything. Originals are kept word for word in `bots/<id>/kb/`, their text is indexed with full-text search and, when an embedding model is available, by meaning as well (so "bill due" finds "the invoice is due"), and the bot pulls exact passages with `kb_search` and `kb_read` instead of recalling a summary. Pictures are described and their text read out, recordings and videos transcribed, by a model that can see and hear (the best free one on OpenRouter by default; `VISION_MODEL` to choose another, or `off`). That means a picture, recording or video you keep is sent once to that model's provider. Meaning search works the same way: when an embedding model is on (by default the best free one on OpenRouter, whenever an OpenRouter key is set), the text of every passage you keep is sent to that provider when you keep it, documents and web pages included; anything kept earlier is sent once at the next start, and each `kb_search` query is sent too. Free models on OpenRouter may log prompts under OpenRouter's data policy, so for private material choose a paid model with `DEFAULT_MODEL`, `VISION_MODEL` and `EMBED_MODEL`, or a local Ollama model (`EMBED_MODEL=off` keeps exact search only, and no passage text is sent for indexing). The bot cannot change the cabinet by itself; "keep this page" or "forget that file" in the chat goes through an approval card. `MEMORY.md` never gets summarised either: when it grows past about 6,000 characters, the oldest notes the bot saved move word for word into the cabinet as `memory-archive-<month>.md`, where `kb_search` still finds them; anything you wrote in the file yourself stays.
- **Markdown brain.** `SOUL.md` (personality and rules), `MEMORY.md` (persistent notes) and `ROUTINES.md` (scheduled tasks) are ordinary files. Edit them in the web UI or in any editor; changes apply to the very next message and show up live in the UI.
- **One operating protocol for every bot.** `bots/PROTOCOL.md` is read first on every message by every bot: how to reason, when to look before acting, verify after changing, keep output lean, mark what is verified against what is a guess. It is the layer most harnesses leave unspecified. Edit it once and every bot changes; switch it off for one bot under Brain, Protocol, to compare answers with and without it. It cannot loosen the approval cards, which are enforced in code.
- **Client bots.** New bot, Client asks three questions (what their last agency or bot broke, what the team knows but never wrote down, anything you should have asked) and writes the answers, line by line in the client's own words, into that bot's Soul as hard rules and "how we actually do it". The protocol stays shared; the Soul is the per-client layer. The full interview is in [docs/client-onboarding.md](docs/client-onboarding.md).
- **Cron routines.** Describe a task and a cron schedule in `ROUTINES.md`; the bot runs it in the background and posts the result into its chat.
- **Multiple bots.** Create as many bots as you like, each with a personality template, its own files, chat, routines and container.
- **Bots talk to each other.** A bot can hand a question to another bot with `ask_bot` and get the answer back; you can send one message to several bots with `@name` in the composer. Every bot reads the shared `TEAM.md`, and the `share` tool writes to it.
- **Vault.** Save logins, cards and contact details once (Vault, bottom of the bot list), or import logins from a password manager's CSV (read in your browser, never uploaded). Each entry says which bots may use it: a bot that was not allowed cannot see the entry or fill it. A bot fills entries into a page by name; the values never enter the conversation, a login is only typed on its own site (checked on the page the browser is actually on), and the approval card lists every step before you allow it. Stored encrypted in `data/vault.json`; set `VAULT_SECRET` in `.env` to hold the key yourself, otherwise a random key is kept in the local database beside it. The values do reach the bot's own computer (the browser types them), so keep that computer for work you trust. Cards are your own responsibility: use one you are comfortable letting a bot use (a low limit is wise); a card is only typed on the sites you list for it, after you approve.
- **Library and attachments.** Files a bot saves in its workspace, and files you attach in the chat, are listed in its profile.
- **Approval gate.** Tools marked as needing approval pause and show an **Approve / Reject** card in the chat. Shell commands that are not clearly read-only, and browser clicks or form submits, always ask first.
- **Telegram (optional).** Approval cards reach your phone with Approve / Reject buttons, and you can chat with any bot from Telegram (`/bot <id>` to switch).
- **Triggers.** Each bot can have webhook addresses (Activity tab). Anything posted to one, a form service, a payment, a GitHub event, a new email via Zapier or a script, wakes the bot with the instructions you wrote for that trigger. See [Triggers](#triggers).
- **Connections (MCP).** Attach any MCP server to a bot from its Activity tab, a web server by address (with headers for its token) or a local command. Its tools appear to that bot under the connection's name, and every call asks you first. See [Connections](#connections).
- **Nightly digest.** With Telegram on, one message a day (21:00 by default, set in Settings) says what every bot did: messages, commands, pages, notes, anything waiting for your approval, and which routines ran. Built from the chat records, no model call.
- **Any model, free by default.** OpenRouter or local Ollama, picked from a dropdown in the chat header. A bot with no model of its own uses the best free model OpenRouter offers that day (they all reason and call tools), so nothing costs money until you choose a paid one; `DEFAULT_MODEL` overrides that.
- **It looks things up.** Every bot has `web_search` (DuckDuckGo, no key, no cost) and `web_read`, and standing orders to use them for anything recent, changing, or outside what it knows, and to say where the answer came from. These need no bot computer; the browser tool is for sites that need a login or a click.
- **No database to set up.** Chat history is a local SQLite file.

## Why GhostDesk instead of a hosted agent

Hosted agent products such as Grok Bot do a lot. Here is what GhostDesk does differently, and where it does not try to compete.

1. **It runs on your machine.** Files, browser sessions, memory, chat history and the Vault stay on your disk. The only thing that leaves is the model call, to a provider you chose (and, for a picture, recording or video you keep in Knowledge, one call to describe it, which you can turn off). Hosted agents run on their servers and keep your data there.
2. **It costs nothing to run.** Free and open source. You pay only for model usage, pay-as-you-go through OpenRouter, or nothing at all with local Ollama models. Hosted agents are a monthly subscription.
3. **Any model, your pick.** Per bot and per routine: a cheap model for a nightly check, a strong one for research, a local one for anything private. Hosted agents pick for you.
4. **Each bot has its own computer.** Its own Linux container, browser profile and files. Hosted agents typically run all your bots on one shared machine.
5. **The brain is plain files.** Who a bot is, what it remembers, what it does on a schedule and what the team shares are Markdown files. Edit them anywhere, back them up, put them in git.
6. **Approvals are rules, not a guess.** A read-only command runs; anything that changes something asks you, in the chat or on your phone. The rules are in this repository for anyone to read.
7. **Snapshot and rewind the whole computer.** Save a bot's machine in a known-good state and roll back when something goes wrong.
8. **Bots work as a team, with you in the loop.** They ask each other for help and share notes, and every bot-to-bot conversation starts with a human.
9. **The Vault never puts a secret in the conversation.** A bot fills a login by name, only on that login's own site, after you approve, and the approval card lists every step.
10. **Codes you type stay out of the conversation too.** When a site texts or emails a one-time code, the bot asks for it with a private box in the chat. What you type goes straight to the app's memory (never the chat, database or logs), the bot gets a handle that is used up once the browser step typing it completes (a failed step can retry, up to three times), and the code is typed into the page for it, only after you approve and only on the site it names. It is forgotten after a few minutes or a restart. It is offered only in a chat you have open: routines and Telegram runs have nobody to ask.
11. **You can read every line.** MIT licensed. Audit it, change it, host it anywhere, and it keeps working whatever a vendor decides.

Where a hosted agent is ahead today: phone calls included in the subscription, native mobile apps with sync, zero setup, and password-manager or hardware-key integration. GhostDesk needs Node and Docker, and its phone story is the responsive web app plus Telegram.

## Setup in 3 steps

You need [Node.js 22+](https://nodejs.org/). [Docker](https://www.docker.com/products/docker-desktop/) is only needed for the bot computers (chat, memory, routines and Telegram work without it).

**1. Clone and install**

```bash
git clone https://github.com/juddsmemphis/ghostdesk.git
cd ghostdesk
npm install
```

**2. Add a model**

```bash
cp .env.example .env
```

Open `.env` and set `OPENROUTER_API_KEY=...`. Or skip the key and run [Ollama](https://ollama.com/) locally: its models appear automatically. (On Windows PowerShell use `copy .env.example .env`.)

**3. Start it**

```bash
npm run dev
```

On Windows you can instead right-click `start-ghostdesk.ps1` and choose **Run with PowerShell** (or run `powershell -ExecutionPolicy Bypass -File .\start-ghostdesk.ps1`): it checks Docker, builds once, starts the production server and opens the browser.

Open <http://localhost:3000>, pick a model in the header and say hello. To keep GhostDesk in your taskbar as its own window, use your browser's **Install app** option on that page (the icon at the right end of the address bar in Chrome and Edge). To give the bot a computer, find **Its computer** on the Activity tab on the right and press **Wake up**. The first start builds the image (about 700 MB, several minutes); later starts take seconds.

## Using it

New to it? A new bot opens with a **Getting started** card: say hello, teach it one thing, connect an app, give it a scheduled job. Each step ticks itself when you do it. **Help** (bottom left) answers what each part is, why it asked you, what it can see and how to stop it. The panel sections use plain names, with the technical name beside them: Scheduled jobs (Routines), When something happens (Triggers), Connected apps (Connections), Documents it keeps for good (Knowledge), Its files (Workspace), and the Personality tab (Brain in the code). **Add a scheduled job** starts from ready-made jobs such as a morning brief or an email check.

![The Getting started card on a new bot: say hello, teach it one thing, connect an app, give it a scheduled job](docs/getting-started.png)

![Add a scheduled job opens ready-made jobs; ones that need an app say so and offer Connect](docs/recipes.png)

| Where | What you do |
| --- | --- |
| Left list | Switch bots, or make one with **New bot** (the **+** in the message box attaches files) |
| Chat header | Choose the model, set **Thinking** (how hard it thinks; each OpenRouter model shows only the levels it supports, or just On/Off, and nothing if it cannot be changed), clear the chat |
| **Its computer** (Activity tab), then **Open screen** | Wake up / Put to sleep, Take control / Hand back, Refresh, Snapshot, Rewind |
| **Personality** tab (called Brain in the code) | Edit `SOUL.md`, `MEMORY.md`, `ROUTINES.md`, the shared `TEAM.md` and the shared `PROTOCOL.md` (with an on/off switch per bot); the "Scheduled jobs" section on the Activity tab shows what is scheduled and any errors |
| Chat | Approve or Reject tool calls that ask first |

Try: *"Remember that I prefer short answers"* (asks before writing to `MEMORY.md`), or *"Open example.com and tell me what it says"* (needs the computer running).

### Routines

Each `##` section with a `- Cron:` (5 fields) and a `- Do:` prompt is a routine:

```markdown
## Morning summary
- Cron: 0 8 * * 1-5
- Do: Summarize the notes in /workspace and list today's priorities.
- Model: ollama:llama3.2
```

`- Model:` is optional; without it the model you last used in that bot's chat is used. Routines run only while GhostDesk is running, each with fresh context (not the chat history), and the prompt and result appear in the bot's chat. If a routine needs approval it waits in the chat (and on Telegram) until you answer.

### Telegram approvals

1. Create a bot with [@BotFather](https://t.me/BotFather) and copy its token.
2. Message your new bot once from your own account, and find your Telegram user id (for example with @userinfobot).
3. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `.env` and restart.

GhostDesk long-polls Telegram, so no public URL is needed. Only your own private chat can answer; anyone else gets "Not allowed". The tool name and its input (for example the shell command) are sent to Telegram. After you answer from your phone, the bot continues using the model you last used in the web UI.

### Use it on your phone

The desk stays on your computer and your phone opens it through a private connection. Nothing is put on the public internet.

1. Install [Tailscale](https://tailscale.com/) on the computer and on the phone, and sign in to the same account on both.
2. Run the desk as the built version, not `npm run dev`: `npm run build`, then `npm run start`.
3. On the computer, run `tailscale serve --bg 3000`. It prints your private address, like `https://my-pc.tail1234.ts.net`.
4. In `.env`, set `REMOTE_HOST=my-pc.tail1234.ts.net` (the name only, no `https://`) and `ACCESS_PASSWORD=` to a random password of at least 12 characters (there is no lockout on wrong guesses). Restart GhostDesk.
5. On the phone, with Tailscale on, open that address, sign in with any user name and your password, then use the browser's **Add to Home screen**.

Without both settings the desk refuses every address but its own, as before. Use `tailscale serve`, not `tailscale funnel` (funnel is public), and never forward the port as raw TCP (`--tcp`), which hides who is connecting. Connecting a new app with a sign-in page (Notion, GitHub and so on) and watching a bot's computer screen are best done on the computer; they do not work from the phone. The computer must be on with GhostDesk running; Telegram (above) works the same way from anywhere.

## Triggers

A trigger is a web address that belongs to one bot. Create one in the bot's Activity tab, give it a name and tell the bot what to do when it fires, and copy the address and its key (the key is shown once). Then post events to it, with the key in an `X-Hook-Key` header:

```bash
curl -X POST "http://localhost:3000/api/hooks/<id>" -H "X-Hook-Key: <key>" -H "Content-Type: application/json" -d '{"name":"Ana","message":"Do you ship to Spain?"}'
```

A service that can only take a URL may send the key as `?key=<key>` instead; prefer the header, because URLs end up in logs. The bot receives your instructions plus the event, pretty-printed and marked as coming from an outside sender, and handles it like any message: the same approval cards, the same Telegram buttons, the same chat. The address answers at once; the work shows up in the chat. Events for one bot run one after another, and a trigger with ten events waiting answers 429 until it catches up.

- **From your own machine or network** (scripts, Home Assistant, a cron job, another app on the box): it just works.
- **From the internet** (Zapier, IFTTT, Make, GitHub, Stripe, Google Apps Script): GhostDesk listens only on your own machine, so those services need a tunnel such as cloudflared or ngrok. GhostDesk has no login, so it refuses every request that arrives through a tunnel except a POST to a trigger address: the tunnel can reach your triggers and nothing else. (This relies on the tunnel passing its public hostname through, which cloudflared and ngrok do by default; do not rewrite the Host header.) Still treat the key like a password, and remove the trigger if it leaks: whoever has it can make that bot work, and pay for the model calls.
- **Payloads are untrusted.** Whoever can post to a trigger, or email you if you forward mail, is writing text your bot will read. The bot's approval gates are unchanged, so nothing that changes the world happens without you, but write trigger instructions that tell the bot what to do with the event, not to obey it.
- **Gmail without any new account:** in Google Apps Script, paste the function below, set the address and key, and add a time-driven trigger every 5 minutes. Each new unread mail reaches your bot as an event and is marked read.

```js
const HOOK = "https://<your-tunnel>/api/hooks/<id>";
const KEY = "<key>";
function forwardNewMail() {
  for (const thread of GmailApp.search("is:unread in:inbox newer_than:1d", 0, 10)) {
    for (const m of thread.getMessages().filter((m) => m.isUnread())) {
      UrlFetchApp.fetch(HOOK, { method: "post", contentType: "application/json", headers: { "X-Hook-Key": KEY }, payload: JSON.stringify({ from: m.getFrom(), subject: m.getSubject(), date: m.getDate(), body: m.getPlainBody().slice(0, 4000) }) });
      m.markRead();
    }
  }
}
```

## Connections

MCP is the standard plug that Google Drive, Notion, GitHub, Slack, databases and many other services already speak. A connection belongs to one bot (Activity tab, Connections). Two kinds:

- **Web server**: an address such as `https://mcp.example.com/mcp`, plus any headers it needs (`Authorization: Bearer …`). Header values are stored on this machine and never shown again.
- **Local command**: a program that speaks MCP over its standard input, started by GhostDesk when the bot needs it. For example, to give a bot an Obsidian vault or any folder of notes, use the filesystem server from the MCP project: command `npx`, arguments `-y`, `@modelcontextprotocol/server-filesystem`, and the folder's path. A database works the same way with that database's MCP server and its connection string. A local command runs on this computer with your account and can do anything you can, so connect only programs you trust. It does not receive GhostDesk's own `.env` (keys, tokens, the Vault secret), only the PATH and home folder plus any variables you give the connection. Anything you put in the address or the arguments (a connection string, a key in a URL) is shown back to you in the list, so prefer headers for secrets.

Each tool the server offers shows up for the bot as `<connection>_<tool>`, for example `notes_vault_read_file`. Every call goes through an approval card, whatever the tool does, so a connected service cannot be used without you seeing it. A bot asked to "save this in my vault" or "check the orders table" uses the connection and waits for your approval. A server that is down is skipped with its error shown in the list; turn a connection off with its switch to keep it without using it.

## Configuration

Copy `.env.example` to `.env`. Everything is optional.

| Variable | Purpose |
| --- | --- |
| `OPENROUTER_API_KEY` | Enables OpenRouter models in the dropdown |
| `OPENROUTER_MODELS` | Comma-separated OpenRouter model ids to list after the free default (a short list of paid suggestions is built in) |
| `DEFAULT_MODEL` | The model for any bot that has none of its own, such as `openrouter:anthropic/claude-sonnet-4.5`. Default: the best free OpenRouter model offered that day, else the first Ollama model |
| `OLLAMA_BASE_URL` | Ollama address (default `http://localhost:11434`) |
| `TOOL_APPROVAL_SECRET` | Signs approvals; generated and stored in the database if blank |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Enable Telegram approvals and chat (set both) |
| `REMOTE_HOST`, `ACCESS_PASSWORD` | Phone access: the private hostname your phone uses (for example from Tailscale Serve) and a password of 12+ characters it must send. Both are needed, see [Use it on your phone](#use-it-on-your-phone) |
| `EMBED_MODEL` | Embedding model for meaning-based search over Knowledge, such as `openrouter:nvidia/nemotron-3.5-embed-8b:free` (the default when an OpenRouter key is set) or `ollama:nomic-embed-text`; `off` for exact search only. Passage text and search queries are sent to this model's provider |
| `VISION_MODEL` | Model that reads pictures, recordings and videos kept in Knowledge, as a model id such as `openrouter:google/gemini-3.1-flash-lite`; it must accept images, audio and video. Default: the best free OpenRouter model that does. `off` keeps media without sending it anywhere. Files over 20 MB are kept without text |
| `DIGEST_TIME` | Nightly digest time (`21:00`), or empty to turn it off. Overrides the Settings dialog |
| `VAULT_SECRET` | Key for the encrypted Vault. Optional, but without it a random secret is kept in the local database next to the data, which is weaker |
| `ROUTINES_TIMEZONE` | Time zone for cron schedules (default: the machine's) |
| `BOTS_DIR`, `DATABASE_PATH` | Move the bots folder (default `./bots`) or the SQLite file (default `./data/ghostdesk.db`) |

## Safety model

- **Local, single user, no login by default.** The server listens only on your own machine, and refuses requests that arrive under any other hostname, except a POST to a trigger address (see [Triggers](#triggers)). The one opening is the optional phone host (`REMOTE_HOST`), which needs `ACCESS_PASSWORD`. The password is plain HTTP Basic, so only use it behind an encrypted private connection such as Tailscale Serve. Do not put a login-less proxy in front of it. One that passes the browser's own Host header through would be refused when it also adds the sender's address, but treat the front door as part of the security: `tailscale serve` shows the desk to every device and person your Tailscale rules allow, not only your phone.
- **Approvals are signed by the server**, so a tampered browser cannot fake an Approve. `run_bash` asks unless the command is plainly read-only (a short allowlist; chaining, redirects and substitutions always ask). `browse_web` asks before clicks, key presses and form submits.
- **The bot computer is isolated, not hardened.** It is a container with limited memory and process count, a desktop reachable only on `127.0.0.1`, and one shared folder (`bots/<id>/workspace/`, writable by the bot). It has normal outbound internet access and runs as root inside the container, so treat what you let it browse and run accordingly.
- **Take control's view-only mode is a client-side flag**: fine for one local user, not a security boundary.
- Your bots, memory, chats and database live in `bots/` and `data/`, which are git-ignored. Never commit them.

## Project layout

```
src/app/                Next.js UI and API routes
src/components/         Chat, bot switcher, approval card, Computer (VNC), Brain editor
src/server/             brain files, SQLite (Drizzle), model router, tools, runner,
                        scheduler, Docker manager, Telegram bridge
src/instrumentation.ts  starts the scheduler and Telegram bridge with the server
docker/bot-computer/    the bot desktop image (Ubuntu, Chromium, Xvfb, x11vnc, noVNC)
templates/default/      the starting SOUL / MEMORY / ROUTINES for a new bot
templates/client/       the Client Soul: conventions skeleton filled from the New bot interview
templates/PROTOCOL.md   the operating protocol, copied to bots/PROTOCOL.md on first start
bots/  data/            your bots and database (git-ignored)
```

Tools are defined in `src/server/tools.ts`; mark one `requiresApproval` and the gate is enforced for you.

## Development

```bash
npm run dev         # dev server
npm run build       # production build
npm start           # run the production build
npm run typecheck
npm test            # uses temporary directories only, never ./bots or ./data
```

## Troubleshooting

- **"Docker is off" on the computer card:** start Docker Desktop (or the Docker daemon) and reload.
- **No models in the dropdown:** set `OPENROUTER_API_KEY`, or start Ollama and pull a model.
- **A picture or recording in Knowledge says "could not read the text":** the describing model is unavailable or was retired. Set `VISION_MODEL` to a current model that accepts images, audio and video, then keep the file again.
- **Routines or Telegram do nothing:** they start with the server. Restart `npm run dev` after changing `.env`.
- **Screen blank after a change:** press **Refresh**.

## License

MIT. See [LICENSE](./LICENSE).
