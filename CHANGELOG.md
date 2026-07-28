# Changelog

## 1.2.0 — echobt fork

Complete fork of bilalba/fig-mcp with agent-focused hardening:

- Package `@echobt/figma-mcp`, bins `figma-mcp` + `fig-mcp`
- Lazy ZIP `ImageStore` (images inflated on demand)
- `export_design_spec` + `save_node_assets` MCP tools
- `render_screen` pixelPerfect / outputPath / dual image+JSON responses
- `get_image` / `get_thumbnail` return MCP image content
- INSTANCE expansion when overrides are empty
- Letter-spacing unit normalization (PERCENT → px)
- node:test suite + TAOSCAN smoke harness

Upstream: https://github.com/bilalba/fig-mcp

## 1.3.0 — true geometry asset packs

- `export_asset_pack` / `export_node_assets` — file-first packaging with AGENTS.md anti-hallucination policy
- True-geometry SVG from Figma `fillGeometry`/`strokeGeometry` commandsBlob
- `render_screen` defaults to `trueGeometry=true`
- `get_vector` prefers real blob geometry and outputPath
- Removed 1000-vertex hard fail on complex vector networks
- **`get_mcp_guide`** + resource `figma-mcp://guide` + initialize `instructions` — full agent rules/UC catalog (`MCP_GUIDE.md`) so agents do not invent SVG or misuse tools

