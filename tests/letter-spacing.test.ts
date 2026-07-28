import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeLetterSpacingPx } from "../src/parser/letter-spacing.js";

describe("normalizeLetterSpacingPx", () => {
  it("converts PERCENT to px via fontSize", () => {
    assert.equal(normalizeLetterSpacingPx({ value: 10, units: "PERCENT" }, 20), 2);
  });

  it("converts PERCENTAGE and FONT_SIZE_% aliases", () => {
    assert.equal(normalizeLetterSpacingPx({ value: 50, units: "PERCENTAGE" }, 16), 8);
    assert.equal(normalizeLetterSpacingPx({ value: 25, units: "FONT_SIZE_%" }, 40), 10);
  });

  it("passes PIXELS / UNIT_PIXELS / PIXEL as px", () => {
    assert.equal(normalizeLetterSpacingPx({ value: 1.5, units: "PIXELS" }, 16), 1.5);
    assert.equal(normalizeLetterSpacingPx({ value: 2, units: "UNIT_PIXELS" }, 16), 2);
    assert.equal(normalizeLetterSpacingPx({ value: 3, units: "PIXEL" }, 16), 3);
  });

  it("treats bare number as px", () => {
    assert.equal(normalizeLetterSpacingPx(4, 16), 4);
  });

  it("returns 0 for missing/invalid", () => {
    assert.equal(normalizeLetterSpacingPx(undefined, 16), 0);
    assert.equal(normalizeLetterSpacingPx(null, 16), 0);
    assert.equal(normalizeLetterSpacingPx({ units: "PERCENT" }, 16), 0);
  });
});
