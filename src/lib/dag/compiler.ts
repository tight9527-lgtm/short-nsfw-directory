import type {
  ExecutionScope,
  WorkflowEdge,
  WorkflowNode,
} from "@/types/workflow";
import { sha256Hex, stableStringify } from "./hash";

/**
 * DFS cycle detection for a directed graph.
 */
export function hasCycle(nodes: WorkflowNode[], edges: WorkflowEdge[]): boolean {
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.id, []);
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    adj.get(e.source)!.push(e.target);
  }

  const state = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=visited

  function dfs(u: string): boolean {
    state.set(u, 1);
    for (const v of adj.get(u) ?? []) {
      const s = state.get(v) ?? 0;
      if (s === 1) return true;
      if (s === 0 && dfs(v)) return true;
    }
    state.set(u, 2);
    return false;
  }

  for (const n of nodes) {
    if ((state.get(n.id) ?? 0) === 0) {
      if (dfs(n.id)) return true;
    }
  }
  return false;
}

/**
 * Check if adding a candidate edge would introduce a cycle.
 */
export function wouldCreateCycle(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  candidate: Pick<WorkflowEdge, "source" | "target">
): boolean {
  const nextEdges: WorkflowEdge[] = [
    ...edges,
    { id: "__candidate__", source: candidate.source, target: candidate.target },
  ];
  return hasCycle(nodes, nextEdges);
}

/**
 * Kahn's algorithm producing parallel execution levels (waves).
 * Every node in level[k] depends only on nodes in level[0..k-1].
 */
export function topologicalLevels(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): string[][] {
  const nodeIds = new Set(nodes.map((n) => n.id));
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const id of nodeIds) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }

  for (const e of edges) {
    if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) continue;
    adj.get(e.source)!.push(e.target);
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
  }

  const levels: string[][] = [];
  let currentLevel = Array.from(nodeIds).filter((id) => inDegree.get(id) === 0);
  let visitedCount = 0;

  while (currentLevel.length > 0) {
    currentLevel.sort();
    levels.push(currentLevel);
    visitedCount += currentLevel.length;
    const nextLevel: string[] = [];

    for (const u of currentLevel) {
      for (const v of adj.get(u) ?? []) {
        const nextDeg = (inDegree.get(v) ?? 0) - 1;
        inDegree.set(v, nextDeg);
        if (nextDeg === 0) {
          nextLevel.push(v);
        }
      }
    }
    currentLevel = nextLevel;
  }

  if (visitedCount !== nodeIds.size) {
    throw new Error("检测到工作流存在环路（Cycle），无法完成拓扑排序");
  }

  return levels;
}

/**
 * Slice the subgraph to run given an execution scope:
 * - "all": all nodes
 * - "single": only the targetNodeId
 * - "upTo": targetNodeId plus all its transitive ancestors
 */
export function getExecutionSubgraph(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  scope: ExecutionScope,
  targetNodeId?: string
): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } {
  if (scope === "all" || !targetNodeId) {
    return { nodes, edges };
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  if (!nodeMap.has(targetNodeId)) {
    return { nodes: [], edges: [] };
  }

  if (scope === "single") {
    return {
      nodes: [nodeMap.get(targetNodeId)!],
      edges: [],
    };
  }

  // scope === "upTo": reverse BFS to gather ancestors
  const parents = new Map<string, string[]>();
  for (const e of edges) {
    if (!parents.has(e.target)) parents.set(e.target, []);
    parents.get(e.target)!.push(e.source);
  }

  const selected = new Set<string>([targetNodeId]);
  const queue = [targetNodeId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const p of parents.get(cur) ?? []) {
      if (!selected.has(p) && nodeMap.has(p)) {
        selected.add(p);
        queue.push(p);
      }
    }
  }

  return {
    nodes: nodes.filter((n) => selected.has(n.id)),
    edges: edges.filter((e) => selected.has(e.source) && selected.has(e.target)),
  };
}

/**
 * BFS downstream dirty propagation: returns IDs of changed nodes and all their downstream dependents.
 */
export function collectDownstreamIds(
  edges: WorkflowEdge[],
  seedNodeIds: string[]
): Set<string> {
  const children = new Map<string, string[]>();
  for (const e of edges) {
    if (!children.has(e.source)) children.set(e.source, []);
    children.get(e.source)!.push(e.target);
  }

  const dirty = new Set<string>(seedNodeIds);
  const queue = [...seedNodeIds];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const child of children.get(cur) ?? []) {
      if (!dirty.has(child)) {
        dirty.add(child);
        queue.push(child);
      }
    }
  }
  return dirty;
}

/**
 * Mark changed nodes and their downstream nodes as "dirty" so UI & runner know what needs recomputation.
 */
export function propagateDirty(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  changedNodeIds: string[]
): WorkflowNode[] {
  const dirtyIds = collectDownstreamIds(edges, changedNodeIds);
  return nodes.map((node) => {
    if (!dirtyIds.has(node.id)) return node;
    return {
      ...node,
      data: {
        ...node.data,
        status: "dirty",
        progress: 0,
        error: undefined,
      },
    };
  });
}

/**
 * Extract pure business parameters from node.data (excluding transient UI/runtime fields)
 * for deterministic content-addressable hashing.
 */
export function extractHashableParams(node: WorkflowNode): Record<string, unknown> {
  const clone = { ...node.data } as Record<string, unknown>;
  delete clone.status;
  delete clone.progress;
  delete clone.stepInfo;
  delete clone.output;
  delete clone.error;
  delete clone.logs;
  delete clone.contentHash;
  delete clone.isWinner;
  delete clone.branchLabel;
  delete clone.reviewStatus;
  delete clone.reviewComments;
  return clone;
}

/**
 * Deterministic SHA-256 content-addressable cache key:
 * Hash(nodeType + runtimeMode + sortedParams + sortedUpstreamHashes + referencedAssetHashes)
 */
export function computeContentHash(params: {
  node: WorkflowNode;
  runtimeMode: "sandbox" | "live";
  upstreamHashes: Record<string, string>;
  assetDigest?: string;
}): string {
  const payload = {
    v:
      params.node.type === "t2i" || params.node.type === "i2v"
        ? 8
        : params.node.type === "tts"
          ? 6
          : params.node.type === "character"
            ? 5
            : params.node.type === "lipsync"
              ? 3
              : params.node.type === "upscale"
                ? 2
                : 1,
    nodeType: params.node.type,
    runtimeMode: params.runtimeMode,
    params: extractHashableParams(params.node),
    upstreamHashes: params.upstreamHashes,
    assetDigest: params.assetDigest ?? "",
  };
  return sha256Hex(stableStringify(payload));
}
