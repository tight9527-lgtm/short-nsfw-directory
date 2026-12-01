import type { DramaProject, RuntimeSettings } from "./workflow";
import type { ColorGradePresetId } from "@/lib/export/colorGrading";

export type ModelTier = "draft" | "hero";

export type HarnessGateType = "bible_script" | "keyframe_lock" | "final_master";

export interface HarnessBudgetPolicy {
  /** Hard cap on LightCC RTX 4090 estimated CNY spend per run */
  maxCostCny: number;
  /** Hard cap on RunPod RTX 4090 estimated USD spend per run */
  maxCostUsd: number;
  /** Maximum automatic seed/prompt retries per shot */
  maxRetriesPerShot: number;
  /** Maximum closed-loop Execute -> Eval -> Auto-Patch iterations per episode */
  maxIterations: number;
}

export interface HarnessRecipe {
  id: string;
  name: string;
  genre: string;
  tier: ModelTier;
  passScore: number;
  budget: HarnessBudgetPolicy;
  gates: HarnessGateType[];
  enableLipSync: boolean;
  enableUpscale: boolean;
  autoExportMp4: boolean;
  autoExportJianyingZip: boolean;
  /** Optional master director style override for the entire Harness run */
  directorStyleId?: string;
  /** Target aspect ratio (defaults to project timeline aspect ratio) */
  aspectRatio?: "9:16" | "16:9";
  /** FFmpeg cinema color grade preset (defaults to "director_auto") */
  colorGrade?: ColorGradePresetId;
  /** Fault isolation: continue producing remaining episodes if one episode errors */
  continueOnEpisodeError?: boolean;
  /** Automatically escalate stubborn failing shots from Draft to Hero tier on retry >= 2 */
  autoEscalateToHero?: boolean;
  /** Anti-regression Best-of-N: rollback to the highest-scoring iteration snapshot before export */
  antiRegressionRollback?: boolean;
}

export type EvalPatchAction =
  | "bump_seed"
  | "reinforce_prompt"
  | "clamp_duration"
  | "switch_hero";

export interface EvalActionablePatch {
  nodeId: string;
  nodeLabel: string;
  action: EvalPatchAction;
  reason: string;
  suggestedValue?: string | number;
}

export interface ShotTechnicalMetrics {
  videoUrl: string;
  width: number;
  height: number;
  fps: number;
  videoDurationSec: number;
  audioDurationSec: number | null;
  durationDeltaSec: number | null;
  hasAudioStream: boolean;
  blackFrameRatio: number;
  /** Ratio of frozen/static video duration detected by FFmpeg freezedetect (0..1) */
  freezeFrameRatio?: number;
  /** Mean audio loudness in dB detected by FFmpeg volumedetect */
  meanVolumeDb?: number | null;
  /** True if dialogue exists yet audio track is effectively silent (mean < -58 dB) */
  isSilentAudio?: boolean;
  dialogueLength: number;
  ffprobeVerified: boolean;
}

export interface ShotEvalResult {
  shotIndex: number;
  nodeId: string;
  i2vNodeId?: string;
  t2iNodeId?: string;
  title: string;
  technicalScore: number;
  consistencyScore: number;
  pacingScore: number;
  overallScore: number;
  passed: boolean;
  matchedCharacterAliases: string[];
  matchedSceneAliases: string[];
  worldContextInjected: boolean;
  metrics: ShotTechnicalMetrics | null;
  issues: string[];
  notes: string;
}

export interface EpisodeEvalReport {
  projectId: string;
  episodeId: string;
  episodeCode: string;
  evaluatedAt: string;
  mode: "sandbox" | "live";
  passScore: number;
  technicalScore: number;
  consistencyScore: number;
  pacingScore: number;
  overallScore: number;
  passed: boolean;
  shotCount: number;
  passedShots: number;
  failedShots: number;
  shots: ShotEvalResult[];
  actionablePatches: EvalActionablePatch[];
  summary: string;
}

export interface EpisodeMemoryState {
  episodeId: string;
  episodeCode: string;
  title: string;
  endingHook: string;
  endingLastFrameUrl?: string;
  characterStatuses: Array<{
    alias: string;
    status: string;
  }>;
  activeLocations: string[];
  updatedAt: string;
}

export interface ProjectCheckpoint {
  checkpointId: string;
  projectId: string;
  episodeId: string;
  tag: string;
  note: string;
  createdAt: string;
  nodeCount: number;
  assetCount: number;
  snapshot: DramaProject;
}

export interface ProjectCheckpointSummary {
  checkpointId: string;
  projectId: string;
  episodeId: string;
  tag: string;
  note: string;
  createdAt: string;
  nodeCount: number;
  assetCount: number;
}

export interface CheckpointDiffItem {
  scope: "node" | "character" | "scene" | "worldContext";
  targetId: string;
  label: string;
  field: string;
  before: string;
  after: string;
}

export interface CheckpointDiff {
  fromCheckpointId: string;
  toCheckpointId: string;
  fromTag: string;
  toTag: string;
  addedNodes: string[];
  removedNodes: string[];
  changes: CheckpointDiffItem[];
}

export type HarnessRunStatus =
  | "running"
  | "waiting_gate"
  | "paused_budget"
  | "completed"
  | "failed"
  | "cancelled";

