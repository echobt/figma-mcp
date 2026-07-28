/**
 * High-fidelity SVG export from baked Figma geometry (fillGeometry/strokeGeometry).
 * Prefer real path data from .fig blobs — never approximate icon paths.
 */

import type { FigNode, SceneNode, Paint, GUID } from "../parser/types.js";
import type { ImageStore } from "../parser/fig-reader.js";
import { formatGUID } from "../parser/kiwi-parser.js";
import { resolveInstanceChildren } from "../parser/instance-resolver.js";
import { normalizeLetterSpacingPx } from "../parser/letter-spacing.js";
import type {
  BlobEntry,
  PathCommand,
  TransformMatrix,
} from "../renderer/render-types.js";
import { IDENTITY_TRANSFORM } from "../renderer/render-types.js";
import {
  escapeXml,
  multiplyTransforms,
  getLocalTransform,
  transformPoint,
  buildSvgPath,
} from "../renderer/render-utils.js";
import {
  getPaints,
  getVisiblePaint,
  paintToColor,
  paintToImageHash,
  detectImageFormat,
  getMimeType,
} from "../renderer/paint-utils.js";
import {
  decodeCommandsBlob,
  geometryToSvgPathD,
  nodeFillStrokePaths,
  VECTOR_NETWORK_MAX_ELEMENTS,
} from "./geometry.js";

export interface TrueSvgImageResolver {
  /** Prefer relative file refs when packing assets */
  assetBase?: string;
  /** hash → relative path under pack (e.g. images/abc.png) */
  hashToPath?: Map<string, string>;
  /** When true and no file ref, embed base64 (last resort) */
  allowBase64?: boolean;
}

export interface TrueSvgOptions {
  blobs?: BlobEntry[];
  images?: ImageStore | { get(hash: string): Uint8Array | undefined };
  nodeIndex?: Map<string, FigNode>;
  rawNodeIndex?: Map<string, Record<string, unknown>>;
  resolveInstances?: boolean;
  maxDepth?: number;
  imageResolver?: TrueSvgImageResolver;
  background?: string;
}

export interface TrueSvgResult {
  svg: string;
  width: number;
  height: number;
  warnings: string[];
  /** Image hashes referenced during export */
  imageHashes: string[];
  /** Whether any baked geometry paths were emitted */
  usedTrueGeometry: boolean;
}

const VECTOR_TYPES = new Set([
  "VECTOR",
  "BOOLEAN_OPERATION",
  "STAR",
  "LINE",
  "ELLIPSE",
  "REGULAR_POLYGON",
  "POLYGON",
]);

interface WalkCtx {
  blobs: BlobEntry[] | undefined;
  images: { get(hash: string): Uint8Array | undefined } | undefined;
  nodeIndex?: Map<string, FigNode>;
  rawNodeIndex?: Map<string, Record<string, unknown>>;
  resolveInstances: boolean;
  maxDepth: number;
  imageResolver: TrueSvgImageResolver;
  defs: string[];
  warnings: string[];
  imageHashes: Set<string>;
  usedTrueGeometry: boolean;
  defCounter: number;
}

function paintFillAttr(
  paint: Paint | undefined,
  ctx: WalkCtx,
  node: SceneNode,
  transform: TransformMatrix,
): { fill: string; extra?: string } {
  if (!paint || paint.visible === false) return { fill: "none" };

  if (paint.type === "SOLID") {
    const c = paintToColor(paint);
    return { fill: c ?? "none" };
  }

  if (
    paint.type === "GRADIENT_LINEAR" ||
    paint.type === "GRADIENT_RADIAL" ||
    paint.type === "GRADIENT_ANGULAR" ||
    paint.type === "GRADIENT_DIAMOND"
  ) {
    const id = `grad-${ctx.defCounter++}`;
    const stops = (paint.gradientStops ?? [])
      .map((s) => {
        const col = s.color
          ? `rgba(${Math.round(s.color.r * 255)},${Math.round(s.color.g * 255)},${Math.round(s.color.b * 255)},${(s.color.a ?? 1) * (paint.opacity ?? 1)})`
          : "#000";
        return `<stop offset="${(s.position ?? 0) * 100}%" stop-color="${col}" />`;
      })
      .join("");
    if (paint.type === "GRADIENT_LINEAR") {
      ctx.defs.push(
        `<linearGradient id="${id}" x1="0%" y1="0%" x2="100%" y2="0%">${stops}</linearGradient>`,
      );
    } else {
      ctx.defs.push(
        `<radialGradient id="${id}" cx="50%" cy="50%" r="50%">${stops}</radialGradient>`,
      );
    }
    return { fill: `url(#${id})` };
  }

  if (paint.type === "IMAGE") {
    // Image fills handled separately via <image>
    return { fill: "none" };
  }

  return { fill: "none" };
}

