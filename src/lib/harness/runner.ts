import fs from "fs/promises";
import path from "path";
import type {
  DramaProject,
  EpisodeData,
  I2VNodeData,
  RuntimeSettings,
  ScriptNodeData,
  T2INodeData,
  TimelineClip,
  TimelineNodeData,
  TTSNodeData,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeData,
} from "@/types/workflow";
import {
  DEFAULT_HARNESS_RECIPE,
  type EpisodeMemoryState,
  type EvalActionablePatch,
  type HarnessDryRunEpisodePlan,
  type HarnessDryRunReport,
  type HarnessGateType,
  type HarnessRecipe,
  type HarnessRunComparison,
  type HarnessRunRecord,
  type HarnessRunTelemetry,
  type HarnessTraceEvent,
  type ModelTier,
  type StartHarnessRunRequest,
} from "@/types/harness";
import { loadProject, saveProject } from "@/lib/storage/projects";
import { executeWorkflowDAG } from "@/lib/engine/executor";
import { computeWorkflowCostReport } from "@/lib/engine/cost";
import { propagateDirty } from "@/lib/dag/compiler";
import { renderTimelineToMp4 } from "@/lib/export/ffmpeg";
import { resolveColorGradePreset } from "@/lib/export/colorGrading";
import {
  getDirectorPreset,
  mergeWorldContextWithDirector,
} from "@/lib/directors/presets";
import { resolveAssetContext } from "@/lib/assets/resolver";
import { createCheckpoint, loadCheckpoint } from "./checkpoints";
import { evaluateEpisode } from "./evaluator";
import { appendTraceEvent } from "./trace";
import { sendHarnessWebhook } from "./webhook";
import { materializeEpisodeWithBookContext } from "@/lib/agent/novelAdapter";

const HARNESS_DIR = path.join(process.cwd(), "data", "harness");

const DEFAULT_SETTINGS: RuntimeSettings = {
  mode: "sandbox",
  llm: { baseUrl: "", apiKey: "", model: "gpt-4o-mini" },
  comfyui: { serverUrl: "http://127.0.0.1:8188", enabled: false },
  tts: {
    provider: "openai-tts",
    baseUrl: "",
    apiKey: "",
    voice: "alloy",
    enabled: false,
  },
  cloudVideo: {
    provider: "ark-seedance",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    apiKey: "",
    model: "doubao-seedance-1-0-pro-250528",
    enabled: false,
  },
};

type HarnessListener = (payload: {
  type: "state" | "trace";
  record: HarnessRunRecord;
  trace?: HarnessTraceEvent;
}) => void;

export interface GateResolution {
  decision: "approve" | "reject" | "cancel" | "increase_budget";
  note?: string;
  extraBudgetCny?: number;
}

interface ActiveHarnessRuntime {
  record: HarnessRunRecord;
  listeners: Set<HarnessListener>;
  cancelled: boolean;
  abortController: AbortController;
  comfyServerUrl?: string;
  waiter: ((res: GateResolution) => void) | null;
}

const globalForHarness = globalThis as unknown as {
  __dramaflowHarnessRuns?: Map<string, ActiveHarnessRuntime>;
  __dramaflowHarnessProjectLocks?: Map<string, string>;
};

const activeRuns: Map<string, ActiveHarnessRuntime> =
  globalForHarness.__dramaflowHarnessRuns ?? new Map<string, ActiveHarnessRuntime>();
globalForHarness.__dramaflowHarnessRuns = activeRuns;

const activeProjectLocks: Map<string, string> =
  globalForHarness.__dramaflowHarnessProjectLocks ?? new Map<string, string>();
globalForHarness.__dramaflowHarnessProjectLocks = activeProjectLocks;

function createEmptyTelemetry(): HarnessRunTelemetry {
  return {
    totalExecutionMs: 0,
    stageTimingsMs: {},
    nodesExecuted: 0,
    nodesCached: 0,
    nodesFailed: 0,
    cacheHitRatePct: 0,
    estimatedSavedCny: 0,
    rollbacksTriggered: 0,
    heroEscalationsTriggered: 0,
  };
}

function addStageTiming(
  telemetry: HarnessRunTelemetry,
  stage: string,
  elapsedMs: number
) {
  telemetry.stageTimingsMs[stage] =
    (telemetry.stageTimingsMs[stage] ?? 0) + Math.max(0, Math.round(elapsedMs));
}

function recomputeCacheHitRate(telemetry: HarnessRunTelemetry) {
  const total = telemetry.nodesExecuted + telemetry.nodesCached;
  telemetry.cacheHitRatePct =
    total > 0 ? Math.round((telemetry.nodesCached / total) * 100) : 0;
}

