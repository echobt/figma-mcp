/**
 * Agent MCP guide loader.
 * Canonical rules/use-cases live in MCP_GUIDE.md at package root.
 * Bundled short fallback if the markdown is missing from the install.
 */

import { existsSync, readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

export const MCP_GUIDE_URI = "figma-mcp://guide";

export const MCP_GUIDE_INSTRUCTIONS = [
  "Before implementing UI from any .fig file, call get_mcp_guide (or read resource figma-mcp://guide).",
  "HARD RULE: never invent or hand-write SVG path d attributes — use export_asset_pack / export_node_assets files.",
  "Primary workflow: list_pages → find frame → export_asset_pack → open MANIFEST/AGENTS.md + node.svg/vectors/images → export_design_spec for exact text → implement from files → render_screen only for QA.",
  "Prefer absolute filePath and tool outputPath/outputDir; open files on disk instead of redrawing from vision or base64.",
  "Node IDs look like sessionId:localId (e.g. 3779:22748). Never invent IDs.",
].join("\n");

/** Minimal fallback if MCP_GUIDE.md is not packaged beside the build. */
const FALLBACK_GUIDE = `# @echobt/figma-mcp — Agent MCP Guide (fallback)

${MCP_GUIDE_INSTRUCTIONS}

## HARD RULES

1. MUST NOT invent SVG path \`d\` attributes.
2. MUST call export_asset_pack (or export_node_assets) and open real files.
3. MUST use exact text from export_design_spec / design-spec.json.
4. MUST prefer outputPath/outputDir then open the file.
5. Screenshots are QA only — not a license to redraw vectors.

Full guide missing from this install — reinstall package or restore MCP_GUIDE.md at package root.
`;

function candidateGuidePaths(): string[] {
  const here = dirname(fileURLToPath(import.meta.url));
  return [
    // package root when running from dist/mcp/*.js
    join(here, "..", "..", "MCP_GUIDE.md"),
    // package root when running from src/mcp/*.ts via tsx
    join(here, "..", "..", "MCP_GUIDE.md"),
    // cwd (dev / smoke)
    join(process.cwd(), "MCP_GUIDE.md"),
    // nested monorepo cwd
    join(process.cwd(), "fig-mcp", "MCP_GUIDE.md"),
  ];
}

/**
 * Load the full agent MCP guide markdown.
 */
export function loadMcpGuide(): { markdown: string; sourcePath: string | null } {
  const seen = new Set<string>();
  for (const p of candidateGuidePaths()) {
    if (seen.has(p)) continue;
    seen.add(p);
    if (existsSync(p)) {
      return { markdown: readFileSync(p, "utf8"), sourcePath: p };
    }
  }
  return { markdown: FALLBACK_GUIDE, sourcePath: null };
}

/** Keys every published guide must contain (contract for agents + tests). */
export const MCP_GUIDE_REQUIRED_SECTIONS = [
  "HARD RULES",
  "MUST NOT invent",
  "export_asset_pack",
  "get_mcp_guide",
  "UC-04",
  "Decision tree",
  "Anti-patterns",
  "sessionId:localId",
  "AGENTS.md",
  "trueGeometry",
] as const;

export function assertMcpGuideComplete(markdown: string): string[] {
  const missing: string[] = [];
  for (const key of MCP_GUIDE_REQUIRED_SECTIONS) {
    if (!markdown.includes(key)) missing.push(key);
  }
  return missing;
}