function emitGeometryPaths(
  node: SceneNode,
  transform: TransformMatrix,
  ctx: WalkCtx,
  output: string[],
): boolean {
  const entries = nodeFillStrokePaths(node, ctx.blobs, transform);
  if (entries.length === 0) return false;

  ctx.usedTrueGeometry = true;
  const fills = getPaints(node as never, "fills") ?? [];
  const strokes = getPaints(node as never, "strokes") ?? [];

  for (const entry of entries) {
    const attrs: string[] = [`d="${entry.d}"`];
    if (entry.kind === "fill") {
      const paint = entry.paint ?? getVisiblePaint(fills);
      const { fill } = paintFillAttr(paint, ctx, node, transform);
      attrs.push(`fill="${fill}"`);
      const rule =
        entry.windingRule === "EVENODD" || entry.windingRule === "EVEN_ODD"
          ? "evenodd"
          : "nonzero";
      attrs.push(`fill-rule="${rule}"`);
      attrs.push(`stroke="none"`);
    } else {
      // strokeGeometry is pre-outlined → fill with stroke paint color
      const paint = entry.paint ?? getVisiblePaint(strokes);
      const { fill } = paintFillAttr(paint, ctx, node, transform);
      attrs.push(`fill="${fill}"`);
      attrs.push(`stroke="none"`);
    }
    if (node.opacity !== undefined && node.opacity < 1) {
      attrs.push(`opacity="${node.opacity}"`);
    }
    output.push(`<path ${attrs.join(" ")} />`);
  }
  return true;
}

function emitImage(
  node: SceneNode,
  transform: TransformMatrix,
  ctx: WalkCtx,
  output: string[],
): boolean {
  const fills = getPaints(node as never, "fills");
  const paint = getVisiblePaint(fills);
  if (!paint || paint.type !== "IMAGE" || !ctx.images) return false;

  const hash = paintToImageHash(paint);
  if (!hash) return false;
  ctx.imageHashes.add(hash);

  const width = node.width ?? 0;
  const height = node.height ?? 0;
  const pos = transformPoint(0, 0, transform);

  const scaleMode =
    (paint as unknown as { imageScaleMode?: string }).imageScaleMode ??
    paint.scaleMode;
  const preserve =
    scaleMode === "FIT"
      ? "xMidYMid meet"
      : scaleMode === "STRETCH"
        ? "none"
        : "xMidYMid slice";

  let href: string | undefined;
  const mapped = ctx.imageResolver.hashToPath?.get(hash) ??
    ctx.imageResolver.hashToPath?.get(hash.toLowerCase());
  if (mapped) {
    const base = ctx.imageResolver.assetBase;
    href = base ? `${base.replace(/\/$/, "")}/${mapped}` : mapped;
  } else if (ctx.imageResolver.allowBase64 !== false) {
    const data = ctx.images.get(hash) ?? ctx.images.get(hash.toLowerCase());
    if (data) {
      const format = detectImageFormat(data);
      const mime = getMimeType(format);
      href = `data:${mime};base64,${Buffer.from(data).toString("base64")}`;
    }
  }

  if (!href) {
    ctx.warnings.push(`Missing image data for hash ${hash.slice(0, 12)}…`);
    return false;
  }

  const attrs = [
    `x="${pos.x}"`,
    `y="${pos.y}"`,
    `width="${width}"`,
    `height="${height}"`,
    `preserveAspectRatio="${preserve}"`,
    `href="${href}"`,
  ];
  if (node.opacity !== undefined && node.opacity < 1) {
    attrs.push(`opacity="${node.opacity}"`);
  }
  output.push(`<image ${attrs.join(" ")} />`);
  return true;
}

