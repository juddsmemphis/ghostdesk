import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Import this first in every test file. See CLAUDE.md: tests must never touch ./bots or ./data.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ghostdesk-test-"));
process.env.BOTS_DIR = path.join(tmp, "bots");
process.env.DATABASE_PATH = path.join(tmp, "data", "test.db");
// Tests never call a paid model, whatever the shell has set.
delete process.env.OPENROUTER_API_KEY;
delete process.env.VISION_MODEL;
delete process.env.EMBED_MODEL;

for (const p of [process.env.BOTS_DIR, process.env.DATABASE_PATH]) {
  if (path.resolve(p).startsWith(process.cwd() + path.sep)) throw new Error(`Test path ${p} is inside the repo`);
}
