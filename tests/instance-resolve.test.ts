import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveInstanceChildren } from "../src/parser/instance-resolver.js";
import type { FigNode, SceneNode } from "../src/parser/types.js";

function guid(sessionID: number, localID: number) {
  return { sessionID, localID };
}

function makeText(id: number, name: string, characters: string): SceneNode {
  return {
    guid: guid(1, id),
    type: "TEXT",
    name,
    characters,
    x: 0,
    y: 0,
    width: 100,
    height: 20,
  };
}

function makeFrame(id: number, name: string, children: FigNode[]): SceneNode {
  return {
    guid: guid(1, id),
    type: "FRAME",
    name,
    children,
    x: 0,
    y: 0,
    width: 200,
    height: 100,
  };
}

describe("resolveInstanceChildren", () => {
  it("expands symbol children when overrideData is empty", () => {
    const symbolChild = makeText(10, "Label", "Hello");
    const symbolNode = makeFrame(100, "Button", [symbolChild]);
    const instance: SceneNode = {
      guid: guid(2, 1),
      type: "INSTANCE",
      name: "Button Instance",
      symbolData: { symbolID: symbolNode.guid },
      x: 0,
      y: 0,
      width: 200,
      height: 100,
    };

    const nodeIndex = new Map<string, FigNode>([
      ["1:100", symbolNode],
      ["1:10", symbolChild],
      ["2:1", instance],
    ]);

    // Raw index has instance but no symbolOverrides → empty override map
    const rawNodeIndex = new Map<string, Record<string, unknown>>([
      [
        "2:1",
        {
          guid: { sessionID: 2, localID: 1 },
          type: "INSTANCE",
        },
      ],
      [
        "1:100",
        {
          guid: { sessionID: 1, localID: 100 },
          type: "FRAME",
        },
      ],
      [
        "1:10",
        {
          guid: { sessionID: 1, localID: 10 },
          type: "TEXT",
        },
      ],
    ]);

    const children = resolveInstanceChildren(instance, symbolNode, rawNodeIndex, nodeIndex);
    assert.ok(children, "expected non-null children");
    assert.equal(children!.length, 1);
    assert.equal(children![0]!.type, "TEXT");
    assert.equal((children![0] as SceneNode).characters, "Hello");
  });

  it("still expands when instanceRaw is missing", () => {
    const symbolChild = makeText(11, "Label", "World");
    const symbolNode = makeFrame(101, "Card", [symbolChild]);
    const instance: SceneNode = {
      guid: guid(3, 1),
      type: "INSTANCE",
      name: "Card Instance",
      symbolData: { symbolID: symbolNode.guid },
    };

    const nodeIndex = new Map<string, FigNode>([
      ["1:101", symbolNode],
      ["1:11", symbolChild],
      ["3:1", instance],
    ]);
    const rawNodeIndex = new Map<string, Record<string, unknown>>();

    const children = resolveInstanceChildren(instance, symbolNode, rawNodeIndex, nodeIndex);
    assert.ok(children);
    assert.equal(children!.length, 1);
    assert.equal((children![0] as SceneNode).characters, "World");
  });

  it("returns null when symbol has no children", () => {
    const symbolNode = makeFrame(102, "Empty", []);
    const instance: SceneNode = {
      guid: guid(4, 1),
      type: "INSTANCE",
      name: "Empty Inst",
      symbolData: { symbolID: symbolNode.guid },
    };
    const nodeIndex = new Map<string, FigNode>([
      ["1:102", symbolNode],
      ["4:1", instance],
    ]);
    const children = resolveInstanceChildren(
      instance,
      symbolNode,
      new Map(),
      nodeIndex,
    );
    assert.equal(children, null);
  });
});
