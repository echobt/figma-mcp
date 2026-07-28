/**
 * RED→GREEN: MCP guide must ship complete rules/UCs and be loadable by the server helpers.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

import {
  loadMcpGuide,
  assertMcpGuideComplete,
  MCP_GUIDE_URI,
  MCP_GUIDE_INSTRUCTIONS,
  MCP_GUIDE_REQUIRED_SECTIONS,
} from "../src/mcp/mcp-guide.js";

describe("MCP_GUIDE.md contract", () => {
  it("exists at package root with all required agent sections", () => {
    const rootGuide = join(process.cwd(), "MCP_GUIDE.md");
    assert.equal(existsSync(rootGuide), true, "MCP_GUIDE.md must exist at package root");
    const text = readFileSync(rootGuide, "utf8");
    const missing = assertMcpGuideComplete(text);
    assert.deepEqual(
      missing,
      [],
      `MCP_GUIDE.md missing sections: ${missing.join(", ")}`
    );
    assert.ok(text.length > 4000, "guide should be substantial for agents");
    // Use-case catalog density
    for (const uc of ["UC-01", "UC-04", "UC-07", "UC-15", "UC-W1"]) {
      assert.ok(text.includes(uc), `missing use case ${uc}`);
    }
  });
});

describe("loadMcpGuide", () => {
  it("loads full guide from disk (not fallback) in dev tree", () => {
    const { markdown, sourcePath } = loadMcpGuide();
    assert.ok(sourcePath, "expected MCP_GUIDE.md resolved on disk");
    assert.ok(sourcePath!.endsWith("MCP_GUIDE.md"));
    const missing = assertMcpGuideComplete(markdown);
    assert.deepEqual(missing, []);
    assert.ok(markdown.includes("MUST NOT invent"));
    assert.ok(!markdown.includes("Full guide missing from this install"));
  });

  it("exposes stable resource URI and server instructions", () => {
    assert.equal(MCP_GUIDE_URI, "figma-mcp://guide");
    assert.ok(MCP_GUIDE_INSTRUCTIONS.includes("get_mcp_guide"));
    assert.ok(MCP_GUIDE_INSTRUCTIONS.includes("never invent"));
    assert.ok(MCP_GUIDE_REQUIRED_SECTIONS.length >= 8);
  });
});