function emitText(
  node: SceneNode,
  transform: TransformMatrix,
  output: string[],
): boolean {
  const text = node.characters;
  if (text === undefined || text === null) return false;

  const style = node.style;
  const fontSize = style?.fontSize ?? 14;
  const fontFamily = style?.fontFamily ?? "Inter, sans-serif";
  const fontWeight = style?.fontWeight ?? 400;
  const fill = paintToColor(getVisiblePaint(getPaints(node as never, "fills"))) ?? "#000";
  const letterSpacing = normalizeLetterSpacingPx(style?.letterSpacing, fontSize);

  // Baseline approx at fontSize from top-left of text box
  const pos = transformPoint(0, fontSize, transform);
  const attrs = [
    `x="${pos.x}"`,
    `y="${pos.y}"`,
    `font-family="${escapeXml(fontFamily)}"`,
    `font-size="${fontSize}"`,
    `font-weight="${fontWeight}"`,
    `fill="${fill}"`,
  ];
  if (letterSpacing !== 0) {
    attrs.push(`letter-spacing="${letterSpacing}"`);
  }
  if (node.opacity !== undefined && node.opacity < 1) {
    attrs.push(`opacity="${node.opacity}"`);
  }

  const safe = escapeXml(String(text));
  const lines = safe.split(/\r?\n/);
  if (lines.length === 1) {
    output.push(`<text ${attrs.join(" ")}>${safe}</text>`);
  } else {
    const lh = style?.lineHeightPx ?? fontSize * 1.2;
    const spans = lines
      .map((line, i) => {
        const dy = i === 0 ? 0 : lh;
        return `<tspan x="${pos.x}" dy="${dy}">${line}</tspan>`;
      })
      .join("");
    output.push(`<text ${attrs.join(" ")}>${spans}</text>`);
  }
  return true;
}

function emitRectFallback(
  node: SceneNode,
  transform: TransformMatrix,
  ctx: WalkCtx,
  output: string[],
): boolean {
  // Prefer image fill
  if (emitImage(node, transform, ctx, output)) return true;

  const fillPaint = getVisiblePaint(getPaints(node as never, "fills"));
  const strokePaint = getVisiblePaint(getPaints(node as never, "strokes"));
  const fillColor = paintToColor(fillPaint);
  const strokeColor = paintToColor(strokePaint);
  if (!fillColor && !strokeColor) {
    // gradient fill without geometry
    if (
      fillPaint &&
      (fillPaint.type === "GRADIENT_LINEAR" ||
        fillPaint.type === "GRADIENT_RADIAL" ||
        fillPaint.type === "GRADIENT_ANGULAR" ||
        fillPaint.type === "GRADIENT_DIAMOND")
    ) {
      const { fill } = paintFillAttr(fillPaint, ctx, node, transform);
      const width = node.width ?? 0;
      const height = node.height ?? 0;
      const p0 = transformPoint(0, 0, transform);
      const attrs = [
        `x="${p0.x}"`,
        `y="${p0.y}"`,
        `width="${width}"`,
        `height="${height}"`,
        `fill="${fill}"`,
      ];
      output.push(`<rect ${attrs.join(" ")} />`);
      return true;
    }
    return false;
  }

  const width = node.width ?? 0;
  const height = node.height ?? 0;
  const p0 = transformPoint(0, 0, transform);
  const p1 = transformPoint(width, 0, transform);
  const isAxisAligned = Math.abs(p0.y - p1.y) < 0.01;

  if (isAxisAligned) {
    const attrs = [
      `x="${p0.x}"`,
      `y="${p0.y}"`,
      `width="${width}"`,
      `height="${height}"`,
      `fill="${fillColor ?? "none"}"`,
    ];
    if (strokeColor) {
      attrs.push(`stroke="${strokeColor}"`);
      attrs.push(`stroke-width="${node.strokeWeight ?? 1}"`);
    }
    if (typeof node.cornerRadius === "number" && node.cornerRadius > 0) {
      const r = Math.min(node.cornerRadius, Math.min(width, height) / 2);
      attrs.push(`rx="${r}"`, `ry="${r}"`);
    }
    if (node.opacity !== undefined && node.opacity < 1) {
      attrs.push(`opacity="${node.opacity}"`);
    }
    output.push(`<rect ${attrs.join(" ")} />`);
  } else {
    const p2 = transformPoint(width, height, transform);
    const p3 = transformPoint(0, height, transform);
    const d = `M ${p0.x} ${p0.y} L ${p1.x} ${p1.y} L ${p2.x} ${p2.y} L ${p3.x} ${p3.y} Z`;
    const attrs = [`d="${d}"`, `fill="${fillColor ?? "none"}"`];
    if (strokeColor) {
      attrs.push(`stroke="${strokeColor}"`);
      attrs.push(`stroke-width="${node.strokeWeight ?? 1}"`);
    }
    output.push(`<path ${attrs.join(" ")} />`);
  }
  return true;
}

