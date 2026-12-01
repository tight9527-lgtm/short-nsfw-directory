import { describe, expect, it } from "vitest";
import {
  computeContentHash,
  getExecutionSubgraph,
  hasCycle,
  propagateDirty,
  topologicalLevels,
  wouldCreateCycle,
} from "../compiler";
import { canConnectPorts } from "../ports";
import type { WorkflowEdge, WorkflowNode } from "@/types/workflow";

function makeNode(id: string, type: WorkflowNode["type"], extra: Record<string, unknown> = {}): WorkflowNode {
  return {
    id,
    type,
    position: { x: 0, y: 0 },
    data: {
      label: id,
      nodeType: type,
      status: "succeeded",
      progress: 100,
      ...extra,
    } as WorkflowNode["data"],
  };
}

describe("DAG ports & compiler", () => {
  it("validates typed port compatibility strictly", () => {
    const t2i = makeNode("t2i_1", "t2i");
    const i2v = makeNode("i2v_1", "i2v");
    const tts = makeNode("tts_1", "tts");

    expect(canConnectPorts(t2i, "out_image", i2v, "in_image").valid).toBe(true);
    expect(canConnectPorts(tts, "out_audio", i2v, "in_audio").valid).toBe(true);
    expect(canConnectPorts(tts, "out_audio", i2v, "in_image").valid).toBe(false);
    expect(canConnectPorts(t2i, "out_image", t2i, "in_image").valid).toBe(false);
  });

  it("detects cycles and prevents cyclic edges", () => {
    const nodes = [makeNode("a", "t2i"), makeNode("b", "i2v"), makeNode("c", "qc")];
    const edges: WorkflowEdge[] = [
      { id: "e1", source: "a", target: "b" },
      { id: "e2", source: "b", target: "c" },
    ];

    expect(hasCycle(nodes, edges)).toBe(false);
    expect(wouldCreateCycle(nodes, edges, { source: "c", target: "a" })).toBe(true);
    expect(wouldCreateCycle(nodes, edges, { source: "a", target: "c" })).toBe(false);
  });

  it("computes Kahn topological parallel waves", () => {
    const nodes = [
      makeNode("char", "character"),
      makeNode("t2i", "t2i"),
      makeNode("tts", "tts"),
      makeNode("i2v", "i2v"),
      makeNode("tl", "timeline"),
    ];
    const edges: WorkflowEdge[] = [
      { id: "e1", source: "char", target: "t2i" },
      { id: "e2", source: "t2i", target: "i2v" },
      { id: "e3", source: "tts", target: "i2v" },
      { id: "e4", source: "i2v", target: "tl" },
    ];

    const levels = topologicalLevels(nodes, edges);
    expect(levels).toEqual([["char", "tts"], ["t2i"], ["i2v"], ["tl"]]);
  });

  it("slices execution subgraph accurately for single and upTo scopes", () => {
    const nodes = [
      makeNode("c", "character"),
      makeNode("t", "t2i"),
      makeNode("v", "i2v"),
      makeNode("other", "tts"),
    ];
    const edges: WorkflowEdge[] = [
      { id: "e1", source: "c", target: "t" },
      { id: "e2", source: "t", target: "v" },
    ];

    const single = getExecutionSubgraph(nodes, edges, "single", "t");
    expect(single.nodes.map((n) => n.id)).toEqual(["t"]);

    const upTo = getExecutionSubgraph(nodes, edges, "upTo", "v");
    expect(upTo.nodes.map((n) => n.id).sort()).toEqual(["c", "t", "v"]);
  });

  it("propagates dirty flags downstream without touching unrelated branches", () => {
    const nodes = [
      makeNode("c", "character"),
      makeNode("t", "t2i"),
      makeNode("v", "i2v"),
      makeNode("unrelated", "tts"),
    ];
    const edges: WorkflowEdge[] = [
      { id: "e1", source: "c", target: "t" },
      { id: "e2", source: "t", target: "v" },
    ];

    const updated = propagateDirty(nodes, edges, ["t"]);
    expect(updated.find((n) => n.id === "c")?.data.status).toBe("succeeded");
    expect(updated.find((n) => n.id === "t")?.data.status).toBe("dirty");
    expect(updated.find((n) => n.id === "v")?.data.status).toBe("dirty");
    expect(updated.find((n) => n.id === "unrelated")?.data.status).toBe("succeeded");
  });

  it("produces stable SHA-256 content hashes independent of transient UI fields", () => {
    const n1 = makeNode("t1", "t2i", { prompt: "@林风 雨夜", seed: 42, progress: 0 });
    const n2 = makeNode("t1", "t2i", { prompt: "@林风 雨夜", seed: 42, progress: 100, status: "cached" });
    const n3 = makeNode("t1", "t2i", { prompt: "@林风 雨夜", seed: 99 });

    const h1 = computeContentHash({ node: n1, runtimeMode: "sandbox", upstreamHashes: { c: "abc" } });
    const h2 = computeContentHash({ node: n2, runtimeMode: "sandbox", upstreamHashes: { c: "abc" } });
    const h3 = computeContentHash({ node: n3, runtimeMode: "sandbox", upstreamHashes: { c: "abc" } });

    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toHaveLength(64);
  });
});
