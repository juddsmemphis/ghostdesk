import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

// The help text names real controls; if one of them is renamed, this fails so the text gets updated with it.
test("the help text only names buttons that exist in the app", () => {
  const help = fs.readFileSync("src/components/Help.tsx", "utf8");
  const ui = ["Chat.tsx", "Profile.tsx", "Computer.tsx", "Rail.tsx"].map((f) => fs.readFileSync(`src/components/${f}`, "utf8")).join("\n");
  for (const word of ["Stop", "Put to sleep", "Vault", "Settings", "Activity", "Library", "Personality"]) {
    assert.ok(help.includes(word), `help mentions ${word}`);
    assert.ok(ui.includes(word), `the app still has ${word}`);
  }
});