/**
 * Vector-network centerline fallback when fillGeometry is absent.
 * Limit raised to VECTOR_NETWORK_MAX_ELEMENTS (no hard 1000 drop).
 */
function decodeVectorNetworkFallback(
  node: SceneNode,
  blobs: BlobEntry[] | undefined,
  transform: TransformMatrix,
): string | null {
  const vd = node.vectorData;
  if (!vd) return null;

  // Structured network preferred
  const vn = vd.vectorNetwork as
    | {
        vertices?: Array<{ x: number; y: number }>;
        segments?: Array<{
          start: { vertex: number; dx?: number; dy?: number };
          end: { vertex: number; dx?: number; dy?: number };
        }>;
      }
    | undefined;

  let vertices: Array<{ x: number; y: number }> = [];
  let segments: Array<{
    start: { vertex: number; dx: number; dy: number };
    end: { vertex: number; dx: number; dy: number };
  }> = [];

  if (vn?.vertices?.length && vn.segments?.length) {
    if (
      vn.vertices.length > VECTOR_NETWORK_MAX_ELEMENTS ||
      vn.segments.length > VECTOR_NETWORK_MAX_ELEMENTS
    ) {
      return null;
    }
    vertices = vn.vertices.map((v) => ({ x: v.x, y: v.y }));
    segments = vn.segments.map((s) => ({
      start: { vertex: s.start.vertex, dx: s.start.dx ?? 0, dy: s.start.dy ?? 0 },
      end: { vertex: s.end.vertex, dx: s.end.dx ?? 0, dy: s.end.dy ?? 0 },
    }));
  } else if (typeof vd.vectorNetworkBlob === "number" && blobs?.[vd.vectorNetworkBlob]?.bytes) {
    const bytes = blobs[vd.vectorNetworkBlob].bytes;
    if (bytes.length < 12) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const vertexCount = view.getUint32(0, true);
    const segmentCount = view.getUint32(4, true);
    if (
      vertexCount > VECTOR_NETWORK_MAX_ELEMENTS ||
      segmentCount > VECTOR_NETWORK_MAX_ELEMENTS
    ) {
      return null;
    }
    let offset = 12;
    for (let i = 0; i < vertexCount && offset + 12 <= bytes.length; i++) {
      vertices.push({
        x: view.getFloat32(offset + 4, true),
        y: view.getFloat32(offset + 8, true),
      });
      offset += 12;
    }
    for (let i = 0; i < segmentCount && offset + 28 <= bytes.length; i++) {
      const startVertex = view.getUint32(offset + 4, true);
      const startDx = view.getFloat32(offset + 8, true);
      const startDy = view.getFloat32(offset + 12, true);
      const endVertex = view.getUint32(offset + 16, true);
      const endDx = view.getFloat32(offset + 20, true);
      const endDy = view.getFloat32(offset + 24, true);
      if (startVertex < vertices.length && endVertex < vertices.length) {
        segments.push({
          start: {
            vertex: startVertex,
            dx: Number.isFinite(startDx) ? startDx : 0,
            dy: Number.isFinite(startDy) ? startDy : 0,
          },
          end: {
            vertex: endVertex,
            dx: Number.isFinite(endDx) ? endDx : 0,
            dy: Number.isFinite(endDy) ? endDy : 0,
          },
        });
      }
      offset += 28;
    }
  } else {
    return null;
  }

  if (vertices.length === 0 || segments.length === 0) return null;

  const valid = segments.filter((s) => s.start.vertex !== s.end.vertex);
  if (valid.length === 0) return null;

  const commands: PathCommand[] = [];
  const used = new Set<number>();
  let current = valid[0].start.vertex;
  const startV = vertices[current];
  if (!startV) return null;
  commands.push({ cmd: 1, values: [startV.x, startV.y] });

  while (used.size < valid.length) {
    let found = -1;
    for (let i = 0; i < valid.length; i++) {
      if (used.has(i)) continue;
      if (valid[i].start.vertex === current) {
        found = i;
        break;
      }
    }
    if (found < 0) break;
    used.add(found);
    const seg = valid[found];
    const endV = vertices[seg.end.vertex];
    if (!endV) break;
    const hasCurve =
      Math.abs(seg.start.dx) > 1e-6 ||
      Math.abs(seg.start.dy) > 1e-6 ||
      Math.abs(seg.end.dx) > 1e-6 ||
      Math.abs(seg.end.dy) > 1e-6;
    if (hasCurve) {
      const c1x = startV.x + seg.start.dx;
      const c1y = startV.y + seg.start.dy;
      // Use cubic with end tangent inverted
      const c2x = endV.x - seg.end.dx;
      const c2y = endV.y - seg.end.dy;
      commands.push({ cmd: 4, values: [c1x, c1y, c2x, c2y, endV.x, endV.y] });
    } else {
      commands.push({ cmd: 2, values: [endV.x, endV.y] });
    }
    current = seg.end.vertex;
  }

  return geometryToSvgPathD(commands, transform) || buildSvgPath(commands, transform);
}

