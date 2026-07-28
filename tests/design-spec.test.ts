import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDesignSpec } from "../src/export/design-spec.js";
import type { SceneNode } from "../src/parser/types.js";

describe("buildDesignSpec", () => {
  it("returns expected shape for a synthetic frame with text", () => {
    const textNode: SceneNode = {
      guid: { sessionID: 1, localID: 2 },
      type: "TEXT",
      name: "Title",
      characters: "Hello",
      x: 10,
      y: 20,
      width: 100,
      height: 24,
      fills: [
        {
          type: "SOLID",
          color: { r: 0.1, g: 0.2, b: 0.3, a: 1 },
        },
      ],
      style: {
        fontFamily: "Inter",
        fontWeight: 600,
        fontSize: 16,
        textAlignHorizontal: "LEFT",
        textAlignVertical: "TOP",
        letterSpacing: 0.5,
        lineHeightUnit: "PIXELS",
      },
    };

    const frame: SceneNode = {
      guid: { sessionID: 1, localID: 1 },
      type: "FRAME",
      name: "Card",
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      fills: [
        {
          type: "SOLID",
          color: { r: 1, g: 1, b: 1, a: 1 },
        },
      ],
      children: [textNode],
    };

    const spec = buildDesignSpec(frame, 4);
    assert.equal(spec.nodeId, "1:1");
    assert.equal(spec.name, "Card");
    assert.equal(spec.type, "FRAME");
    assert.ok(spec.bounds);
    assert.equal(spec.bounds!.width, 200);
    assert.ok(spec.css.width);
    assert.ok(Array.isArray(spec.tokens.colors));
    assert.ok(spec.tokens.colors.length >= 1);
    assert.ok(spec.tokens.fonts.some((f) => f.family === "Inter"));
    assert.ok(spec.tree);
    assert.equal(spec.text.length, 1);
    assert.equal(spec.text[0]!.content, "Hello");
  });
});
