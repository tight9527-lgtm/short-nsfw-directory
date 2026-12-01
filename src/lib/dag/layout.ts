import dagre from "@dagrejs/dagre";
import type { NodeType, WorkflowEdge, WorkflowNode } from "@/types/workflow";

const NODE_DIMENSIONS: Record<NodeType, { width: number; height: number }> = {
  script: { width: 320, height: 240 },
  character: { width: 290, height: 270 },
  iterator: { width: 260, height: 165 },
  t2i: { width: 310, height: 320 },
  tts: { width: 290, height: 215 },
  i2v: { width: 330, height: 340 },
  lipsync: { width: 300, height: 270 },
  upscale: { width: 300, height: 260 },
  qc: { width: 280, height: 225 },
  timeline: { width: 360, height: 280 },
};

export function autoLayoutGraph(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): WorkflowNode[] {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: "LR",
    nodesep: 64,
    ranksep: 110,
    marginx: 40,
    marginy: 40,
  });

  for (const node of nodes) {
    const dim = NODE_DIMENSIONS[node.type] ?? { width: 300, height: 240 };
    g.setNode(node.id, { width: dim.width, height: dim.height });
  }

  for (const edge of edges) {
    g.setEdge(edge.source, edge.target);
  }

  dagre.layout(g);

  return nodes.map((node) => {
    const pos = g.node(node.id);
    if (!pos) return node;
    const dim = NODE_DIMENSIONS[node.type] ?? { width: 300, height: 240 };
    return {
      ...node,
      position: {
        x: Math.round(pos.x - dim.width / 2),
        y: Math.round(pos.y - dim.height / 2),
      },
    };
  });
}
