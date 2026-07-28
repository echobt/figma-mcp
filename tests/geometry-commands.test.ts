/**
 * Given / When / Then — decodeCommandsBlob + geometryToSvgPathD
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  decodeCommandsBlob,
  encodeCommandsBlob,
  geometryToSvgPathD,
  nodeFillStrokePaths,
  decodeCommandsArray,
} from "../src/export/geometry.js";
import type { SceneNode } from "../src/parser/types.js";
import type { BlobEntry } from "../src/renderer/render-types.js";
import { IDENTITY_TRANSFORM } from "../src/renderer/render-types.js";

describe("decodeCommandsBlob", () => {
  it("decodes M/L/Z path bytes into PathCommand[] when given known blob", () => {
    // Given: M 10 20 L 30 40 Z
    const bytes = encodeCommandsBlob([
      { cmd: 1, values: [10, 20] },
      { cmd: 2, values: [30, 40] },
      { cmd: 0, values: [] },
    ]);

    // When
    const commands = decodeCommandsBlob(bytes);

    // Then
    assert.equal(commands.length, 3);
    assert.deepEqual(commands[0], { cmd: 1, values: [10, 20] });
    assert.deepEqual(commands[1], { cmd: 2, values: [30, 40] });
    assert.deepEqual(commands[2], { cmd: 0, values: [] });
  });

  it("returns empty array when bytes empty", () => {
    assert.deepEqual(decodeCommandsBlob(new Uint8Array()), []);
  });
});

describe("geometryToSvgPathD", () => {
  it("builds SVG d from M/L commands with identity transform", () => {
    const commands = [
      { cmd: 1, values: [0, 0] },
      { cmd: 2, values: [100, 50] },
      { cmd: 0, values: [] },
    ];
    const d = geometryToSvgPathD(commands, IDENTITY_TRANSFORM);
    assert.match(d, /^M 0 0/);
    assert.match(d, /L 100 50/);
    assert.match(d, /Z$/);
  });
});

describe("decodeCommandsArray", () => {
  it("parses string/number command arrays", () => {
    const commands = decodeCommandsArray(["M", 1, 2, "L", 3, 4, "Z"]);
    assert.equal(commands.length, 3);
    assert.deepEqual(commands[0], { cmd: 1, values: [1, 2] });
    assert.deepEqual(commands[1], { cmd: 2, values: [3, 4] });
    assert.deepEqual(commands[2], { cmd: 0, values: [] });
  });
});

describe("nodeFillStrokePaths", () => {
  it("emits fill path d from fillGeometry commandsBlob", () => {
    const blobBytes = encodeCommandsBlob([
      { cmd: 1, values: [0, 0] },
      { cmd: 2, values: [10, 0] },
      { cmd: 2, values: [10, 10] },
      { cmd: 2, values: [0, 10] },
      { cmd: 0, values: [] },
    ]);
    const blobs: BlobEntry[] = [{ bytes: blobBytes }];
    const node = {
      type: "VECTOR",
      name: "icon",
      fillGeometry: [{ commandsBlob: 0, windingRule: "NONZERO" }],
      fills: [{ type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, visible: true }],
    } as unknown as SceneNode;

    const paths = nodeFillStrokePaths(node, blobs);
    assert.equal(paths.length, 1);
    assert.equal(paths[0].kind, "fill");
    assert.match(paths[0].d, /M 0 0/);
    assert.match(paths[0].d, /L 10 0/);
    assert.equal(paths[0].windingRule, "NONZERO");
  });

  it("uses commands array when no blob", () => {
    const node = {
      type: "VECTOR",
      name: "arr",
      fillGeometry: [{ commands: ["M", 5, 5, "L", 15, 5, "Z"] }],
    } as unknown as SceneNode;
    const paths = nodeFillStrokePaths(node, undefined);
    assert.equal(paths.length, 1);
    assert.match(paths[0].d, /M 5 5/);
    assert.match(paths[0].d, /L 15 5/);
  });
});