function emitVectorFallback(
  node: SceneNode,
  transform: TransformMatrix,
  ctx: WalkCtx,
  output: string[],
): boolean {
  const d = decodeVectorNetworkFallback(node, ctx.blobs, transform);
  if (!d) return false;

  const fillPaint = getVisiblePaint(getPaints(node as never, "fills"));
  const strokePaint = getVisiblePaint(getPaints(node as never, "strokes"));
  const fillColor = paintToColor(fillPaint);
  const strokeColor = paintToColor(strokePaint);

  const attrs = [`d="${d}"`];
  if (fillColor) {
    attrs.push(`fill="${fillColor}"`);
  } else {
    attrs.push(`fill="none"`);
  }
  if (strokeColor) {
    attrs.push(`stroke="${strokeColor}"`);
    attrs.push(`stroke-width="${node.strokeWeight ?? 1}"`);
    attrs.push(`stroke-linecap="round"`);
    attrs.push(`stroke-linejoin="round"`);
  }
  if (node.opacity !== undefined && node.opacity < 1) {
    attrs.push(`opacity="${node.opacity}"`);
  }
  output.push(`<path ${attrs.join(" ")} />`);
  return true;
}

function resolveChildren(node: FigNode, ctx: WalkCtx): FigNode[] | undefined {
  if (node.children && node.children.length > 0) {
    return node.children as FigNode[];
  }
  if (
    !ctx.resolveInstances ||
    node.type !== "INSTANCE" ||
    !ctx.nodeIndex
  ) {
    return undefined;
  }
  const scene = node as SceneNode;
  const sid = scene.symbolData?.symbolID;
  if (!sid) return undefined;
  const symbol = ctx.nodeIndex.get(formatGUID(sid as GUID));
  if (!symbol) return undefined;
  if (ctx.rawNodeIndex) {
    const resolved = resolveInstanceChildren(
      node,
      symbol,
      ctx.rawNodeIndex,
      ctx.nodeIndex,
    );
    if (resolved && resolved.length > 0) return resolved;
  }
  return (symbol.children as FigNode[] | undefined) ?? undefined;
}

