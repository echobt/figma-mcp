import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseFigArchive, LazyImageStore } from "../src/parser/fig-reader.js";
import { buildStoredZip } from "./helpers/zip-fixture.js";

describe("lazy ImageStore", () => {
  it("does not inflate image pages until get()", () => {
    const bigStub = new Uint8Array(256 * 1024);
    for (let i = 0; i < bigStub.length; i++) bigStub[i] = i % 251;

    // Minimal canvas.fig placeholder (not a real kiwi doc — only archive layer tested)
    const canvas = new TextEncoder().encode("fig-kiwi-stub");
    const meta = new TextEncoder().encode(JSON.stringify({ name: "test" }));
    const thumb = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const zip = buildStoredZip([
      { name: "canvas.fig", data: canvas },
      { name: "meta.json", data: meta },
      { name: "thumbnail.png", data: thumb },
      { name: "images/abcdef0123456789abcdef0123456789abcdef01", data: bigStub },
      { name: "images/1111111111111111111111111111111111111111", data: new Uint8Array([1, 2, 3]) },
    ]);

    const archive = parseFigArchive(zip);
    assert.ok(archive.canvasFig.length > 0);
    assert.equal(archive.images.size, 2);
    assert.deepEqual(
      archive.images.listHashes().sort(),
      [
        "1111111111111111111111111111111111111111",
        "abcdef0123456789abcdef0123456789abcdef01",
      ].sort(),
    );

    const store = archive.images as LazyImageStore;
    assert.equal(store.cachedCount, 0, "no images decoded at open");

    const metaBig = archive.images.getMeta("abcdef0123456789abcdef0123456789abcdef01");
    assert.ok(metaBig);
    assert.equal(metaBig!.uncompressedSize, bigStub.length);
    assert.equal(store.cachedCount, 0, "getMeta must not decode");

    assert.equal(archive.images.has("abcdef0123456789abcdef0123456789abcdef01"), true);
    assert.equal(store.cachedCount, 0, "has must not decode");

    const data = archive.images.get("abcdef0123456789abcdef0123456789abcdef01");
    assert.ok(data);
    assert.equal(data!.length, bigStub.length);
    assert.equal(store.cachedCount, 1, "get decodes once");

    // second get hits cache
    const data2 = archive.images.get("abcdef0123456789abcdef0123456789abcdef01");
    assert.equal(data2, data);
    assert.equal(store.cachedCount, 1);
  });
});
