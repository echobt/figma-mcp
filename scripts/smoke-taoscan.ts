/**
 * Smoke tests against TAOSCAN mockup .fig (library-level, no MCP transport).
 * FIG_MCP_TAOSCAN env or default path.
 *
 * Scenarios:
 * S1 parse + lazy image store
 * S2 list hashes without full decode
 * S3 list_pages includes Home Page
 * S4 get Home node by id
 * S5 letter-spacing normalize
 * S6 pixelPerfect screenshot >50KB
 * S7 design spec export
 * S8 INSTANCE expand on Home
 * S9 export_asset_pack HOME → MANIFEST + AGENTS.md + true SVG
 */
import { writeFile, mkdir } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";

const FIG = process.env.FIG_MCP_TAOSCAN || "/root/TAOSCAN - Mockups.fig";
const OUT = "/tmp/opencode/fig-mcp-work/qa-out";
const HOME_ID = "3779:22748";

type Step = {
  id: string;
  name: string;
  ok: boolean;
  detail?: string;
  ms?: number;
};

async function main() {
  await mkdir(OUT, { recursive: true });
  const steps: Step[] = [];
  const t0 = Date.now();

  async function run(id: string, name: string, fn: () => Promise<string | void>) {
    const start = Date.now();
    try {
      const detail = (await fn()) ?? "ok";
      steps.push({ id, name, ok: true, detail: String(detail), ms: Date.now() - start });
    } catch (e) {
      steps.push({
        id,
        name,
        ok: false,
        detail: e instanceof Error ? e.message : String(e),
        ms: Date.now() - start,
      });
    }
  }

  if (!existsSync(FIG)) {
    const report = {
      fig: FIG,
      present: false,
      steps: [{ id: "S0", name: "fig exists", ok: false, detail: "missing file" }],
      elapsedMs: Date.now() - t0,
    };
    await writeFile(join(OUT, "smoke-report.json"), JSON.stringify(report, null, 2));
    console.error("FIG missing:", FIG);
    process.exit(0);
  }

  const {
    parseFigFile,
    buildNodeIdIndex,
    buildRawNodeIndex,
    findNodesByType,
  } = await import("../src/parser/index.js");
  const { resolveInstanceChildren } = await import("../src/parser/instance-resolver.js");
  const { renderScreen, generateScreenshot } = await import("../src/renderer/index.js");
  const { buildDesignSpec } = await import("../src/export/design-spec.js");
  const { normalizeLetterSpacingPx } = await import("../src/parser/letter-spacing.js");
  const { formatGUID } = await import("../src/parser/kiwi-parser.js");

  let parsed: Awaited<ReturnType<typeof parseFigFile>> | undefined;
  let nodeIndex: Map<string, import("../src/parser/types.js").FigNode> | undefined;

  await run("S1", "parseFigFile lazy images", async () => {
    parsed = await parseFigFile(FIG);
    const hashes = parsed.images.listHashes();
    return `images=${hashes.length} version=${parsed.version}`;
  });

  await run("S2", "listHashes without full decode", async () => {
    if (!parsed) throw new Error("no parse");
    const n = parsed.images.listHashes().length;
    let metas = 0;
    for (const h of parsed.images.listHashes().slice(0, 5)) {
      if (parsed.images.getMeta(h)) metas++;
    }
    if (n < 100) throw new Error(`expected many images, got ${n}`);
    return `count=${n} metaSample=${metas}`;
  });

  await run("S3", "list_pages includes Home Page", async () => {
    if (!parsed) throw new Error("no parse");
    const canvases = findNodesByType(parsed.document, "CANVAS");
    const names = canvases.map((c) => c.name);
    if (canvases.length < 10) throw new Error(`expected >=10 pages, got ${canvases.length}`);
    if (!names.includes("Home Page")) throw new Error(`Home Page missing: ${names.join(",")}`);
    return `pages=${canvases.length} includes=Home Page`;
  });

  await run("S4", "get_node_by_id Home", async () => {
    if (!parsed) throw new Error("no parse");
    nodeIndex = buildNodeIdIndex(parsed.document);
    const node = nodeIndex.get(HOME_ID);
    if (!node) throw new Error(`node ${HOME_ID} not found`);
    if (!/Home Page/i.test(node.name)) {
      throw new Error(`unexpected name: ${node.name}`);
    }
    return `id=${HOME_ID} name=${node.name} type=${node.type}`;
  });

  await run("S5", "letter-spacing normalize", async () => {
    const px = normalizeLetterSpacingPx({ value: 10, units: "PERCENT" }, 20);
    if (px !== 2) throw new Error(`expected 2 got ${px}`);
    const px2 = normalizeLetterSpacingPx({ value: -3, units: "PERCENT" }, 18);
    if (Math.abs(px2 - -0.54) > 0.001) throw new Error(`expected -0.54 got ${px2}`);
    return `percent10@20=${px} percent-3@18=${px2}`;
  });

  await run("S6", "pixelPerfect screenshot >50KB", async () => {
    if (!parsed || !nodeIndex) throw new Error("no parse");
    const raw = parsed.rawMessage ? buildRawNodeIndex(parsed.rawMessage) : new Map();
    const node = nodeIndex.get(HOME_ID);
    if (!node) throw new Error("no home");
    const svg = renderScreen(node, parsed.images, parsed.blobs, {
      includeImages: true,
      includeText: true,
      includeFills: true,
      includeStrokes: true,
      includeShadows: true,
      maxDepth: 40,
      nodeIndex,
      rawNodeIndex: raw,
    });
    const outPng = join(OUT, "S3-home-pixel.png");
    const outSvg = join(OUT, "S3-home-pixel.svg");
    await writeFile(outSvg, svg.svg);
    const shot = await generateScreenshot(svg.svg, { pixelPerfect: true, scale: 1 });
    await writeFile(outPng, Buffer.from(shot.base64, "base64"));
    if (shot.bytes < 50_000) {
      throw new Error(`png too small: ${shot.bytes} bytes`);
    }
    const ratioDesign = svg.width / svg.height;
    const ratioPng = shot.width / shot.height;
    if (Math.abs(ratioDesign - ratioPng) > 0.05) {
      throw new Error(`aspect mismatch design=${ratioDesign} png=${ratioPng}`);
    }
    // letter-spacing in svg should not be bare -3 for body
    if (/letter-spacing="-3"/.test(svg.svg)) {
      throw new Error('svg still has letter-spacing="-3"');
    }
    return `png=${shot.width}x${shot.height} bytes=${shot.bytes} svgBytes=${svg.svg.length}`;
  });

  await run("S7", "export_design_spec Home", async () => {
    if (!parsed || !nodeIndex) throw new Error("no parse");
    const node = nodeIndex.get(HOME_ID);
    if (!node) throw new Error("no home");
    const spec = buildDesignSpec(node, 4);
    await writeFile(join(OUT, "home-design-spec.json"), JSON.stringify(spec, null, 2));
    if (!spec.css || typeof spec.css !== "object") throw new Error("missing css");
    if (!spec.tokens?.colors?.length) throw new Error("missing token colors");
    return `name=${spec.name} texts=${spec.text.length} colors=${spec.tokens.colors.length}`;
  });

  await run("S8", "INSTANCE expand on Home", async () => {
    if (!parsed || !nodeIndex) throw new Error("no parse");
    const raw = parsed.rawMessage ? buildRawNodeIndex(parsed.rawMessage) : new Map();
    const node = nodeIndex.get(HOME_ID);
    if (!node) throw new Error("no home");
    let expanded = 0;
    let empty = 0;
    function walk(n: typeof node) {
      if (n.type === "INSTANCE") {
        const scene = n as {
          symbolData?: { symbolID?: { sessionID: number; localID: number } };
          guid?: { sessionID: number; localID: number };
        };
        const sid = scene.symbolData?.symbolID;
        if (sid) {
          const key = formatGUID(sid);
          const symbol = nodeIndex!.get(key);
          if (symbol) {
            const kids = resolveInstanceChildren(n, symbol, raw, nodeIndex!);
            if (kids && kids.length > 0) expanded++;
            else empty++;
          }
        }
      }
      if (n.children) for (const c of n.children) walk(c as typeof n);
    }
    walk(node);
    if (expanded < 5) throw new Error(`expected expanded instances >=5, got ${expanded}`);
    return `expanded=${expanded} empty=${empty}`;
  });

  await run("S9", "export_asset_pack HOME", async () => {
    if (!parsed || !nodeIndex) throw new Error("no parse");
    const { exportAssetPack } = await import("../src/export/asset-pack.js");
    const { readFile, stat } = await import("fs/promises");
    const { existsSync } = await import("fs");
    const packDir = join(OUT, "asset-pack-home");
    const raw = parsed.rawMessage ? buildRawNodeIndex(parsed.rawMessage) : new Map();
    const manifest = await exportAssetPack({
      filePath: FIG,
      outputDir: packDir,
      nodeId: HOME_ID,
      document: parsed.document,
      images: parsed.images,
      blobs: parsed.blobs,
      nodeIndex,
      rawNodeIndex: raw,
      includeImages: true,
      includeVectors: true,
      includeScreens: true,
      includeSpecs: true,
      maxDepth: 40,
      sourceFig: FIG,
    });
    if (!existsSync(join(packDir, "MANIFEST.json"))) {
      throw new Error("MANIFEST.json missing");
    }
    if (!existsSync(join(packDir, "AGENTS.md"))) {
      throw new Error("AGENTS.md missing");
    }
    const agents = await readFile(join(packDir, "AGENTS.md"), "utf-8");
    if (!agents.includes("MUST NOT invent")) {
      throw new Error("AGENTS.md missing MUST NOT invent policy");
    }
    if (manifest.nodes.length < 1) throw new Error("no nodes in manifest");
    const svgRel = manifest.nodes[0].paths.svg;
    if (!svgRel) throw new Error("no node.svg path");
    const svgStat = await stat(join(packDir, svgRel));
    if (svgStat.size < 5_000) {
      throw new Error(`node.svg too small: ${svgStat.size}`);
    }
    const pngRel = manifest.nodes[0].paths.png;
    if (pngRel) {
      const pngStat = await stat(join(packDir, pngRel));
      if (pngStat.size < 20_000) {
        throw new Error(`node.png too small: ${pngStat.size}`);
      }
    } else {
      throw new Error("node.png missing");
    }
    const hasVectors =
      manifest.totals.vectors > 0 ||
      (manifest.nodes[0].vectors?.length ?? 0) > 0;
    return `nodes=${manifest.totals.nodes} svgBytes=${svgStat.size} vectors=${manifest.totals.vectors} images=${manifest.totals.images} hasVectors=${hasVectors}`;
  });

  const report = {
    fig: FIG,
    present: true,
    homeNodeId: HOME_ID,
    package: "@echobt/figma-mcp",
    steps,
    allOk: steps.every((s) => s.ok),
    elapsedMs: Date.now() - t0,
  };
  await writeFile(join(OUT, "smoke-report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.allOk ? 0 : 1);
}

main().catch(async (e) => {
  await mkdir(OUT, { recursive: true });
  await writeFile(
    join(OUT, "smoke-report.json"),
    JSON.stringify({ ok: false, error: String(e) }, null, 2),
  );
  console.error(e);
  process.exit(1);
});