function walkNode(
  node: FigNode,
  parentTransform: TransformMatrix,
  depth: number,
  ctx: WalkCtx,
  output: string[],
): void {
  if (depth > ctx.maxDepth) return;
  if (node.visible === false) return;

  const scene = node as SceneNode;
  const local = getLocalTransform(scene);
  const world = multiplyTransforms(parentTransform, local);

  let rendered = false;

  if (node.type === "TEXT") {
    rendered = emitText(scene, world, output);
  } else {
    // Prefer baked geometry for any node that has it
    if (scene.fillGeometry?.length || scene.strokeGeometry?.length) {
      rendered = emitGeometryPaths(scene, world, ctx, output);
    }

    // Image fills (even with geometry, image may be separate)
    if (!rendered) {
      const fills = getPaints(node, "fills");
      const fp = getVisiblePaint(fills);
      if (fp?.type === "IMAGE") {
        rendered = emitImage(scene, world, ctx, output);
      }
    }

    // Vector without geometry → network fallback
    if (!rendered && VECTOR_TYPES.has(node.type ?? "")) {
      rendered = emitVectorFallback(scene, world, ctx, output);
    }

    // Frame/rect solid/gradient background
    if (
      !rendered &&
      (node.type === "RECTANGLE" ||
        node.type === "FRAME" ||
        node.type === "COMPONENT" ||
        node.type === "INSTANCE" ||
        node.type === "GROUP" ||
        node.type === "SECTION" ||
        node.type === "COMPONENT_SET")
    ) {
      rendered = emitRectFallback(scene, world, ctx, output);
    }
  }

  const children = resolveChildren(node, ctx);
  if (children?.length) {
    for (const child of children) {
      walkNode(child, world, depth + 1, ctx, output);
    }
  }

  void rendered;
}

/**
 * Export a node subtree as high-fidelity SVG using baked Figma geometry.
 */
export function exportNodeTrueSvg(
  node: FigNode,
  options: TrueSvgOptions = {},
): TrueSvgResult {
  const scene = node as SceneNode;
  const width = Math.max(1, scene.width ?? 1);
  const height = Math.max(1, scene.height ?? 1);

  const ctx: WalkCtx = {
    blobs: options.blobs,
    images: options.images,
    nodeIndex: options.nodeIndex,
    rawNodeIndex: options.rawNodeIndex,
    resolveInstances: options.resolveInstances !== false,
    maxDepth: options.maxDepth ?? 200,
    imageResolver: options.imageResolver ?? { allowBase64: true },
    defs: [],
    warnings: [],
    imageHashes: new Set(),
    usedTrueGeometry: false,
    defCounter: 0,
  };

  const body: string[] = [];
  // Root: cancel local transform so children are in node-local space starting at 0,0
  // Use inverse of local so world of root content is identity relative to viewBox
  const rootLocal = getLocalTransform(scene);
  // Parent that undoes root local: we want root content at identity.
  // walkNode multiplies parent * local, so parent = inverse(local) → identity world for root.
  const inv: TransformMatrix = invertAffine(rootLocal) ?? IDENTITY_TRANSFORM;

  walkNode(node, inv, 0, ctx, body);

  const bg =
    options.background && options.background.length > 0
      ? `<rect width="100%" height="100%" fill="${escapeXml(options.background)}" />`
      : "";

  const defsBlock =
    ctx.defs.length > 0 ? `<defs>${ctx.defs.join("")}</defs>` : "";

  const svg = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    defsBlock,
    bg,
    body.join("\n"),
    `</svg>`,
  ].join("\n");

  return {
    svg,
    width,
    height,
    warnings: ctx.warnings,
    imageHashes: [...ctx.imageHashes],
    usedTrueGeometry: ctx.usedTrueGeometry,
  };
}

function invertAffine(t: TransformMatrix): TransformMatrix | null {
  const det = t.a * t.d - t.b * t.c;
  if (Math.abs(det) < 1e-12) return null;
  const invDet = 1 / det;
  return {
    a: t.d * invDet,
    b: -t.b * invDet,
    c: -t.c * invDet,
    d: t.a * invDet,
    e: (t.c * t.f - t.d * t.e) * invDet,
    f: (t.b * t.e - t.a * t.f) * invDet,
  };
}

// Re-export for convenience
export { decodeCommandsBlob, geometryToSvgPathD, nodeFillStrokePaths };
