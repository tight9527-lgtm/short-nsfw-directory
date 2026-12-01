import fs from "fs/promises";
import path from "path";
import type {
  CharacterAsset,
  ExecutionSSEEvent,
  ExecutionScope,
  PropAsset,
  RuntimeSettings,
  SceneAsset,
  WorkflowEdge,
  WorkflowJobRecord,
  WorkflowNode,
  WorkflowNodeData,
  WorldContextBible,
} from "@/types/workflow";
import { executeWorkflowDAG } from "./executor";
import { loadProject, saveProject } from "@/lib/storage/projects";

const JOBS_DIR = path.join(process.cwd(), "data", "jobs");

type JobListener = (event: ExecutionSSEEvent) => void;

interface ActiveJobRuntime {
  record: WorkflowJobRecord;
  listeners: Set<JobListener>;
  workingNodes: Map<string, WorkflowNode>;
  abortController: AbortController;
  comfyServerUrl?: string;
  cancelFlush?: () => Promise<void>;
}

const globalForJobs = globalThis as unknown as {
  __dramaflowActiveJobs?: Map<string, ActiveJobRuntime>;
};

const activeJobs: Map<string, ActiveJobRuntime> =
  globalForJobs.__dramaflowActiveJobs ?? new Map<string, ActiveJobRuntime>();
globalForJobs.__dramaflowActiveJobs = activeJobs;

