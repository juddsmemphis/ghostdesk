import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import { RECIPES, recipeReady } from "../components/recipes";
import { toCron } from "../components/RoutineForm";
import { addRoutine, parseRoutines } from "./routines";

test("every ready-made job is a valid scheduled job", () => {
  assert.equal(new Set(RECIPES.map((r) => r.id)).size, RECIPES.length);
  let md = "# Routines\n";
  for (const r of RECIPES) md = addRoutine(md, { name: r.name, cron: toCron(r.when, r.time, r.day ?? 1, ""), prompt: r.prompt });
  const { routines, errors } = parseRoutines(md);
  assert.deepEqual(errors, []);
  assert.equal(routines.length, RECIPES.length);
});

test("a job that needs an app is offered only once that app is connected", () => {
  const email = RECIPES.find((r) => r.id === "email")!;
  assert.equal(recipeReady(email, []), false);
  assert.equal(recipeReady(email, ["Notion"]), false);
  assert.equal(recipeReady(email, ["Gmail"]), true);
  assert.equal(recipeReady(email, ["Outlook, OneDrive and Microsoft 365"]), true);
  assert.equal(recipeReady(RECIPES.find((r) => r.id === "brief")!, []), true);
});
