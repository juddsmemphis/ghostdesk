import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import { describeMedia, MEDIA_MAX, mediaModelId } from "./media";
import { textModel } from "./test-mock";

test("media becomes text through a model that can see and hear; without one it stays silent", async () => {
  assert.equal(await mediaModelId(), ""); // tests have no key and no setting
  process.env.VISION_MODEL = "off";
  assert.equal(await mediaModelId(), "");
  process.env.VISION_MODEL = "openrouter:some/model";
  assert.equal(await mediaModelId(), "openrouter:some/model");
  delete process.env.VISION_MODEL;
  assert.equal(await describeMedia("image", Buffer.from([1, 2, 3]), "image/png"), "");
  assert.equal(await describeMedia("image", Buffer.from([1, 2, 3]), "image/png", textModel("A lime ghost on black.\n\nText in the picture\nGhostDesk")), "A lime ghost on black.\n\nText in the picture\nGhostDesk");
  assert.equal(await describeMedia("audio", Buffer.from([1]), "audio/wav", textModel("Speaker 1: hello")), "Speaker 1: hello");
  await assert.rejects(describeMedia("video", Buffer.alloc(MEDIA_MAX + 1), "video/mp4", textModel("x")), /over 20 MB/);
});