export interface HarnessPendingGate {
  gate: HarnessGateType;
  episodeId: string;
  episodeCode: string;
  iteration: number;
  title: string;
  description: string;
  evalScore?: number;
  requestedAt: string;
}

export interface HarnessDeliverable {
  episodeId: string;
  episodeCode: string;
  mp4Url?: string;
  totalDurationSec?: number;
  aspectRatio?: "9:16" | "16:9";
  colorGradeApplied?: string;
  evalScore: number;
  evalPassed: boolean;
  iterationsUsed: number;
  rolledBackToBest?: boolean;
}

export interface HarnessFailedEpisode {
  episodeId: string;
  episodeCode: string;
  error: string;
  failedAt: string;
  attempts: number;
}

export interface HarnessRunTelemetry {
  totalExecutionMs: number;
  stageTimingsMs: Record<string, number>;
  nodesExecuted: number;
  nodesCached: number;
  nodesFailed: number;
  cacheHitRatePct: number;
  estimatedSavedCny: number;
  rollbacksTriggered: number;
  heroEscalationsTriggered: number;
}

export interface HarnessDryRunEpisodePlan {
  episodeId: string;
  code: string;
  title: string;
  materialized: boolean;
  dirtyNodes: number;
  cachedNodes: number;
  estCostCny: number;
  missingBibleMentions: number;
}

export interface HarnessDryRunReport {
  projectId: string;
  projectName: string;
  totalEpisodes: number;
  materializedEpisodes: number;
  plannedEpisodes: number;
  estimatedDirtyNodes: number;
  estimatedCachedNodes: number;
  estimatedCostCny: number;
  estimatedCostUsd: number;
  estimatedDurationSec: number;
  budgetCapCny: number;
  withinBudget: boolean;
  aspectRatio: "9:16" | "16:9";
  directorStyleName: string;
  colorGradeLabel: string;
  warnings: string[];
  episodeBreakdown: HarnessDryRunEpisodePlan[];
}

export interface HarnessRunComparison {
  runA: {
    runId: string;
    status: HarnessRunStatus;
    tier: ModelTier;
    directorStyleId?: string;
    colorGrade?: string;
    avgEvalScore: number;
    spentCny: number;
    totalExecutionMs: number;
    cacheHitRatePct: number;
    deliverableCount: number;
  };
  runB: {
    runId: string;
    status: HarnessRunStatus;
    tier: ModelTier;
    directorStyleId?: string;
    colorGrade?: string;
    avgEvalScore: number;
    spentCny: number;
    totalExecutionMs: number;
    cacheHitRatePct: number;
    deliverableCount: number;
  };
  scoreDelta: number;
  costDeltaCny: number;
  durationDeltaMs: number;
  cacheHitDeltaPct: number;
  winnerRunId: string;
  summary: string;
}

export interface HarnessTraceEvent {
  timestamp: string;
  runId: string;
  episodeId?: string;
  episodeCode?: string;
  iteration?: number;
  stage:
    | "init"
    | "resume"
    | "checkpoint"
    | "rollback"
    | "tier_route"
    | "budget_check"
    | "gate_wait"
    | "gate_resolved"
    | "dag_exec"
    | "eval"
    | "auto_patch"
    | "memory_handoff"
    | "export"
    | "complete"
    | "error";
  level: "info" | "success" | "warn" | "error";
  message: string;
  data?: Record<string, unknown>;
}

export interface HarnessRunRecord {
  runId: string;
  projectId: string;
  projectName: string;
  idempotencyKey?: string;
  episodeIds: string[];
  currentEpisodeIndex: number;
  currentEpisodeId: string;
  currentIteration: number;
  status: HarnessRunStatus;
  recipe: HarnessRecipe;
  spentCny: number;
  spentUsd: number;
  pendingGate: HarnessPendingGate | null;
  budgetPauseReason?: string;
  latestEval: EpisodeEvalReport | null;
  evalHistory: EpisodeEvalReport[];
  checkpointIds: string[];
  deliverables: HarnessDeliverable[];
  failedEpisodes?: HarnessFailedEpisode[];
  telemetry?: HarnessRunTelemetry;
  resumedCount?: number;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StartHarnessRunRequest {
  projectId: string;
  /** Optional season ID (e.g. "season_01") to run an entire season */
  seasonId?: string;
  episodeIds?: string[] | "all";
  recipe?: Partial<HarnessRecipe>;
  settings?: RuntimeSettings;
  /** Optional caller idempotency key to prevent duplicate launches on retry */
  idempotencyKey?: string;
  /** Zero-cost static pre-flight check without executing any DAG nodes */
  dryRun?: boolean;
}

export const DEFAULT_HARNESS_RECIPE: HarnessRecipe = {
  id: "recipe_short_drama_default",
  name: "短剧工业化闭环默认配方",
  genre: "都市悬疑情感微短剧",
  tier: "draft",
  passScore: 82,
  budget: {
    maxCostCny: 3.0,
    maxCostUsd: 0.6,
    maxRetriesPerShot: 3,
    maxIterations: 3,
  },
  gates: [],
  enableLipSync: true,
  enableUpscale: false,
  autoExportMp4: true,
  autoExportJianyingZip: false,
  colorGrade: "director_auto",
  continueOnEpisodeError: true,
  autoEscalateToHero: true,
  antiRegressionRollback: true,
};
