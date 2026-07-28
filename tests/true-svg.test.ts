/**
 * Given / When / Then — exportNodeTrueSvg from baked fillGeometry
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { encodeCommandsBlob } from "../src/export/geometry.js";
import { exportNodeTrueSvg } from "../src/export/true-svg.js";
import type { FigNode } from "../src/parser/types.js";
import type { BlobEntry } from "../src/renderer/render-types.js";

describe("exportNodeTrueSvg", () => {
  it("emits matching path d from synthetic fillGeometry commands", () => {
    // Given
    const blobBytes = encodeCommandsBlob([
      { cmd: 1, values: [0, 0] },
      { cmd: 2, values: [24, 0] },
      { cmd: 2, values: [24, 24] },
      { cmd: 2, values: [0, 24] },
      { cmd: 0, values: [] },
    ]);
    const blobs: BlobEntry[] = [{ bytes: blobBytes }];
    const node = {
      guid: { sessionID: 1, localID: 2 },
      type: "VECTOR",
      name: "square-icon",
      width: 24,
      height: 24,
      x: 0,
      y: 0,
      fillGeometry: [{ commandsBlob: 0, windingRule: "NONZERO" }],
      fills: [
        {
          type: "SOLID",
          visible: true,
          color: { r: 0.1, g: 0.2, b: 0.3, a: 1 },
        },
      ],
    } as unknown as FigNode;

    // When
    const result = exportNodeTrueSvg(node, { blobs });

    // Then
    assert.ok(result.svg.includes("<path"));
    assert.match(result.svg, /d="M 0 0/);
    assert.match(result.svg, /L 24 0/);
    assert.match(result.svg, /L 24 24/);
    assert.equal(result.usedTrueGeometry, true);
    assert.equal(result.width, 24);
    assert.equal(result.height, 24);
  });

  it("emits exact text characters for TEXT nodes", () => {
    const node = {
      guid: { sessionID: 1, localID: 3 },
      type: "TEXT",
      name: "label",
      width: 100,
      height: 20,
      characters: "Hello Fig",
      style: { fontFamily: "Inter", fontSize: 16, fontWeight: 600 },
      fills: [{ type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 }, visible: true }],
    } as unknown as FigNode;

    const result = exportNodeTrueSvg(node, {});
    assert.match(result.svg, /Hello Fig/);
    assert.match(result.svg, /<text /);
  });
});