async function persistJobRecord(record: WorkflowJobRecord): Promise<void> {
  await fs.mkdir(JOBS_DIR, { recursive: true });
  const safeId = record.jobId.replace(/[^a-zA-Z0-9_-]/g, "");
  const filePath = path.join(JOBS_DIR, `${safeId}.json`);
  const tmpPath = `${filePath}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(record, null, 2), "utf-8");
  await fs.rename(tmpPath, filePath);
}

/**
 * Merges updated node outputs/statuses/logs from a durable background job directly back into
 * the persisted project JSON so closing/refreshing the tab NEVER loses completed nodes.
 */
async function flushJobNodesToProject(params: {
  projectId: string;
  episodeId: string;
  workingNodes: Map<string, WorkflowNode>;
}): Promise<void> {
  try {
    const proj = await loadProject(params.projectId);
    const mergeNodeList = (list: WorkflowNode[]): WorkflowNode[] =>
      list.map((n) => {
        const updated = params.workingNodes.get(n.id);
        if (!updated) return n;
        return {
          ...n,
          data: {
            ...n.data,
            status: updated.data.status,
            progress: updated.data.progress,
            stepInfo: updated.data.stepInfo,
            contentHash: updated.data.contentHash ?? n.data.contentHash,
            output: updated.data.output ?? n.data.output,
            error: updated.data.error,
            logs: updated.data.logs ?? n.data.logs,
          } as WorkflowNodeData,
        };
      });

    let touched = false;
    if (proj.episodes && proj.episodes.length > 0) {
      proj.episodes = proj.episodes.map((ep) => {
        if (ep.id !== params.episodeId) return ep;
        touched = true;
        return {
          ...ep,
          nodes: mergeNodeList(ep.nodes),
          updatedAt: new Date().toISOString(),
        };
      });
      if (proj.activeEpisodeId === params.episodeId || !proj.activeEpisodeId) {
        const activeEp =
          proj.episodes.find((ep) => ep.id === params.episodeId) ??
          proj.episodes[0];
        if (activeEp) {
          proj.nodes = activeEp.nodes;
        }
      }
    }
    if (!touched) {
      proj.nodes = mergeNodeList(proj.nodes);
    }

    // Persist generated non-SVG character master portraits back into proj.assets[].referenceImages[0]
    // so Episode 2+, single-node re-runs, and Asset Vault lock onto the same character face permanently.
    if (Array.isArray(proj.assets) && proj.assets.length > 0) {
      const completedPortraits = new Map<string, string>();
      for (const updated of params.workingNodes.values()) {
        if (updated.data.nodeType !== "character") continue;
        const img = updated.data.output?.imageUrl;
        if (!img || /\.svg($|\?)/i.test(img)) continue;
        if (updated.data.assetId) {
          completedPortraits.set(updated.data.assetId, img);
        }
        if (updated.data.alias) {
          completedPortraits.set(`alias:${updated.data.alias.toLowerCase()}`, img);
        }
      }
      if (completedPortraits.size > 0) {
        proj.assets = proj.assets.map((asset) => {
          const matchedImg =
            completedPortraits.get(asset.id) ??
            completedPortraits.get(`alias:${asset.alias.toLowerCase()}`);
          if (!matchedImg) return asset;
          const rest = (asset.referenceImages ?? []).filter(
            (u) => Boolean(u) && u !== matchedImg && !/\.svg($|\?)/i.test(u)
          );
          return {
            ...asset,
            referenceImages: [matchedImg, ...rest],
          };
        });
      }
    }

    await saveProject(proj);
  } catch {
    // Non-fatal if project does not exist (e.g. ad-hoc API smoke test without saved project)
  }
}

/**
 * Reconciles orphaned "running" jobs found on disk after a server restart so they don't show
 * an eternal spinner in the UI.
 */
async function healOrphanedJobIfNeeded(
  rec: WorkflowJobRecord
): Promise<WorkflowJobRecord> {
  if (rec.status !== "running") return rec;
  if (activeJobs.has(rec.jobId)) return rec;

  const updatedMs = Date.parse(rec.updatedAt || rec.createdAt || "");
  if (Number.isFinite(updatedMs) && Date.now() - updatedMs < 15_000) {
    return rec;
  }

  const healed: WorkflowJobRecord = {
    ...rec,
    status: "failed",
    updatedAt: new Date().toISOString(),
    error:
      rec.error ||
      "服务曾重启导致上次后台任务中断（已完成节点均已落盘缓存，点击重跑可快速断点续跑）",
  };
  await persistJobRecord(healed).catch(() => {});
  return healed;
}

export async function getJobRecord(
  jobId: string
): Promise<WorkflowJobRecord | null> {
  const active = activeJobs.get(jobId);
  if (active) return active.record;
  const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, "");
  try {
    const raw = await fs.readFile(path.join(JOBS_DIR, `${safeId}.json`), "utf-8");
    const parsed = JSON.parse(raw) as WorkflowJobRecord;
    return await healOrphanedJobIfNeeded(parsed);
  } catch {
    return null;
  }
}

export async function listRecentJobs(
  projectId?: string
): Promise<WorkflowJobRecord[]> {
  await fs.mkdir(JOBS_DIR, { recursive: true });
  const byId = new Map<string, WorkflowJobRecord>();

  // 1) Seed from live in-memory active jobs first (guaranteed real-time state!)
  for (const runtime of activeJobs.values()) {
    const rec = runtime.record;
    if (!projectId || rec.projectId === projectId) {
      byId.set(rec.jobId, {
        ...rec,
        events: rec.events.slice(-8),
      });
    }
  }

  // 2) Merge persisted jobs from disk
  const files = (await fs.readdir(JOBS_DIR)).filter((f) => f.endsWith(".json"));
  for (const file of files) {
    try {
      const raw = await fs.readFile(path.join(JOBS_DIR, file), "utf-8");
      const parsed = JSON.parse(raw) as WorkflowJobRecord;
      if (byId.has(parsed.jobId)) continue;
      if (!projectId || parsed.projectId === projectId) {
        const healed = await healOrphanedJobIfNeeded(parsed);
        byId.set(healed.jobId, {
          ...healed,
          events: healed.events.slice(-8),
        });
      }
    } catch {
      // ignore corrupt
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 25);
}

/**
 * Starts a durable background DAG job decoupled from the HTTP/SSE connection lifecycle.
 * Even if the browser tab disconnects, refreshes, or switches projects, the job continues
 * executing, persists incremental progress + node outputs to disk, and supports seamless reconnect.
 */
export function startBackgroundWorkflowJob(params: {
  projectId: string;
  episodeId: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  assets: CharacterAsset[];
  scenes: SceneAsset[];
  props?: PropAsset[];
  worldContext?: WorldContextBible | null;
  scope: ExecutionScope;
  targetNodeId?: string;
  forceRefresh?: boolean;
  settings: RuntimeSettings;
}): string {
  const jobId = `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();

  const workingNodes = new Map<string, WorkflowNode>(
    params.nodes.map((n) => [n.id, structuredClone(n)])
  );

  const record: WorkflowJobRecord = {
    jobId,
    projectId: params.projectId,
    episodeId: params.episodeId,
    scope: params.scope,
    mode: params.settings.mode,
    status: "running",
    createdAt: now,
    updatedAt: now,
    totalNodes:
      params.scope === "single" ? 1 : Math.max(1, params.nodes.length),
    completedNodes: 0,
    failedNodes: 0,
    currentProgress: 0,
    events: [],
  };

  const abortController = new AbortController();
  const runtime: ActiveJobRuntime = {
    record,
    listeners: new Set(),
    workingNodes,
    abortController,
    comfyServerUrl:
      params.settings.mode === "live" && params.settings.comfyui?.serverUrl
        ? params.settings.comfyui.serverUrl
        : undefined,
  };
  activeJobs.set(jobId, runtime);

  const completedNodeIds = new Set<string>();
  const failedNodeIds = new Set<string>();
  let persistTimer: ReturnType<typeof setTimeout> | null = null;
  let dirtyProjectNodes = false;

  const scheduleIncrementalPersist = (includeProjectFlush: boolean) => {
    if (includeProjectFlush) dirtyProjectNodes = true;
    if (persistTimer) return;
    persistTimer = setTimeout(() => {
      persistTimer = null;
      const shouldFlushProject = dirtyProjectNodes;
      dirtyProjectNodes = false;
      void persistJobRecord(record).catch(() => {});
      if (shouldFlushProject) {
        void flushJobNodesToProject({
          projectId: params.projectId,
          episodeId: params.episodeId,
          workingNodes,
        });
      }
    }, 650);
  };

  const emit = (ev: ExecutionSSEEvent) => {
    // Once manually cancelled, suppress any stale in-flight progress events
    if (abortController.signal.aborted && ev.type !== "run:error") {
      return;
    }
    const tagged: ExecutionSSEEvent = { ...ev, jobId };

    // Keep replayable event log compact while preserving full logs/outputs/states
    if (tagged.type !== "node:progress") {
      record.events.push(tagged);
    }
    record.updatedAt = new Date().toISOString();

    const targetNode = tagged.nodeId ? workingNodes.get(tagged.nodeId) : undefined;

    if (tagged.type === "node:queued" && tagged.nodeId) {
      record.activeNodeId = tagged.nodeId;
      record.activeNodeLabel =
        tagged.nodeLabel ?? targetNode?.data.label ?? tagged.nodeId;
      record.currentProgress = 8;
      record.stepInfo = undefined;
      if (targetNode) {
        targetNode.data.status = "queued";
        targetNode.data.progress = 8;
        targetNode.data.error = undefined;
        targetNode.data.logs = [];
      }
      scheduleIncrementalPersist(false);
    } else if (tagged.type === "node:progress" && tagged.nodeId) {
      record.activeNodeId = tagged.nodeId;
      record.activeNodeLabel =
        tagged.nodeLabel ?? targetNode?.data.label ?? tagged.nodeId;
      record.currentProgress = tagged.progress ?? 50;
      record.stepInfo = tagged.stepProgress
        ? `Step ${tagged.stepProgress.current}/${tagged.stepProgress.max}`
        : undefined;
      if (targetNode) {
        targetNode.data.status = "running";
        targetNode.data.progress = tagged.progress ?? 50;
        targetNode.data.stepInfo = record.stepInfo;
      }
    } else if (tagged.type === "node:log" && tagged.nodeId && tagged.log) {
      if (targetNode) {
        const prev = Array.isArray(targetNode.data.logs)
          ? targetNode.data.logs
          : [];
        targetNode.data.logs = [...prev.slice(-39), tagged.log];
      }
      scheduleIncrementalPersist(false);
    } else if (tagged.type === "node:patched" && tagged.nodeId && tagged.patch) {
      if (targetNode) {
        targetNode.data = {
          ...targetNode.data,
          ...tagged.patch,
        } as WorkflowNodeData;
      }
      scheduleIncrementalPersist(true);
    } else if (
      (tagged.type === "node:succeeded" || tagged.type === "node:cached") &&
      tagged.nodeId
    ) {
      completedNodeIds.add(tagged.nodeId);
      record.completedNodes = completedNodeIds.size;
      if (targetNode) {
        targetNode.data.status =
          tagged.type === "node:cached" ? "cached" : "succeeded";
        targetNode.data.progress = 100;
        targetNode.data.contentHash = tagged.contentHash;
        targetNode.data.output = tagged.output;
        targetNode.data.error = undefined;
        targetNode.data.stepInfo = undefined;
      }
      scheduleIncrementalPersist(true);
    } else if (tagged.type === "node:failed" && tagged.nodeId) {
      failedNodeIds.add(tagged.nodeId);
      record.failedNodes = failedNodeIds.size;
      if (targetNode) {
        targetNode.data.status = "failed";
        targetNode.data.progress = 0;
        targetNode.data.error = tagged.error;
        targetNode.data.stepInfo = undefined;
      }
      scheduleIncrementalPersist(true);
    } else if (tagged.type === "run:complete") {
      record.status = "completed";
      record.stats = tagged.stats;
      record.currentProgress = 100;
      record.activeNodeId = undefined;
      record.activeNodeLabel = undefined;
      record.stepInfo = undefined;
    } else if (tagged.type === "run:error") {
      record.status = "failed";
      record.error = tagged.error;
      record.activeNodeId = undefined;
      record.activeNodeLabel = undefined;
      record.stepInfo = undefined;
    }

    for (const listener of runtime.listeners) {
      try {
        listener(tagged);
      } catch {
        // ignore listener failure
      }
    }
  };

  runtime.cancelFlush = async () => {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    for (const node of workingNodes.values()) {
      if (node.data.status === "running" || node.data.status === "queued") {
        node.data.status = "idle";
        node.data.progress = 0;
        node.data.stepInfo = undefined;
      }
    }
    emit({
      type: "run:error",
      error: "用户已手动中断任务（已完成节点已自动保存，支持断点续跑）",
    });
    await Promise.all([
      persistJobRecord(record).catch(() => {}),
      flushJobNodesToProject({
        projectId: params.projectId,
        episodeId: params.episodeId,
        workingNodes,
      }),
    ]);
  };

  // Fire-and-forget durable execution
  void (async () => {
    await persistJobRecord(record).catch(() => {});
    try {
      await executeWorkflowDAG({
        nodes: params.nodes,
        edges: params.edges,
        assets: params.assets,
        scenes: params.scenes,
        props: params.props ?? [],
        worldContext: params.worldContext ?? null,
        scope: params.scope,
        targetNodeId: params.targetNodeId,
        forceRefresh: params.forceRefresh,
        settings: params.settings,
        signal: abortController.signal,
        onEvent: emit,
      });
    } catch (err) {
      if (!abortController.signal.aborted) {
        emit({
          type: "run:error",
          error: err instanceof Error ? err.message : String(err),
        });
      }
    } finally {
      if (persistTimer) {
        clearTimeout(persistTimer);
        persistTimer = null;
      }
      if (record.status === "running") {
        record.status = abortController.signal.aborted ? "failed" : "completed";
      }
      await Promise.all([
        persistJobRecord(record).catch(() => {}),
        flushJobNodesToProject({
          projectId: params.projectId,
          episodeId: params.episodeId,
          workingNodes,
        }),
      ]);
      // Keep in active memory for 2 minutes for late re-subscribers, then evict (disk stays durable)
      setTimeout(() => activeJobs.delete(jobId), 120_000);
    }
  })();

  return jobId;
}

