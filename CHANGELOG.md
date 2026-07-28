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
