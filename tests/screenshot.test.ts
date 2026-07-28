import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateScreenshot } from "../src/renderer/screenshot.js";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="#fff"/><text x="10" y="40" font-size="24">Hi</text></svg>`;

describe("generateScreenshot pixelPerfect", () => {
  it("clamps to 800x600 by default", async () => {
    const shot = await generateScreenshot(svg, {});
    assert.ok(shot.width <= 800);
    assert.ok(shot.height <= 600);
    assert.ok(shot.bytes > 0);
  });

  it("skips clamp when pixelPerfect true", async () => {
    const shot = await generateScreenshot(svg, { pixelPerfect: true, scale: 1 });
    assert.equal(shot.width, 1200);
    assert.equal(shot.height, 900);
  });

  it("skips clamp when maxWidth is 0", async () => {
    const shot = await generateScreenshot(svg, { maxWidth: 0, maxHeight: 0 });
    assert.equal(shot.width, 1200);
    assert.equal(shot.height, 900);
  });

  it("applies scale under pixelPerfect", async () => {
    const shot = await generateScreenshot(svg, { pixelPerfect: true, scale: 0.5 });
    assert.equal(shot.width, 600);
    assert.equal(shot.height, 450);
  });
});