/**
 * Manually cancels an active background DAG job, immediately aborts downstream scheduling,
 * sends best-effort `/interrupt` to ComfyUI if running in Live GPU mode, and persists state.
 */
export async function cancelBackgroundWorkflowJob(
  jobId: string
): Promise<{ cancelled: boolean; record: WorkflowJobRecord | null }> {
  const runtime = activeJobs.get(jobId);
  if (!runtime) {
    const existing = await getJobRecord(jobId);
    if (existing && existing.status === "running") {
      const updated: WorkflowJobRecord = {
        ...existing,
        status: "failed",
        updatedAt: new Date().toISOString(),
        error: "用户已手动中断任务（已完成节点已自动保存，支持断点续跑）",
      };
      await persistJobRecord(updated).catch(() => {});
      return { cancelled: true, record: updated };
    }
    return { cancelled: false, record: existing };
  }

  if (!runtime.abortController.signal.aborted) {
    runtime.abortController.abort("manual_cancel");
  }

  // Best-effort interrupt active ComfyUI GPU execution if live
  if (runtime.comfyServerUrl) {
    const base = runtime.comfyServerUrl.replace(/\/$/, "");
    void fetch(`${base}/interrupt`, {
      method: "POST",
      signal: AbortSignal.timeout(2000),
    }).catch(() => {});
  }

  if (runtime.cancelFlush) {
    await runtime.cancelFlush();
  }

  return { cancelled: true, record: runtime.record };
}

