import type { I2VNodeData, WorkflowNode } from "@/types/workflow";

export interface CostEstimateReport {
  totalNodes: number;
  dirtyNodes: number;
  cachedNodes: number;
  videoShotsTotal: number;
  videoShotsDirty: number;
  lightningCount: number;
  standardCount: number;
  /** Estimated USD cost on self-hosted RunPod RTX 4090 ($0.44/hr) */
  runpodDirtyUsd: number;
  runpodCachedSavedUsd: number;
  runpodIfAll20StepUsd: number;
  /** Estimated CNY cost on LightCC 光算云 RTX 4090 (¥2.2/hr billed per second) */
  lightccDirtyCny: number;
  lightccCachedSavedCny: number;
  lightccIfAll20StepCny: number;
  /** Benchmark USD cost on commercial video APIs (~$0.28/shot) */
  commercialApiDirtyUsd: number;
  /** Estimated GPU seconds on RTX 4090 for dirty nodes */
  estimatedGpuSeconds: number;
  /** Actual measured execution timings from last run */
  nodeTimings: Array<{
    nodeId: string;
    label: string;
    type: string;
    status: string;
    executionMs: number;
  }>;
}

const RUNPOD_4090_PER_SEC = 0.44 / 3600; // $0.44/hr
const LIGHTCC_4090_CNY_PER_SEC = 2.2 / 3600; // ¥2.20/hr billed per second on LightCC 光算云

function estimateNodeGpuSec(node: WorkflowNode, forceStandard = false): number {
  switch (node.type) {
    case "script":
    case "qc":
      return 3;
    case "character":
    case "t2i":
      return 8;
    case "tts":
      return 2;
    case "i2v": {
      const d = node.data as I2VNodeData;
      const useLightning = !forceStandard && d.useLightningLora;
      return useLightning ? 55 : 320;
    }
    default:
      return 0;
  }
}

function estimateCommercialUsd(node: WorkflowNode): number {
  switch (node.type) {
    case "script":
    case "qc":
      return 0.008;
    case "character":
    case "t2i":
      return 0.035;
    case "tts":
      return 0.015;
    case "i2v":
      return 0.28;
    default:
      return 0;
  }
}

export function computeWorkflowCostReport(
  nodes: WorkflowNode[]
): CostEstimateReport {
  let dirtyNodes = 0;
  let cachedNodes = 0;
  let videoShotsTotal = 0;
  let videoShotsDirty = 0;
  let lightningCount = 0;
  let standardCount = 0;

  let dirtyGpuSec = 0;
  let cachedGpuSec = 0;
  let all20StepGpuSec = 0;
  let commercialDirtyUsd = 0;

  const nodeTimings: CostEstimateReport["nodeTimings"] = [];

  for (const n of nodes) {
    const isCached = n.data.status === "cached" || n.data.status === "succeeded";
    if (isCached) cachedNodes++;
    else dirtyNodes++;

    if (n.type === "i2v") {
      videoShotsTotal++;
      if (!isCached) videoShotsDirty++;
      if ((n.data as I2VNodeData).useLightningLora) lightningCount++;
      else standardCount++;
    }

    const gpuSec = estimateNodeGpuSec(n, false);
    all20StepGpuSec += estimateNodeGpuSec(n, true);

    if (isCached) {
      cachedGpuSec += gpuSec;
    } else {
      dirtyGpuSec += gpuSec;
      commercialDirtyUsd += estimateCommercialUsd(n);
    }

    if (n.data.output?.executionMs !== undefined) {
      nodeTimings.push({
        nodeId: n.id,
        label: n.data.label,
        type: n.type,
        status: n.data.status,
        executionMs: n.data.output.executionMs,
      });
    }
  }

  nodeTimings.sort((a, b) => b.executionMs - a.executionMs);

  return {
    totalNodes: nodes.length,
    dirtyNodes,
    cachedNodes,
    videoShotsTotal,
    videoShotsDirty,
    lightningCount,
    standardCount,
    runpodDirtyUsd: Number((dirtyGpuSec * RUNPOD_4090_PER_SEC).toFixed(4)),
    runpodCachedSavedUsd: Number((cachedGpuSec * RUNPOD_4090_PER_SEC).toFixed(4)),
    runpodIfAll20StepUsd: Number((all20StepGpuSec * RUNPOD_4090_PER_SEC).toFixed(4)),
    lightccDirtyCny: Number((dirtyGpuSec * LIGHTCC_4090_CNY_PER_SEC).toFixed(3)),
    lightccCachedSavedCny: Number((cachedGpuSec * LIGHTCC_4090_CNY_PER_SEC).toFixed(3)),
    lightccIfAll20StepCny: Number((all20StepGpuSec * LIGHTCC_4090_CNY_PER_SEC).toFixed(3)),
    commercialApiDirtyUsd: Number(commercialDirtyUsd.toFixed(3)),
    estimatedGpuSeconds: Math.round(dirtyGpuSec),
    nodeTimings,
  };
}
