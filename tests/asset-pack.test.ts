/**
 * Given / When / Then — exportAssetPack packing helper with synthetic node
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { encodeCommandsBlob } from "../src/export/geometry.js";
import { exportAssetPack, exportNodeAssets } from "../src/export/asset-pack.js";
import type { FigNode } from "../src/parser/types.js";
import type { BlobEntry } from "../src/renderer/render-types.js";

function makeVectorNode(): FigNode {
  return {
    guid: { sessionID: 9, localID: 99 },
    type: "VECTOR",
    name: "Pack Icon",
    width: 32,
    height: 32,
    x: 0,
    y: 0,
    fillGeometry: [{ commandsBlob: 0, windingRule: "NONZERO" }],
    fills: [
      {
        type: "SOLID",
        visible: true,
        color: { r: 0, g: 0, b: 0, a: 1 },
      },
    ],
  } as unknown as FigNode;
}

describe("exportAssetPack", () => {
  it("writes MANIFEST.json, AGENTS.md, and node.svg with policy text", async () => {
    // Given
    const dir = await mkdtemp(join(tmpdir(), "asset-pack-"));
    const blobBytes = encodeCommandsBlob([
      { cmd: 1, values: [0, 0] },
      { cmd: 2, values: [32, 0] },
      { cmd: 2, values: [32, 32] },
      { cmd: 2, values: [0, 32] },
      { cmd: 0, values: [] },
    ]);
    const blobs: BlobEntry[] = [{ bytes: blobBytes }];
    const node = makeVectorNode();
    const nodeIndex = new Map<string, FigNode>([["9:99", node]]);

    try {
      // When
      const manifest = await exportAssetPack({
        filePath: "/tmp/fake.fig",
        outputDir: dir,
        nodeId: "9:99",
        document: node,
        blobs,
        nodeIndex,
        includeImages: false,
        includeVectors: true,
        includeScreens: false, // skip resvg in unit test
        includeSpecs: true,
        sourceFig: "fake.fig",
      });

      // Then
      assert.equal(manifest.version, 1);
      assert.match(manifest.policy, /MUST use these exported files/i);

      const agents = await readFile(join(dir, "AGENTS.md"), "utf-8");
      assert.match(agents, /MUST NOT invent/);
      assert.match(agents, /path/);

      const manRaw = await readFile(join(dir, "MANIFEST.json"), "utf-8");
      assert.ok(manRaw.includes("9:99") || manRaw.includes("nodes"));

      assert.ok(manifest.nodes.length >= 1);
      const svgPath = manifest.nodes[0].paths.svg;
      assert.ok(svgPath);
      const svg = await readFile(join(dir, svgPath!), "utf-8");
      assert.ok(svg.length > 50);
      assert.match(svg, /<path/);
      assert.match(svg, /M 0 0/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("exportNodeAssets", () => {
  it("writes node.svg with true geometry path", async () => {
    const dir = await mkdtemp(join(tmpdir(), "node-assets-"));
    const blobBytes = encodeCommandsBlob([
      { cmd: 1, values: [1, 2] },
      { cmd: 2, values: [3, 4] },
      { cmd: 0, values: [] },
    ]);
    const blobs: BlobEntry[] = [{ bytes: blobBytes }];
    const node = makeVectorNode();

    try {
      const result = await exportNodeAssets(node, {
        outputDir: dir,
        blobs,
        writePng: false,
        writeSvg: true,
      });
      assert.ok(result.svgPath);
      assert.ok(result.written.includes(result.svgPath!));
      const svg = await readFile(result.svgPath!, "utf-8");
      assert.match(svg, /M 1 2/);
      assert.match(svg, /L 3 4/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