/**
 * Subscribe to a running or completed durable job: replays all persisted events + current
 * live active node progress first, then streams real-time updates until completion.
 */
export async function subscribeToJob(
  jobId: string,
  onEvent: JobListener
): Promise<() => void> {
  const active = activeJobs.get(jobId);
  if (active) {
    for (const pastEv of active.record.events) {
      onEvent(pastEv);
    }
    // Replay current in-flight node progress snapshot so UI immediately shows spinning node!
    if (active.record.status === "running" && active.record.activeNodeId) {
      onEvent({
        type: "node:progress",
        jobId,
        nodeId: active.record.activeNodeId,
        nodeLabel: active.record.activeNodeLabel,
        progress: active.record.currentProgress ?? 35,
      });
    }
    if (active.record.status !== "running") {
      return () => {};
    }
    active.listeners.add(onEvent);
    return () => {
      active.listeners.delete(onEvent);
    };
  }

  const diskRecord = await getJobRecord(jobId);
  if (diskRecord) {
    for (const ev of diskRecord.events) {
      onEvent(ev);
    }
    // Guarantee terminal event for replayed disk jobs so SSE stream closes cleanly
    const hasTerminal = diskRecord.events.some(
      (e) => e.type === "run:complete" || e.type === "run:error"
    );
    if (!hasTerminal) {
      if (diskRecord.status === "failed") {
        onEvent({
          type: "run:error",
          jobId,
          error: diskRecord.error || "任务已结束",
        });
      } else {
        onEvent({
          type: "run:complete",
          jobId,
          stats: diskRecord.stats ?? {
            executed: diskRecord.completedNodes ?? 0,
            cached: 0,
            failed: diskRecord.failedNodes ?? 0,
            durationMs: 0,
          },
        });
      }
    }
  } else {
    onEvent({
      type: "run:error",
      jobId,
      error: `未找到后台任务 (${jobId})`,
    });
  }
  return () => {};
}