async function persistRunRecord(record: HarnessRunRecord): Promise<void> {
  await fs.mkdir(HARNESS_DIR, { recursive: true });
  const safeId = record.runId.replace(/[^a-zA-Z0-9_-]/g, "");
  const filePath = path.join(HARNESS_DIR, `${safeId}.json`);
  const tmpPath = `${filePath}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(record, null, 2), "utf-8");
  await fs.rename(tmpPath, filePath);
}

export async function getHarnessRunRecord(
  runId: string
): Promise<HarnessRunRecord | null> {
  const active = activeRuns.get(runId);
  if (active) return active.record;
  const safeId = runId.replace(/[^a-zA-Z0-9_-]/g, "");
  try {
    const raw = await fs.readFile(path.join(HARNESS_DIR, `${safeId}.json`), "utf-8");
    return JSON.parse(raw) as HarnessRunRecord;
  } catch {
    return null;
  }
}

export async function listHarnessRuns(
  projectId?: string
): Promise<HarnessRunRecord[]> {
  await fs.mkdir(HARNESS_DIR, { recursive: true });
  const files = (await fs.readdir(HARNESS_DIR)).filter((f) => f.endsWith(".json"));
  const items: HarnessRunRecord[] = [];
  for (const file of files) {
    try {
      const raw = await fs.readFile(path.join(HARNESS_DIR, file), "utf-8");
      const rec = JSON.parse(raw) as HarnessRunRecord;
      if (!projectId || rec.projectId === projectId) {
        items.push(rec);
      }
    } catch {
      // ignore corrupt
    }
  }
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 30);
}

function mergeRecipe(partial?: Partial<HarnessRecipe>): HarnessRecipe {
  return {
    ...DEFAULT_HARNESS_RECIPE,
    ...partial,
    budget: {
      ...DEFAULT_HARNESS_RECIPE.budget,
      ...(partial?.budget ?? {}),
    },
    gates: partial?.gates ?? DEFAULT_HARNESS_RECIPE.gates,
  };
}

function detectProjectAspectRatio(
  project: DramaProject,
  recipeAspectRatio?: "9:16" | "16:9"
): "9:16" | "16:9" {
  if (recipeAspectRatio === "16:9" || recipeAspectRatio === "9:16") {
    return recipeAspectRatio;
  }
  const allNodes = [
    ...(project.nodes ?? []),
    ...(project.episodes ?? []).flatMap((e) => e.nodes),
  ];
  const tl = allNodes.find((n) => n.type === "timeline");
  if (tl && (tl.data as TimelineNodeData).resolution === "1920x1080") {
    return "16:9";
  }
  return "9:16";
}

function resolveTargetEpisodeIds(
  project: DramaProject,
  req: Pick<StartHarnessRunRequest, "seasonId" | "episodeIds">
): string[] {
  const allEpisodes = project.episodes ?? [];
  const allPlannedOutlines = project.seasonPlan?.outlines ?? [];

  let resolvedEpIds: string[] = [];
  if (req.seasonId && project.seasonPlan) {
    const season = project.seasonPlan.seasons.find(
      (s) => s.id === req.seasonId || s.code === req.seasonId
    );
    if (season && season.episodeIds.length > 0) {
      resolvedEpIds = [...season.episodeIds];
    }
  }

  if (resolvedEpIds.length === 0) {
    if (req.episodeIds === "all") {
      resolvedEpIds =
        allPlannedOutlines.length > 0
          ? allPlannedOutlines.map((o) => o.id)
          : allEpisodes.map((e) => e.id);
    } else if (Array.isArray(req.episodeIds) && req.episodeIds.length > 0) {
      resolvedEpIds = req.episodeIds.map(
        (id) =>
          allEpisodes.find((e) => e.id === id || e.code === id)?.id ??
          allPlannedOutlines.find((o) => o.id === id || o.code === id)?.id ??
          id
      );
    } else {
      resolvedEpIds = [project.activeEpisodeId || allEpisodes[0]?.id || "ep_01"];
    }
  }

  return resolvedEpIds.length > 0 ? resolvedEpIds : ["ep_01"];
}

function applyTierToEpisodeNodes(
  nodes: WorkflowNode[],
  tier: ModelTier
): WorkflowNode[] {
  return nodes.map((n) => {
    if (n.data.nodeType === "t2i") {
      const targetSteps = tier === "draft" ? 12 : 24;
      if (n.data.steps !== targetSteps) {
        return {
          ...n,
          data: {
            ...n.data,
            steps: targetSteps,
            status:
              n.data.status === "succeeded" || n.data.status === "cached"
                ? "dirty"
                : n.data.status,
          },
        };
      }
    } else if (n.data.nodeType === "i2v") {
      const useLightning = tier === "draft";
      if (n.data.useLightningLora !== useLightning) {
        return {
          ...n,
          data: {
            ...n.data,
            useLightningLora: useLightning,
            status:
              n.data.status === "succeeded" || n.data.status === "cached"
                ? "dirty"
                : n.data.status,
          },
        };
      }
    }
    return n;
  });
}

function applyActionablePatches(params: {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  patches: EvalActionablePatch[];
  directorNote?: string;
}): {
  nodes: WorkflowNode[];
  appliedCount: number;
  heroEscalations: number;
  summary: string[];
} {
  const dirtySeeds: string[] = [];
  const summary: string[] = [];
  let heroEscalations = 0;
  const patchByNode = new Map<string, EvalActionablePatch[]>();

  for (const p of params.patches) {
    const arr = patchByNode.get(p.nodeId) ?? [];
    arr.push(p);
    patchByNode.set(p.nodeId, arr);
  }

  let nextNodes = params.nodes.map((n) => {
    const nodePatches = patchByNode.get(n.id);
    if (!nodePatches || nodePatches.length === 0) return n;

    const nextData = structuredClone(n.data) as WorkflowNodeData;
    for (const p of nodePatches) {
      if (
        p.action === "bump_seed" &&
        (nextData.nodeType === "i2v" || nextData.nodeType === "t2i")
      ) {
        const nextSeed =
          typeof p.suggestedValue === "number"
            ? p.suggestedValue
            : ((nextData.seed || 100000) + 7919) % 999999;
        nextData.seed = nextSeed;
        summary.push(`${n.data.label}: Seed -> ${nextSeed}`);
      } else if (
        p.action === "reinforce_prompt" &&
        (nextData.nodeType === "t2i" || nextData.nodeType === "i2v")
      ) {
        const anchor = String(p.suggestedValue ?? "").trim();
        if (anchor && !nextData.prompt.includes(anchor)) {
          nextData.prompt = `${anchor} ${nextData.prompt}`.trim();
          summary.push(`${n.data.label}: 补齐圣经锚点 ${anchor}`);
        }
      } else if (p.action === "clamp_duration" && nextData.nodeType === "i2v") {
        const targetDur = Number(p.suggestedValue) || 4.0;
        nextData.durationSec = Math.max(2.5, Math.min(10, targetDur));
        summary.push(`${n.data.label}: 时长对齐 ${nextData.durationSec}s`);
      } else if (p.action === "switch_hero" && nextData.nodeType === "i2v") {
        if (nextData.useLightningLora !== false) {
          nextData.useLightningLora = false;
          heroEscalations++;
          summary.push(`${n.data.label}: 升档至 Hero 精修档`);
        }
      }
      dirtySeeds.push(n.id);
    }
    return { ...n, data: nextData };
  });

  if (params.directorNote && params.directorNote.trim()) {
    const note = params.directorNote.trim();
    nextNodes = nextNodes.map((n) => {
      if (n.data.nodeType === "t2i") {
        dirtySeeds.push(n.id);
        return {
          ...n,
          data: {
            ...n.data,
            prompt: `${n.data.prompt}，导演修改要求：${note}`,
            seed: ((n.data as T2INodeData).seed + 3571) % 999999,
          },
        };
      }
      if (n.data.nodeType === "i2v") {
        dirtySeeds.push(n.id);
        return {
          ...n,
          data: {
            ...n.data,
            seed: ((n.data as I2VNodeData).seed + 3571) % 999999,
          },
        };
      }
      return n;
    });
    summary.push(`已注入导演批注并换 Seed 重抽：「${note}」`);
  }

  const finalNodes =
    dirtySeeds.length > 0
      ? propagateDirty(nextNodes, params.edges, dirtySeeds)
      : nextNodes;

  return {
    nodes: finalNodes,
    appliedCount: summary.length,
    heroEscalations,
    summary,
  };
}

function collectEpisodeClips(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): TimelineClip[] {
  const timelineNode = nodes.find((n) => n.type === "timeline");
  if (!timelineNode) return [];

  const incoming = edges
    .filter((e) => e.target === timelineNode.id)
    .map((e) => nodes.find((n) => n.id === e.source))
    .filter((n): n is WorkflowNode => Boolean(n));

  const findI2V = (node: WorkflowNode, depth = 0): WorkflowNode | undefined => {
    if (node.type === "i2v") return node;
    if (depth > 4) return undefined;
    for (const e of edges.filter((x) => x.target === node.id)) {
      const up = nodes.find((x) => x.id === e.source);
      if (!up) continue;
      const found = findI2V(up, depth + 1);
      if (found) return found;
    }
    return undefined;
  };

  const clips: TimelineClip[] = [];
  for (const src of incoming) {
    if (!src.data.output?.videoUrl) continue;
    if (src.data.branchGroupId && src.data.isWinner === false) continue;

    const i2v = findI2V(src);
    let shotIndex = 99;
    let dialogue = "";
    let audioUrl = src.data.output.audioUrl;

    if (i2v && i2v.data.nodeType === "i2v") {
      shotIndex = i2v.data.shotIndex || 1;
      const tts = edges
        .filter((e) => e.target === i2v.id)
        .map((e) => nodes.find((n) => n.id === e.source))
        .find((n) => n?.type === "tts");
      if (tts && tts.data.nodeType === "tts") {
        dialogue = (tts.data as TTSNodeData).dialogue;
        audioUrl = audioUrl ?? tts.data.output?.audioUrl;
      }
    }

    clips.push({
      id: `clip_${src.id}`,
      nodeId: src.id,
      shotIndex,
      title: src.data.label,
      videoUrl: src.data.output.videoUrl,
      posterUrl: src.data.output.posterUrl,
      audioUrl,
      dialogue,
      durationSec: src.data.output.durationSec ?? 4.0,
      isWinner: src.data.isWinner ?? true,
    });
  }

  return clips.sort((a, b) => a.shotIndex - b.shotIndex);
}

/**
 * Extracts a structured Continuity Ledger from an executed episode:
 * real ending dialogue hook, ending last-frame URL, active cast cues & locations.
 */
function extractEpisodeMemory(
  project: DramaProject,
  ep: EpisodeData
): EpisodeMemoryState {
  const clips = collectEpisodeClips(ep.nodes, ep.edges);
  const lastClip = clips[clips.length - 1];
  const lastI2V = [...ep.nodes]
    .filter((n) => n.type === "i2v")
    .sort(
      (a, b) =>
        ((b.data as I2VNodeData).shotIndex || 0) -
        ((a.data as I2VNodeData).shotIndex || 0)
    )[0];

  const allPromptText = ep.nodes
    .map((n) => ("prompt" in n.data && typeof n.data.prompt === "string" ? n.data.prompt : ""))
    .join(" ");
  const ttsNodes = ep.nodes
    .filter((n) => n.data.nodeType === "tts")
    .map((n) => n.data as TTSNodeData);

  const characterStatuses = project.assets.slice(0, 6).map((a) => {
    const spokeLines = ttsNodes
      .filter((t) => t.speakerAlias === a.alias || t.dialogue.includes(a.alias))
      .map((t) => t.dialogue.trim())
      .filter(Boolean);
    const appeared = allPromptText.includes(`@${a.alias}`) || spokeLines.length > 0;
    const lastLine = spokeLines[spokeLines.length - 1];
    const status = lastLine
      ? `${ep.code} 登场并定格于台词「${lastLine.slice(0, 26)}」，保持原定服装与面部锚点`
      : appeared
        ? `${ep.code} 关键镜头出场，延续本集尾场情绪与服装状态`
        : `${ep.code} 暂未现身，维持圣经默认造型`;
    return { alias: a.alias, status };
  });

  const activeLocations = (project.scenes ?? [])
    .filter((s) => allPromptText.includes(`#${s.alias}`))
    .map((s) => s.alias);

  return {
    episodeId: ep.id,
    episodeCode: ep.code,
    title: ep.title,
    endingHook:
      lastClip?.dialogue ||
      `${ep.code} 结尾悬念定格，矛盾升级待下集揭晓。`,
    endingLastFrameUrl:
      lastI2V?.data.output?.lastFrameUrl ?? lastClip?.posterUrl,
    characterStatuses,
    activeLocations:
      activeLocations.length > 0
        ? activeLocations
        : (project.scenes ?? []).slice(0, 3).map((s) => s.alias),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Zero-cost Dry-Run pre-flight check before executing a Harness batch run.
 */
export async function dryRunHarness(
  req: StartHarnessRunRequest
): Promise<HarnessDryRunReport> {
  const project = await loadProject(req.projectId);
  const recipe = mergeRecipe(req.recipe);
  const normalizedEpIds = resolveTargetEpisodeIds(project, req);
  const aspectRatio = detectProjectAspectRatio(project, recipe.aspectRatio);
  const directorId =
    recipe.directorStyleId ?? project.worldContext?.directorStyleId;
  const director = getDirectorPreset(directorId);
  const resolvedGrade = resolveColorGradePreset(
    recipe.colorGrade ?? "director_auto",
    directorId
  );

  const warnings: string[] = [];
  const episodeBreakdown: HarnessDryRunEpisodePlan[] = [];
  let totalDirty = 0;
  let totalCached = 0;
  let totalCostCny = 0;
  let totalCostUsd = 0;
  let totalGpuSec = 0;
  let materializedCount = 0;
  let plannedCount = 0;

  if (project.assets.length === 0) {
    warnings.push("角色圣经为空：建议先配置至少 1 位 @角色 锚点防止跨镜崩脸");
  } else {
    const missingPortraits = project.assets.filter(
      (a) => !a.referenceImages || a.referenceImages.length === 0
    );
    if (missingPortraits.length > 0) {
      warnings.push(
        `${missingPortraits.length} 位角色缺少参考定妆照（${missingPortraits
          .slice(0, 3)
          .map((a) => `@${a.alias}`)
          .join("、")}），Live 视觉锁脸将降级为纯文本锚点`
      );
    }
  }
  if (!project.worldContext?.atmosphere) {
    warnings.push("缺少全局环境语境 (WorldContextBible)，建议先补全或套用大师导演预设");
  }

  for (const epId of normalizedEpIds) {
    const mat = (project.episodes ?? []).find(
      (e) => e.id === epId || e.code === epId
    );
    const outline = project.seasonPlan?.outlines.find(
      (o) => o.id === epId || o.code === epId
    );
    if (mat) {
      materializedCount++;
      const tiered = applyTierToEpisodeNodes(mat.nodes, recipe.tier);
      const est = computeWorkflowCostReport(tiered);
      totalDirty += est.dirtyNodes;
      totalCached += est.cachedNodes;
      totalCostCny += est.lightccDirtyCny;
      totalCostUsd += est.runpodDirtyUsd;
      totalGpuSec += est.estimatedGpuSeconds;

      let missingBibleMentions = 0;
      for (const n of mat.nodes) {
        if (n.data.nodeType === "t2i" || n.data.nodeType === "i2v") {
          const r = resolveAssetContext({
            prompt: n.data.prompt,
            vaultAssets: project.assets,
            vaultScenes: project.scenes ?? [],
            worldContext: project.worldContext ?? null,
          });
          if (project.assets.length > 0 && r.matchedAliases.length === 0) {
            missingBibleMentions++;
          }
        }
      }
      if (missingBibleMentions > 0) {
        warnings.push(
          `${mat.code} 有 ${missingBibleMentions} 个镜头节点未显式引用 @角色 圣经（Harness 自愈将自动补齐）`
        );
      }

      episodeBreakdown.push({
        episodeId: mat.id,
        code: mat.code,
        title: mat.title,
        materialized: true,
        dirtyNodes: est.dirtyNodes,
        cachedNodes: est.cachedNodes,
        estCostCny: est.lightccDirtyCny,
        missingBibleMentions,
      });
    } else if (outline) {
      plannedCount++;
      const estShots = Math.max(2, outline.recommendedShots || 4);
      const estDirtyNodes = estShots * 3 + 3;
      const perShotGpuSec = recipe.tier === "hero" ? 330 : 65;
      const estGpu = estShots * perShotGpuSec;
      const estCny = Number(((estGpu * 2.2) / 3600).toFixed(3));
      const estUsd = Number(((estGpu * 0.44) / 3600).toFixed(4));
      totalDirty += estDirtyNodes;
      totalCostCny += estCny;
      totalCostUsd += estUsd;
      totalGpuSec += estGpu;
      episodeBreakdown.push({
        episodeId: outline.id,
        code: outline.code,
        title: outline.title,
        materialized: false,
        dirtyNodes: estDirtyNodes,
        cachedNodes: 0,
        estCostCny: estCny,
        missingBibleMentions: 0,
      });
    }
  }

  const roundedCny = Number(totalCostCny.toFixed(3));
  const roundedUsd = Number(totalCostUsd.toFixed(4));
  const withinBudget = roundedCny <= recipe.budget.maxCostCny;
  if (!withinBudget) {
    warnings.push(
      `预估总费用 ¥${roundedCny.toFixed(3)} 超过当前预算熔断上限 ¥${recipe.budget.maxCostCny.toFixed(2)}，建议调高预算或先跑单季`
    );
  }

  return {
    projectId: project.id,
    projectName: project.name,
    totalEpisodes: normalizedEpIds.length,
    materializedEpisodes: materializedCount,
    plannedEpisodes: plannedCount,
    estimatedDirtyNodes: totalDirty,
    estimatedCachedNodes: totalCached,
    estimatedCostCny: roundedCny,
    estimatedCostUsd: roundedUsd,
    estimatedDurationSec: Math.round(totalGpuSec),
    budgetCapCny: recipe.budget.maxCostCny,
    withinBudget,
    aspectRatio,
    directorStyleName: director?.name ?? "自由电影写实",
    colorGradeLabel: resolvedGrade
      ? resolvedGrade.label.replace(/^调色：/, "")
      : "原片直出",
    warnings,
    episodeBreakdown,
  };
}

/**
 * Compares two Harness runs side-by-side across Eval score, cost, latency, and cache hit rate.
 */
export async function compareHarnessRuns(
  runIdA: string,
  runIdB: string
): Promise<HarnessRunComparison> {
  const [a, b] = await Promise.all([
    getHarnessRunRecord(runIdA),
    getHarnessRunRecord(runIdB),
  ]);
  if (!a || !b) {
    throw new Error(`未找到可供对比的 Harness 运行记录（${runIdA} / ${runIdB}）`);
  }

  const avgScore = (r: HarnessRunRecord) => {
    if (r.deliverables.length > 0) {
      return Math.round(
        r.deliverables.reduce((s, d) => s + d.evalScore, 0) / r.deliverables.length
      );
    }
    if (r.evalHistory.length > 0) {
      return Math.round(
        r.evalHistory.reduce((s, e) => s + e.overallScore, 0) / r.evalHistory.length
      );
    }
    return 0;
  };

  const sumA = {
    runId: a.runId,
    status: a.status,
    tier: a.recipe.tier,
    directorStyleId: a.recipe.directorStyleId,
    colorGrade: a.recipe.colorGrade,
    avgEvalScore: avgScore(a),
    spentCny: a.spentCny,
    totalExecutionMs: a.telemetry?.totalExecutionMs ?? 0,
    cacheHitRatePct: a.telemetry?.cacheHitRatePct ?? 0,
    deliverableCount: a.deliverables.length,
  };
  const sumB = {
    runId: b.runId,
    status: b.status,
    tier: b.recipe.tier,
    directorStyleId: b.recipe.directorStyleId,
    colorGrade: b.recipe.colorGrade,
    avgEvalScore: avgScore(b),
    spentCny: b.spentCny,
    totalExecutionMs: b.telemetry?.totalExecutionMs ?? 0,
    cacheHitRatePct: b.telemetry?.cacheHitRatePct ?? 0,
    deliverableCount: b.deliverables.length,
  };

  const scoreDelta = sumB.avgEvalScore - sumA.avgEvalScore;
  const costDeltaCny = Number((sumB.spentCny - sumA.spentCny).toFixed(3));
  const durationDeltaMs = sumB.totalExecutionMs - sumA.totalExecutionMs;
  const cacheHitDeltaPct = sumB.cacheHitRatePct - sumA.cacheHitRatePct;
  const winnerRunId =
    scoreDelta > 0
      ? sumB.runId
      : scoreDelta < 0
        ? sumA.runId
        : sumB.spentCny <= sumA.spentCny
          ? sumB.runId
          : sumA.runId;

  const summary =
    scoreDelta === 0
      ? `两轮综合评分打平 (${sumB.avgEvalScore}分)，费用差 ${costDeltaCny >= 0 ? "+" : ""}¥${costDeltaCny.toFixed(3)}`
      : `${sumB.runId.slice(-6)} 相对 ${sumA.runId.slice(-6)} 质量 ${scoreDelta > 0 ? `+${scoreDelta}` : scoreDelta} 分，费用 ${costDeltaCny >= 0 ? "+" : ""}¥${costDeltaCny.toFixed(3)}`;

  return {
    runA: sumA,
    runB: sumB,
    scoreDelta,
    costDeltaCny,
    durationDeltaMs,
    cacheHitDeltaPct,
    winnerRunId,
    summary,
  };
}

/**
 * Shared durable execution loop used by both `startHarnessRun` and `resumeHarnessRun`.
 */
function launchHarnessLoop(params: {
  runtime: ActiveHarnessRuntime;
  settings: RuntimeSettings;
  startEpisodeIndex: number;
  initialGateResolution?: GateResolution;
  isResume: boolean;
}) {
  const { runtime, settings, startEpisodeIndex, isResume } = params;
  const { record } = runtime;
  const { runId, recipe } = record;
  let pendingInitialGateRes = params.initialGateResolution;
  const telemetry = record.telemetry ?? createEmptyTelemetry();
  record.telemetry = telemetry;
  const runStartMs = Date.now();

  const notify = (type: "state" | "trace", trace?: HarnessTraceEvent) => {
    record.updatedAt = new Date().toISOString();
    for (const listener of runtime.listeners) {
      try {
        listener({ type, record: structuredClone(record), trace });
      } catch {
        // ignore listener failure
      }
    }
  };

  const trace = async (
    stage: HarnessTraceEvent["stage"],
    level: HarnessTraceEvent["level"],
    message: string,
    extra?: {
      episodeId?: string;
      episodeCode?: string;
      iteration?: number;
      data?: Record<string, unknown>;
    }
  ) => {
    const ev: HarnessTraceEvent = {
      timestamp: new Date().toISOString(),
      runId,
      episodeId: extra?.episodeId ?? record.currentEpisodeId,
      episodeCode: extra?.episodeCode,
      iteration: extra?.iteration ?? record.currentIteration,
      stage,
      level,
      message,
      data: extra?.data,
    };
    await appendTraceEvent(runId, ev).catch(() => {});
    notify("trace", ev);
  };

  const pauseForApproval = async (gateParams: {
    kind: "gate" | "budget";
    gate?: HarnessGateType;
    episodeId: string;
    episodeCode: string;
    iteration: number;
    title: string;
    description: string;
    evalScore?: number;
  }): Promise<GateResolution> => {
    // If resuming right after a post-restart gate resolution, consume that resolution immediately
    if (pendingInitialGateRes) {
      const consumed = pendingInitialGateRes;
      pendingInitialGateRes = undefined;
      if (consumed.decision === "increase_budget" && consumed.extraBudgetCny) {
        record.recipe.budget.maxCostCny = Number(
          (record.recipe.budget.maxCostCny + consumed.extraBudgetCny).toFixed(2)
        );
        record.recipe.budget.maxCostUsd = Number(
          (record.recipe.budget.maxCostUsd + consumed.extraBudgetCny * 0.2).toFixed(2)
        );
      }
      record.pendingGate = null;
      record.budgetPauseReason = undefined;
      record.status = "running";
      await persistRunRecord(record);
      return consumed;
    }

    if (gateParams.kind === "gate" && gateParams.gate) {
      record.status = "waiting_gate";
      record.pendingGate = {
        gate: gateParams.gate,
        episodeId: gateParams.episodeId,
        episodeCode: gateParams.episodeCode,
        iteration: gateParams.iteration,
        title: gateParams.title,
        description: gateParams.description,
        evalScore: gateParams.evalScore,
        requestedAt: new Date().toISOString(),
      };
      await trace("gate_wait", "warn", `⏸ 触发 HITL 门禁「${gateParams.title}」，等待导演审批…`, {
        episodeId: gateParams.episodeId,
        episodeCode: gateParams.episodeCode,
        iteration: gateParams.iteration,
      });
      void sendHarnessWebhook(settings.resilience?.webhookUrl, {
        event: "waiting_gate",
        runId,
        projectName: record.projectName,
        title: `HITL 门禁待审批：${gateParams.title}`,
        message: gateParams.description,
        spentCny: record.spentCny,
      });
    } else {
      record.status = "paused_budget";
      record.budgetPauseReason = gateParams.description;
      await trace("budget_check", "warn", `🛑 触发预算熔断：${gateParams.description}`, {
        episodeId: gateParams.episodeId,
        episodeCode: gateParams.episodeCode,
        iteration: gateParams.iteration,
      });
      void sendHarnessWebhook(settings.resilience?.webhookUrl, {
        event: "paused_budget",
        runId,
        projectName: record.projectName,
        title: `预算熔断暂停：${gateParams.title}`,
        message: gateParams.description,
        spentCny: record.spentCny,
      });
    }
    await persistRunRecord(record);
    notify("state");

    const resolution = await new Promise<GateResolution>((resolve) => {
      runtime.waiter = resolve;
    });
    runtime.waiter = null;
    record.pendingGate = null;
    record.budgetPauseReason = undefined;

    if (resolution.decision === "cancel" || runtime.cancelled) {
      record.status = "cancelled";
      await persistRunRecord(record);
      notify("state");
      return { decision: "cancel" };
    }

    if (resolution.decision === "increase_budget" && resolution.extraBudgetCny) {
      record.recipe.budget.maxCostCny = Number(
        (record.recipe.budget.maxCostCny + resolution.extraBudgetCny).toFixed(2)
      );
      record.recipe.budget.maxCostUsd = Number(
        (record.recipe.budget.maxCostUsd + resolution.extraBudgetCny * 0.2).toFixed(2)
      );
    }

    record.status = "running";
    await trace(
      "gate_resolved",
      "info",
      resolution.decision === "approve"
        ? `✓ 导演已批准通过${resolution.note ? `（${resolution.note}）` : ""}`
        : resolution.decision === "increase_budget"
          ? `💰 预算已追加至 ¥${record.recipe.budget.maxCostCny}，继续执行`
          : `↺ 导演打回重修：${resolution.note || "自动换 Seed 并加强提示词"}`,
      {
        episodeId: gateParams.episodeId,
        episodeCode: gateParams.episodeCode,
        iteration: gateParams.iteration,
      }
    );
    await persistRunRecord(record);
    notify("state");
    return resolution;
  };

  void (async () => {
    try {
      let liveProject = await loadProject(record.projectId);
      const effectiveDirectorId =
        recipe.directorStyleId ?? liveProject.worldContext?.directorStyleId;
      const activeDirector = getDirectorPreset(effectiveDirectorId);
      if (recipe.directorStyleId && activeDirector) {
        liveProject.worldContext = mergeWorldContextWithDirector(
          liveProject.worldContext,
          activeDirector
        );
        liveProject = await saveProject(liveProject);
      }
      const effectiveAspectRatio = detectProjectAspectRatio(
        liveProject,
        recipe.aspectRatio
      );
      const effectiveColorGrade = recipe.colorGrade ?? "director_auto";
      const deliveredSet = new Set(record.deliverables.map((d) => d.episodeId));

      await trace(
        isResume ? "resume" : "init",
        "info",
        isResume
          ? `♻️ 断点续跑 Harness 闭环（第 ${record.resumedCount ?? 1} 次恢复）：跳过已交付 ${deliveredSet.size} 集，从第 ${startEpisodeIndex + 1}/${record.episodeIds.length} 集继续`
          : `启动 DramaFlow Harness v0.30 闭环：共 ${record.episodeIds.length} 集 · ${effectiveAspectRatio} · 档位 ${recipe.tier.toUpperCase()} · 导演 ${activeDirector?.name ?? "自由风格"} · 达标线 ${recipe.passScore} 分 · 预算上限 ¥${recipe.budget.maxCostCny}`
      );

      // Restore previous episode memory from persisted project ledger if resuming
      let prevMemory: EpisodeMemoryState | null =
        (liveProject.episodeMemories ?? []).slice(-1)[0] ?? null;

      for (let epIdx = startEpisodeIndex; epIdx < record.episodeIds.length; epIdx++) {
        if (runtime.cancelled) break;

        const epId = record.episodeIds[epIdx];
        if (deliveredSet.has(epId)) {
          continue;
        }

        try {
          const episodes = liveProject.episodes ?? [];
          let targetEp = episodes.find((e) => e.id === epId);

          // Lazy-materialize planned episodes from SeasonPlan with exact project aspectRatio & 7-Agent pipeline
          if (!targetEp && liveProject.seasonPlan) {
            const outline = liveProject.seasonPlan.outlines.find(
              (o) => o.id === epId || o.code === epId
            );
            if (outline) {
              const matT0 = Date.now();
              targetEp = await materializeEpisodeWithBookContext({
                outline,
                bookId: liveProject.bookId ?? liveProject.seasonPlan?.bookId,
                genre: recipe.genre,
                aspectRatio: effectiveAspectRatio,
                characters: liveProject.assets,
                scenes: liveProject.scenes ?? [],
                enableLipSync: recipe.enableLipSync,
                enableUpscale: recipe.enableUpscale,
                directorStyleId: effectiveDirectorId,
                worldContext: liveProject.worldContext,
                previousEpisodeSummary: prevMemory
                  ? `上一集 ${prevMemory.episodeCode} 结尾钩子：${prevMemory.endingHook}；活跃场景：${prevMemory.activeLocations.join("、")}`
                  : undefined,
                settings,
              });
              addStageTiming(telemetry, "materialize", Date.now() - matT0);
              outline.materialized = true;
              liveProject.episodes = [...episodes, targetEp];
              liveProject = await saveProject(liveProject);
              await trace(
                "init",
                "info",
                `🧩 已按需物化规划分集 ${targetEp.code}（${effectiveAspectRatio} · 目标时长 ${outline.targetDurationSec}s · ${outline.recommendedShots} 组分镜）`,
                { episodeId: targetEp.id, episodeCode: targetEp.code }
              );
            }
          }
          targetEp = targetEp ?? episodes[0];
          if (!targetEp) continue;

          record.currentEpisodeIndex = epIdx;
          record.currentEpisodeId = targetEp.id;
          record.currentIteration = 1;
          await persistRunRecord(record);
          notify("state");

          // Structured Continuity Ledger Handoff (Narrative + Visual Opening Cue on EP02+)
          if (prevMemory) {
            let shot1Patched = false;
            targetEp.nodes = targetEp.nodes.map((n) => {
              if (n.data.nodeType === "script") {
                const sd = n.data as ScriptNodeData;
                const prefix = `[上集前情 ${prevMemory!.episodeCode}] 结尾钩子：${prevMemory!.endingHook}`;
                if (!sd.storyInput.includes("[上集前情")) {
                  return {
                    ...n,
                    data: { ...sd, storyInput: `${prefix}\n${sd.storyInput}` },
                  };
                }
              }
              if (
                !shot1Patched &&
                n.data.nodeType === "t2i" &&
                ((n.data as T2INodeData).shotIndex === 1 || n.data.label.includes("S1"))
              ) {
                shot1Patched = true;
                const td = n.data as T2INodeData;
                if (!td.prompt.includes("[承接上集尾场]")) {
                  const locHint = prevMemory!.activeLocations[0]
                    ? `场景延续 #${prevMemory!.activeLocations[0]}`
                    : "光影情绪自然承接上集尾帧";
                  return {
                    ...n,
                    data: {
                      ...td,
                      prompt: `[承接上集尾场] ${locHint}；${td.prompt}`,
                    },
                  };
                }
              }
              return n;
            });
            await trace(
              "memory_handoff",
              "info",
              `🔗 已将 ${prevMemory.episodeCode} 连续性账本（结尾钩子 + 尾场视觉衔接 + ${prevMemory.characterStatuses.length} 位角色状态）注入 ${targetEp.code}`,
              {
                episodeId: targetEp.id,
                episodeCode: targetEp.code,
                data: {
                  endingLastFrameUrl: prevMemory.endingLastFrameUrl,
                  activeLocations: prevMemory.activeLocations,
                },
              }
            );
          }

          // Apply Draft/Hero Tier routing
          targetEp.nodes = applyTierToEpisodeNodes(targetEp.nodes, recipe.tier);
          liveProject.activeEpisodeId = targetEp.id;
          liveProject.nodes = targetEp.nodes;
          liveProject.edges = targetEp.edges;
          liveProject = await saveProject(liveProject);

          await trace(
            "tier_route",
            "info",
            `已路由 ${targetEp.code} 至 ${recipe.tier === "draft" ? "Draft 极速试错档 (Lightning 4步)" : "Hero 精修出片档 (全步数高清)"}`,
            { episodeId: targetEp.id, episodeCode: targetEp.code }
          );

          const preCkpt = await createCheckpoint(liveProject, {
            tag: `${targetEp.code}_pre_run`,
            note: `Harness ${runId} 启动前自动快照`,
            episodeId: targetEp.id,
          });
          record.checkpointIds.push(preCkpt.checkpointId);
          await trace(
            "checkpoint",
            "info",
            `已创建自动快照 ${preCkpt.tag} (${preCkpt.checkpointId})`,
            { episodeId: targetEp.id, episodeCode: targetEp.code }
          );

          // Optional Gate 1: bible_script
          if (recipe.gates.includes("bible_script")) {
            const gateRes = await pauseForApproval({
              kind: "gate",
              gate: "bible_script",
              episodeId: targetEp.id,
              episodeCode: targetEp.code,
              iteration: 1,
              title: `${targetEp.code} 剧本与三合一圣经确认`,
              description: `请确认 ${targetEp.code} 的剧本、@角色、#场景与全局语境无误后再开始耗算力渲染。`,
            });
            if (gateRes.decision === "cancel") return;
            if (gateRes.decision === "reject" && gateRes.note) {
              const patched = applyActionablePatches({
                nodes: targetEp.nodes,
                edges: targetEp.edges,
                patches: [],
                directorNote: gateRes.note,
              });
              targetEp.nodes = patched.nodes;
              liveProject.nodes = targetEp.nodes;
              liveProject = await saveProject(liveProject);
            }
          }

          // Closed-loop: Execute -> Eval -> Best-of-N Tracking -> Auto-Patch -> Re-run
          let latestEpEval = null;
          let iterationsUsed = 0;
          let bestEvalScore = -1;
          let bestCheckpointId: string | null = null;
          let bestIteration = 0;
          let rolledBackToBest = false;

          const maxIter = Math.max(1, recipe.budget.maxIterations);
          for (let iter = 1; iter <= maxIter; iter++) {
            if (runtime.cancelled) return;
            iterationsUsed = iter;
            record.currentIteration = iter;
            await persistRunRecord(record);
            notify("state");

            // Budget Guard Check BEFORE executing dirty nodes
            const costEst = computeWorkflowCostReport(targetEp.nodes);
            const projectedCny = Number(
              (record.spentCny + costEst.lightccDirtyCny).toFixed(3)
            );
            const projectedUsd = Number(
              (record.spentUsd + costEst.runpodDirtyUsd).toFixed(4)
            );

            if (
              costEst.dirtyNodes > 0 &&
              (projectedCny > record.recipe.budget.maxCostCny ||
                projectedUsd > record.recipe.budget.maxCostUsd)
            ) {
              const budgetRes = await pauseForApproval({
                kind: "budget",
                episodeId: targetEp.id,
                episodeCode: targetEp.code,
                iteration: iter,
                title: `${targetEp.code} 预算上限熔断`,
                description: `本轮预估新增 ¥${costEst.lightccDirtyCny.toFixed(3)}（累计将达 ¥${projectedCny.toFixed(3)}），超出硬预算上限 ¥${record.recipe.budget.maxCostCny.toFixed(2)}。`,
              });
              if (budgetRes.decision === "cancel") return;
            }

            await trace(
              "dag_exec",
              "info",
              `[第 ${iter} 轮] 开始执行 ${targetEp.code} DAG（待算 ${costEst.dirtyNodes} / 缓存 ${costEst.cachedNodes}）`,
              { episodeId: targetEp.id, episodeCode: targetEp.code, iteration: iter }
            );

            const dagT0 = Date.now();
            const nodeMap = new Map(
              targetEp.nodes.map((n) => [n.id, structuredClone(n)])
            );
            const executedIds = new Set<string>();
            const cachedIds = new Set<string>();
            const failedIds = new Set<string>();

            await executeWorkflowDAG({
              nodes: targetEp.nodes,
              edges: targetEp.edges,
              assets: liveProject.assets,
              scenes: liveProject.scenes ?? [],
              worldContext: liveProject.worldContext ?? null,
              scope: "all",
              forceRefresh: false,
              settings,
              signal: runtime.abortController.signal,
              onEvent: (ev) => {
                if (!ev.nodeId) return;
                const target = nodeMap.get(ev.nodeId);
                if (!target) return;
                if (ev.type === "node:succeeded" || ev.type === "node:cached") {
                  target.data.status =
                    ev.type === "node:cached" ? "cached" : "succeeded";
                  target.data.progress = 100;
                  target.data.contentHash = ev.contentHash;
                  target.data.output = ev.output;
                  target.data.error = undefined;
                  if (ev.type === "node:cached") cachedIds.add(ev.nodeId);
                  else executedIds.add(ev.nodeId);
                } else if (ev.type === "node:patched" && ev.patch) {
                  target.data = { ...target.data, ...ev.patch } as WorkflowNodeData;
                } else if (ev.type === "node:failed") {
                  target.data.status = "failed";
                  target.data.error = ev.error;
                  failedIds.add(ev.nodeId);
                }
              },
            });
            addStageTiming(telemetry, "dag_exec", Date.now() - dagT0);

            targetEp.nodes = Array.from(nodeMap.values());
            liveProject.nodes = targetEp.nodes;
            liveProject.edges = targetEp.edges;
            liveProject = await saveProject(liveProject);

            // Actual node-based cost accounting (charge executed nodes, count cache savings!)
            const executedNodeCopies = targetEp.nodes
              .filter((n) => executedIds.has(n.id))
              .map((n) => ({ ...n, data: { ...n.data, status: "idle" as const } }));
            const cachedNodeCopies = targetEp.nodes
              .filter((n) => cachedIds.has(n.id))
              .map((n) => ({ ...n, data: { ...n.data, status: "idle" as const } }));
            const actualCost = computeWorkflowCostReport(executedNodeCopies);
            const savedCost = computeWorkflowCostReport(cachedNodeCopies);

            telemetry.nodesExecuted += executedIds.size;
            telemetry.nodesCached += cachedIds.size;
            telemetry.nodesFailed += failedIds.size;
            telemetry.estimatedSavedCny = Number(
              (telemetry.estimatedSavedCny + savedCost.lightccDirtyCny).toFixed(3)
            );
            recomputeCacheHitRate(telemetry);

            record.spentCny = Number(
              (record.spentCny + actualCost.lightccDirtyCny).toFixed(3)
            );
            record.spentUsd = Number(
              (record.spentUsd + actualCost.runpodDirtyUsd).toFixed(4)
            );

            // Evaluate Episode (v0.30: blackdetect + freezedetect + volumedetect + Hero escalation)
            const evalT0 = Date.now();
            const evalReport = await evaluateEpisode({
              project: liveProject,
              episodeId: targetEp.id,
              passScore: recipe.passScore,
              settings,
              iteration: iter,
              allowHeroEscalation: recipe.autoEscalateToHero !== false,
            });
            addStageTiming(telemetry, "eval", Date.now() - evalT0);

            latestEpEval = evalReport;
            record.latestEval = evalReport;
            record.evalHistory.push(evalReport);

            // Anti-Regression Best-of-N Snapshot Tracking
            if (evalReport.overallScore > bestEvalScore) {
              bestEvalScore = evalReport.overallScore;
              bestIteration = iter;
              if (maxIter > 1 && recipe.antiRegressionRollback !== false) {
                const bestCkpt = await createCheckpoint(liveProject, {
                  tag: `${targetEp.code}_best_iter${iter}_${evalReport.overallScore}pt`,
                  note: `Best-of-N 高分快照（Eval ${evalReport.overallScore} 分）`,
                  episodeId: targetEp.id,
                });
                bestCheckpointId = bestCkpt.checkpointId;
                record.checkpointIds.push(bestCkpt.checkpointId);
              }
            }

            await persistRunRecord(record);

            await trace(
              "eval",
              evalReport.passed ? "success" : "warn",
              `[第 ${iter} 轮 Eval] ${evalReport.summary}（技术 ${evalReport.technicalScore} / 一致性 ${evalReport.consistencyScore} / 节奏 ${evalReport.pacingScore}）`,
              {
                episodeId: targetEp.id,
                episodeCode: targetEp.code,
                iteration: iter,
                data: {
                  overallScore: evalReport.overallScore,
                  passed: evalReport.passed,
                  patches: evalReport.actionablePatches.length,
                  cacheHitRatePct: telemetry.cacheHitRatePct,
                },
              }
            );

            // Optional Gate 2: keyframe_lock (on iter 1)
            if (iter === 1 && recipe.gates.includes("keyframe_lock")) {
              const gateRes = await pauseForApproval({
                kind: "gate",
                gate: "keyframe_lock",
                episodeId: targetEp.id,
                episodeCode: targetEp.code,
                iteration: iter,
                title: `${targetEp.code} 关键帧与首轮成片锁版`,
                description: `首轮 Eval 综合得分 ${evalReport.overallScore} 分（${evalReport.passed ? "已达标" : "待修"}）。批准即可锁定版本并继续，或填写批注打回让 Agent 自动修复重抽。`,
                evalScore: evalReport.overallScore,
              });
              if (gateRes.decision === "cancel") return;
              if (gateRes.decision === "reject") {
                const iterCkpt = await createCheckpoint(liveProject, {
                  tag: `${targetEp.code}_reject_iter${iter}`,
                  note: gateRes.note || "导演打回前快照",
                  episodeId: targetEp.id,
                });
                record.checkpointIds.push(iterCkpt.checkpointId);
                const patched = applyActionablePatches({
                  nodes: targetEp.nodes,
                  edges: targetEp.edges,
                  patches: evalReport.actionablePatches,
                  directorNote: gateRes.note,
                });
                telemetry.heroEscalationsTriggered += patched.heroEscalations;
                targetEp.nodes = patched.nodes;
                liveProject.nodes = targetEp.nodes;
                liveProject = await saveProject(liveProject);
                await trace(
                  "auto_patch",
                  "info",
                  `已按导演批注应用 ${patched.appliedCount} 项修复：${patched.summary.join("；")}`,
                  { episodeId: targetEp.id, episodeCode: targetEp.code, iteration: iter }
                );
                continue;
              }
            }

            if (evalReport.passed) {
              break;
            }

            // Autonomous Self-Repair if below passScore and iterations remain
            if (iter < maxIter && evalReport.actionablePatches.length > 0) {
              const iterCkpt = await createCheckpoint(liveProject, {
                tag: `${targetEp.code}_before_fix_iter${iter}`,
                note: `Eval ${evalReport.overallScore} 分自动修复前快照`,
                episodeId: targetEp.id,
              });
              record.checkpointIds.push(iterCkpt.checkpointId);

              const patched = applyActionablePatches({
                nodes: targetEp.nodes,
                edges: targetEp.edges,
                patches: evalReport.actionablePatches,
              });
              telemetry.heroEscalationsTriggered += patched.heroEscalations;
              targetEp.nodes = patched.nodes;
              liveProject.nodes = targetEp.nodes;
              liveProject = await saveProject(liveProject);

              await trace(
                "auto_patch",
                "info",
                `[自愈修复] 自动应用 ${patched.appliedCount} 条补丁（未受影响镜头复用 SHA-256 缓存）：${patched.summary.join("；")}`,
                { episodeId: targetEp.id, episodeCode: targetEp.code, iteration: iter }
              );
            }
          }

          // Anti-Regression Rollback: if final iteration regressed below an earlier best snapshot, restore best!
          if (
            recipe.antiRegressionRollback !== false &&
            bestCheckpointId &&
            latestEpEval &&
            latestEpEval.overallScore < bestEvalScore
          ) {
            const bestCkpt = await loadCheckpoint(liveProject.id, bestCheckpointId);
            const restoredEp = bestCkpt?.snapshot.episodes?.find(
              (e) => e.id === targetEp!.id
            );
            if (bestCkpt) {
              targetEp.nodes = restoredEp ? restoredEp.nodes : bestCkpt.snapshot.nodes;
              targetEp.edges = restoredEp ? restoredEp.edges : bestCkpt.snapshot.edges;
              liveProject.nodes = targetEp.nodes;
              liveProject.edges = targetEp.edges;
              liveProject = await saveProject(liveProject);
              rolledBackToBest = true;
              telemetry.rollbacksTriggered++;
              await trace(
                "rollback",
                "warn",
                `🛡️ 触发防退化保护：终轮得分 (${latestEpEval.overallScore}) 低于第 ${bestIteration} 轮最高分 (${bestEvalScore})，已自动回滚至最佳快照 ${bestCheckpointId}`,
                { episodeId: targetEp.id, episodeCode: targetEp.code }
              );
            }
          }

          // Optional Gate 3: final_master
          if (recipe.gates.includes("final_master")) {
            const gateRes = await pauseForApproval({
              kind: "gate",
              gate: "final_master",
              episodeId: targetEp.id,
              episodeCode: targetEp.code,
              iteration: iterationsUsed,
              title: `${targetEp.code} 终版母带导出审批`,
              description: `最终 Eval 得分 ${Math.max(bestEvalScore, latestEpEval?.overallScore ?? 0)} 分，确认无误后将调用 FFmpeg 导出成片 MP4。`,
              evalScore: Math.max(bestEvalScore, latestEpEval?.overallScore ?? 0),
            });
            if (gateRes.decision === "cancel") return;
          }

          // Save Cross-Episode Continuity Ledger
          const mem = extractEpisodeMemory(liveProject, targetEp);
          prevMemory = mem;
          const existingMems = (liveProject.episodeMemories ?? []).filter(
            (m) => m.episodeId !== mem.episodeId
          );
          liveProject.episodeMemories = [...existingMems, mem];
          liveProject = await saveProject(liveProject);

          // Export Master MP4 with full v0.29 Cinema Color Grading + Director Transition + Adaptive Aspect Ratio
          let mp4Url: string | undefined;
          let totalDurationSec: number | undefined;
          let colorGradeApplied: string | undefined;
          if (recipe.autoExportMp4) {
            const clips = collectEpisodeClips(targetEp.nodes, targetEp.edges);
            if (clips.length > 0) {
              const expT0 = Date.now();
              const rendered = await renderTimelineToMp4({
                projectTitle: `${liveProject.name}_${targetEp.code}`,
                clips,
                aspectRatio: effectiveAspectRatio,
                colorGrade: effectiveColorGrade,
                directorStyleId: effectiveDirectorId,
                transition: activeDirector?.preferredTransition ?? "fade",
                burnSubtitles: true,
                mixBgm: true,
              });
              addStageTiming(telemetry, "export", Date.now() - expT0);
              mp4Url = rendered.fileUrl;
              totalDurationSec = rendered.totalDurationSec;
              colorGradeApplied = rendered.colorGradeApplied;
              await trace(
                "export",
                "success",
                `🎬 ${targetEp.code} 成片 MP4 导出完成（${rendered.aspectRatio} · ${rendered.colorGradeLabel} · ${rendered.totalDurationSec}s）`,
                { episodeId: targetEp.id, episodeCode: targetEp.code }
              );
            }
          }

          record.deliverables.push({
            episodeId: targetEp.id,
            episodeCode: targetEp.code,
            mp4Url,
            totalDurationSec,
            aspectRatio: effectiveAspectRatio,
            colorGradeApplied,
            evalScore: rolledBackToBest
              ? bestEvalScore
              : latestEpEval?.overallScore ?? 0,
            evalPassed: rolledBackToBest
              ? bestEvalScore >= recipe.passScore
              : Boolean(latestEpEval?.passed),
            iterationsUsed,
            rolledBackToBest,
          });
          deliveredSet.add(targetEp.id);
          telemetry.totalExecutionMs += Date.now() - runStartMs;
          await persistRunRecord(record);
          notify("state");
        } catch (epErr) {
          if (runtime.cancelled || runtime.abortController.signal.aborted) {
            throw epErr;
          }
          const msg = epErr instanceof Error ? epErr.message : String(epErr);
          if (recipe.continueOnEpisodeError !== false && record.episodeIds.length > 1) {
            record.failedEpisodes = [
              ...(record.failedEpisodes ?? []),
              {
                episodeId: epId,
                episodeCode: epId,
                error: msg,
                failedAt: new Date().toISOString(),
                attempts: record.currentIteration,
              },
            ];
            await trace(
              "error",
              "warn",
              `⚠️ 单集容错隔离：${epId} 失败（${msg}），已记入失败清单并继续执行后续分集`,
              { episodeId: epId }
            );
            await persistRunRecord(record);
            notify("state");
            continue;
          }
          throw epErr;
        }
      }

      if (!runtime.cancelled) {
        telemetry.totalExecutionMs = Math.max(
          telemetry.totalExecutionMs,
          Date.now() - runStartMs
        );
        record.status = "completed";
        const failedCount = record.failedEpisodes?.length ?? 0;
        await trace(
          "complete",
          "success",
          `✅ Harness 闭环完成！交付 ${record.deliverables.length} 集${failedCount > 0 ? `（隔离失败 ${failedCount} 集）` : ""} · 实际消耗 ¥${record.spentCny.toFixed(3)} · 缓存命中率 ${telemetry.cacheHitRatePct}%（节省 ¥${telemetry.estimatedSavedCny.toFixed(3)}）`
        );
        void sendHarnessWebhook(settings.resilience?.webhookUrl, {
          event: "completed",
          runId,
          projectName: record.projectName,
          title: `全季短剧闭环完成（共 ${record.deliverables.length} 集）`,
          message: `已完成交付，实际估算算力 ¥${record.spentCny.toFixed(3)}，缓存命中率 ${telemetry.cacheHitRatePct}%`,
          spentCny: record.spentCny,
          deliverableCount: record.deliverables.length,
        });
      }
    } catch (err) {
      if (runtime.cancelled || runtime.abortController.signal.aborted) {
        record.status = "cancelled";
        await trace("error", "warn", "⏹ Harness 批产任务已被用户手动中断");
      } else {
        record.status = "failed";
        record.error = err instanceof Error ? err.message : String(err);
        await trace("error", "error", `Harness 运行异常：${record.error}`);
      }
    } finally {
      if (activeProjectLocks.get(record.projectId) === runId) {
        activeProjectLocks.delete(record.projectId);
      }
      telemetry.totalExecutionMs = Math.max(
        telemetry.totalExecutionMs,
        Date.now() - runStartMs
      );
      await persistRunRecord(record).catch(() => {});
      notify("state");
      setTimeout(() => activeRuns.delete(runId), 60_000);
    }
  })();
}

/**
 * Starts a durable, autonomous Short-Drama Harness v0.30 run with project locking,
 * idempotency deduplication, anti-regression rollback, and full telemetry.
 */
export async function startHarnessRun(
  req: StartHarnessRunRequest
): Promise<HarnessRunRecord> {
  const project = await loadProject(req.projectId);

  // Idempotency deduplication: return existing run if caller retries with the same key
  if (req.idempotencyKey?.trim()) {
    const key = req.idempotencyKey.trim();
    for (const rt of activeRuns.values()) {
      if (rt.record.projectId === project.id && rt.record.idempotencyKey === key) {
        return rt.record;
      }
    }
    const existingDisk = await listHarnessRuns(project.id);
    const matched = existingDisk.find((r) => r.idempotencyKey === key);
    if (matched) return matched;
  }

  // Per-project concurrency mutex lock (prevents concurrent saveProject clobbering)
  const lockedRunId = activeProjectLocks.get(project.id);
  if (lockedRunId) {
    const lockedRt = activeRuns.get(lockedRunId);
    if (
      lockedRt &&
      (lockedRt.record.status === "running" ||
        lockedRt.record.status === "waiting_gate" ||
        lockedRt.record.status === "paused_budget")
    ) {
      throw new Error(
        `该项目已有进行中的 Harness 任务 (${lockedRunId})，请先完成、审批或取消后再启动新任务`
      );
    }
    activeProjectLocks.delete(project.id);
  }

  const recipe = mergeRecipe(req.recipe);
  const settings = req.settings ?? DEFAULT_SETTINGS;
  const normalizedEpIds = resolveTargetEpisodeIds(project, req);

  const runId = `hrun_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();

  const record: HarnessRunRecord = {
    runId,
    projectId: project.id,
    projectName: project.name,
    idempotencyKey: req.idempotencyKey?.trim() || undefined,
    episodeIds: normalizedEpIds,
    currentEpisodeIndex: 0,
    currentEpisodeId: normalizedEpIds[0],
    currentIteration: 1,
    status: "running",
    recipe,
    spentCny: 0,
    spentUsd: 0,
    pendingGate: null,
    latestEval: null,
    evalHistory: [],
    checkpointIds: [],
    deliverables: [],
    failedEpisodes: [],
    telemetry: createEmptyTelemetry(),
    resumedCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  const runtime: ActiveHarnessRuntime = {
    record,
    listeners: new Set(),
    cancelled: false,
    abortController: new AbortController(),
    comfyServerUrl:
      settings.mode === "live" && settings.comfyui?.serverUrl
        ? settings.comfyui.serverUrl
        : undefined,
    waiter: null,
  };
  activeRuns.set(runId, runtime);
  activeProjectLocks.set(project.id, runId);
  await persistRunRecord(record);

  launchHarnessLoop({
    runtime,
    settings,
    startEpisodeIndex: 0,
    isResume: false,
  });

  return record;
}

/**
 * Durable crash-recovery & post-restart resume:
 * reloads a persisted run from disk, skips already-delivered episodes, and resumes execution.
 */
export async function resumeHarnessRun(
  runId: string,
  opts?: {
    settings?: RuntimeSettings;
    initialGateResolution?: GateResolution;
  }
): Promise<HarnessRunRecord> {
  const existingLive = activeRuns.get(runId);
  if (existingLive && existingLive.record.status === "running") {
    return existingLive.record;
  }

  const disk = await getHarnessRunRecord(runId);
  if (!disk) {
    throw new Error(`未找到可恢复的 Harness 任务 (${runId})`);
  }
  if (disk.status === "completed") {
    return disk;
  }

  // Acquire project lock
  const lockedRunId = activeProjectLocks.get(disk.projectId);
  if (lockedRunId && lockedRunId !== runId) {
    const lockedRt = activeRuns.get(lockedRunId);
    if (
      lockedRt &&
      (lockedRt.record.status === "running" ||
        lockedRt.record.status === "waiting_gate" ||
        lockedRt.record.status === "paused_budget")
    ) {
      throw new Error(`该项目正被任务 ${lockedRunId} 占用，无法恢复 ${runId}`);
    }
  }

  const settings = opts?.settings ?? DEFAULT_SETTINGS;
  let effectiveInitRes = opts?.initialGateResolution;
  if (
    effectiveInitRes?.decision === "increase_budget" &&
    effectiveInitRes.extraBudgetCny
  ) {
    disk.recipe.budget.maxCostCny = Number(
      (disk.recipe.budget.maxCostCny + effectiveInitRes.extraBudgetCny).toFixed(2)
    );
    disk.recipe.budget.maxCostUsd = Number(
      (
        disk.recipe.budget.maxCostUsd +
        effectiveInitRes.extraBudgetCny * 0.25
      ).toFixed(2)
    );
    disk.budgetPauseReason = undefined;
    effectiveInitRes = undefined;
  }

  disk.status = "running";
  disk.error = undefined;
  disk.pendingGate = null;
  disk.resumedCount = (disk.resumedCount ?? 0) + 1;
  disk.telemetry = disk.telemetry ?? createEmptyTelemetry();

  const runtime: ActiveHarnessRuntime = {
    record: disk,
    listeners: new Set(),
    cancelled: false,
    abortController: new AbortController(),
    comfyServerUrl:
      settings.mode === "live" && settings.comfyui?.serverUrl
        ? settings.comfyui.serverUrl
        : undefined,
    waiter: null,
  };
  activeRuns.set(runId, runtime);
  activeProjectLocks.set(disk.projectId, runId);
  await persistRunRecord(disk);

  const deliveredIds = new Set(disk.deliverables.map((d) => d.episodeId));
  let startIdx = disk.episodeIds.findIndex((id) => !deliveredIds.has(id));
  if (startIdx < 0) startIdx = Math.max(0, disk.currentEpisodeIndex);

  launchHarnessLoop({
    runtime,
    settings,
    startEpisodeIndex: startIdx,
    initialGateResolution: effectiveInitRes,
    isResume: true,
  });

  return disk;
}

export async function resolveHarnessGate(
  runId: string,
  resolution: GateResolution,
  settings?: RuntimeSettings
): Promise<HarnessRunRecord> {
  const runtime = activeRuns.get(runId);
  if (!runtime) {
    // Durable post-restart gate survival!
    const existing = await getHarnessRunRecord(runId);
    if (!existing) {
      throw new Error(`未找到 Harness 任务 (${runId})`);
    }
    if (resolution.decision === "cancel") {
      existing.status = "cancelled";
      existing.pendingGate = null;
      existing.budgetPauseReason = undefined;
      await persistRunRecord(existing);
      return existing;
    }
    if (
      existing.status === "waiting_gate" ||
      existing.status === "paused_budget" ||
      existing.status === "running" ||
      existing.status === "failed"
    ) {
      return resumeHarnessRun(runId, {
        settings,
        initialGateResolution: resolution,
      });
    }
    throw new Error(`该任务当前状态为 ${existing.status}，无法执行门禁审批`);
  }

  if (resolution.decision === "cancel") {
    runtime.cancelled = true;
    if (!runtime.abortController.signal.aborted) {
      runtime.abortController.abort("manual_cancel");
    }
    if (runtime.comfyServerUrl) {
      const base = runtime.comfyServerUrl.replace(/\/$/, "");
      void fetch(`${base}/interrupt`, {
        method: "POST",
        signal: AbortSignal.timeout(2000),
      }).catch(() => {});
    }
  }

  if (runtime.waiter) {
    runtime.waiter(resolution);
  } else if (resolution.decision === "cancel") {
    runtime.record.status = "cancelled";
    await persistRunRecord(runtime.record);
  }

  return runtime.record;
}

export async function subscribeToHarnessRun(
  runId: string,
  listener: HarnessListener
): Promise<() => void> {
  const runtime = activeRuns.get(runId);
  if (runtime) {
    listener({ type: "state", record: structuredClone(runtime.record) });
    if (
      runtime.record.status === "completed" ||
      runtime.record.status === "failed" ||
      runtime.record.status === "cancelled"
    ) {
      return () => {};
    }
    runtime.listeners.add(listener);
    return () => {
      runtime.listeners.delete(listener);
    };
  }

  const disk = await getHarnessRunRecord(runId);
  if (disk) {
    listener({ type: "state", record: disk });
  }
  return () => {};
}

/** Test-only helper to simulate a server restart wiping in-memory run maps while preserving disk state */
export function __simulateProcessRestartForTest(runId?: string): void {
  if (runId) {
    const rt = activeRuns.get(runId);
    if (rt) {
      if (activeProjectLocks.get(rt.record.projectId) === runId) {
        activeProjectLocks.delete(rt.record.projectId);
      }
      activeRuns.delete(runId);
    }
  } else {
    activeRuns.clear();
    activeProjectLocks.clear();
  }
}
