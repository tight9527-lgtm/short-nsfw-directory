import fs from "fs/promises";
import path from "path";
import type {
  AgentStageTrace,
  CharacterAsset,
  DramaProject,
  ExecutionSSEEvent,
  MultiAgentPipelineConfig,
  OneClickProductionRecord,
  RuntimeSettings,
  TimelineClip,
  TTSNodeData,
  WorkflowEdge,
  WorkflowNode,
} from "@/types/workflow";
import { indexFullBook } from "@/lib/agent/bookIndexer";
import { adaptNovelToProject } from "@/lib/agent/novelAdapter";
import {
  createInitialAgentTraces,
  normalizePipelineConfig,
} from "@/lib/agent/pipeline/types";
import { loadProject, saveProject } from "@/lib/storage/projects";
import {
  cancelBackgroundWorkflowJob,
  startBackgroundWorkflowJob,
  subscribeToJob,
} from "@/lib/engine/jobManager";
import { renderTimelineToMp4, type ExportTransition } from "@/lib/export/ffmpeg";

const PRODUCTIONS_DIR = path.join(process.cwd(), "data", "productions");

interface ActiveProductionRuntime {
  record: OneClickProductionRecord;
  abortController: AbortController;
}

const globalForProductions = globalThis as unknown as {
  __dramaflowProductions?: Map<string, ActiveProductionRuntime>;
};

const activeProductions: Map<string, ActiveProductionRuntime> =
  globalForProductions.__dramaflowProductions ?? new Map();
globalForProductions.__dramaflowProductions = activeProductions;

async function persistProductionRecord(
  record: OneClickProductionRecord
): Promise<void> {
  await fs.mkdir(PRODUCTIONS_DIR, { recursive: true });
  const safeId = record.productionId.replace(/[^a-zA-Z0-9_-]/g, "");
  const filePath = path.join(PRODUCTIONS_DIR, `${safeId}.json`);
  const tmpPath = `${filePath}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(record, null, 2), "utf-8");
  await fs.rename(tmpPath, filePath);
}

async function healOrphanedProductionIfNeeded(
  rec: OneClickProductionRecord
): Promise<OneClickProductionRecord> {
  if (rec.status !== "running") return rec;
  if (activeProductions.has(rec.productionId)) return rec;

  const updatedMs = Date.parse(rec.updatedAt || rec.createdAt || "");
  if (Number.isFinite(updatedMs) && Date.now() - updatedMs < 15_000) {
    return rec;
  }

  const healed: OneClickProductionRecord = {
    ...rec,
    status: "failed",
    stage: "failed",
    updatedAt: new Date().toISOString(),
    error:
      rec.error ||
      "服务曾重启导致一键成片任务中断（已完成的项目与节点已保留，可继续运行或重新导出）",
    stageMessage: "⚠️ 服务曾重启，任务已暂停（已完成内容已自动保留）",
  };
  await persistProductionRecord(healed).catch(() => {});
  return healed;
}

function extractTimelineClipsFromGraph(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): TimelineClip[] {
  const timelineNode = nodes.find((n) => n.type === "timeline");
  if (!timelineNode) return [];

  const incomingSources = edges
    .filter((e) => e.target === timelineNode.id)
    .map((e) => nodes.find((n) => n.id === e.source))
    .filter((n): n is WorkflowNode => Boolean(n));

  const clips: TimelineClip[] = [];

  for (const src of incomingSources) {
    if (!src.data.output?.videoUrl) continue;
    if (src.data.branchGroupId && src.data.isWinner === false) continue;

    let shotIndex = 99;
    let dialogue = "";
    let audioUrl = src.data.output.audioUrl;

    const findI2V = (node: WorkflowNode, depth = 0): WorkflowNode | undefined => {
      if (node.type === "i2v") return node;
      if (depth > 4) return undefined;
      const upstreamNodes = edges
        .filter((e) => e.target === node.id)
        .map((e) => nodes.find((n) => n.id === e.source))
        .filter((n): n is WorkflowNode => Boolean(n));
      for (const up of upstreamNodes) {
        const found = findI2V(up, depth + 1);
        if (found) return found;
      }
      return undefined;
    };

    const i2vNode = findI2V(src);
    if (i2vNode && i2vNode.data.nodeType === "i2v") {
      shotIndex = i2vNode.data.shotIndex || 1;
      const ttsNode = edges
        .filter((e) => e.target === i2vNode.id)
        .map((e) => nodes.find((n) => n.id === e.source))
        .find((n) => n?.type === "tts");
      if (ttsNode && ttsNode.data.nodeType === "tts") {
        dialogue = (ttsNode.data as TTSNodeData).dialogue;
        audioUrl = audioUrl ?? ttsNode.data.output?.audioUrl;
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
      durationSec: src.data.output.durationSec ?? 6,
      isWinner: src.data.isWinner ?? true,
    });
  }

  return clips.sort((a, b) => a.shotIndex - b.shotIndex);
}

export interface StartOneClickProductionParams {
  title?: string;
  novelText?: string;
  fileBuffer?: Buffer;
  filename?: string;
  genre: string;
  directorStyleId?: string;
  targetEpisodeDurationSec?: number;
  episodeCount?: number;
  shotsPerEpisode?: number;
  maxMaterializedEpisodes?: number;
  aspectRatio: "9:16" | "16:9";
  enableLipSync: boolean;
  enableUpscale: boolean;
  autoProduceMp4: boolean;
  preferredCharacters?: CharacterAsset[];
  pipelineConfig?: Partial<MultiAgentPipelineConfig>;
  settings: RuntimeSettings;
}

/**
 * Starts a fully durable, server-side Multi-Agent One-Click Import-to-Film pipeline:
 * ① Index/Decode Book -> Multi-Agent 7-Stage Polishing Pipeline -> Save Project ->
 * ② Durable DAG Render -> ③ FFmpeg Master MP4 Export.
 * Decoupled from browser tab lifecycle: refreshing or switching projects NEVER interrupts it,
 * and re-entering the project immediately restores live per-agent & DAG progress.
 */
export function startOneClickProduction(
  params: StartOneClickProductionParams
): OneClickProductionRecord {
  const productionId = `prod_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const displayName =
    params.title?.trim() ||
    params.filename?.replace(/\.(txt|md|markdown)$/i, "") ||
    "小说一键成片任务";
  const targetDur = Math.max(
    15,
    Math.min(600, Math.round(params.targetEpisodeDurationSec ?? 60))
  );
  const normalizedPipeline = normalizePipelineConfig(params.pipelineConfig);
  const initialTraces: AgentStageTrace[] =
    createInitialAgentTraces(normalizedPipeline);

  const initialMsg = params.fileBuffer
    ? `① 正在索引长篇原著「${params.filename || displayName}」，随后启动 ${normalizedPipeline.enabledAgents.length} 工种多 Agent 流水线精修…`
    : `① 已启动 ${normalizedPipeline.enabledAgents.length} 工种多 Agent 剧本精修流水线（剧本 → 角色 → 场景 → 分镜 → 台词口型 → 提示词 → 制片终审）…`;

  const record: OneClickProductionRecord = {
    productionId,
    projectName: displayName,
    genre: params.genre,
    directorStyleId: params.directorStyleId,
    pipelineConfig: normalizedPipeline,
    agentTraces: initialTraces,
    status: "running",
    stage: params.fileBuffer ? "indexing" : "adapting",
    stageMessage: initialMsg,
    stageLogs: [{ timestamp: now, stage: "indexing", message: initialMsg }],
    progress: 6,
    createdAt: now,
    updatedAt: now,
  };

  const abortController = new AbortController();
  const runtime: ActiveProductionRuntime = { record, abortController };
  activeProductions.set(productionId, runtime);

  const pushStage = (
    stage: OneClickProductionRecord["stage"],
    message: string,
    progress: number
  ) => {
    if (abortController.signal.aborted && stage !== "cancelled") return;
    const ts = new Date().toISOString();
    record.stage = stage;
    record.stageMessage = message;
    record.progress = Math.min(100, Math.max(0, Math.round(progress)));
    record.updatedAt = ts;
    record.stageLogs = [
      ...record.stageLogs.slice(-24),
      { timestamp: ts, stage, message },
    ];
    void persistProductionRecord(record).catch(() => {});
  };

  const checkAborted = () => {
    if (abortController.signal.aborted) {
      throw new Error("__MANUAL_CANCEL__");
    }
  };

  void (async () => {
    await persistProductionRecord(record).catch(() => {});
    try {
      let bookIndex: Awaited<ReturnType<typeof indexFullBook>> | undefined;
      let novelText = params.novelText || "";

      // Stage 1A: Full-book indexing if file buffer uploaded
      if (params.fileBuffer && params.fileBuffer.byteLength >= 10) {
        bookIndex = await indexFullBook({
          buffer: params.fileBuffer,
          title: params.title,
          filename: params.filename,
          persist: true,
        });
        checkAborted();
        novelText = bookIndex.openingSample;
        pushStage(
          "adapting",
          `① 已完成全书分章索引（${bookIndex.totalChapters} 章 · ${(bookIndex.totalChars / 10000).toFixed(1)} 万字 · ${bookIndex.encoding}），启动 ${normalizedPipeline.enabledAgents.length} 工种多 Agent 流水线精修…`,
          12
        );
      }

      // Stage 1B: Composable Multi-Agent Polishing Pipeline + Project Creation
      const adapted = await adaptNovelToProject({
        title: params.title || bookIndex?.title,
        novelText,
        bookIndex,
        genre: params.genre,
        directorStyleId: params.directorStyleId,
        targetEpisodeDurationSec: targetDur,
        episodeCount: params.episodeCount,
        shotsPerEpisode: params.shotsPerEpisode,
        maxMaterializedEpisodes: params.maxMaterializedEpisodes,
        aspectRatio: params.aspectRatio,
        enableLipSync: params.enableLipSync,
        enableUpscale: params.enableUpscale,
        preferredCharacters: params.preferredCharacters,
        pipelineConfig: normalizedPipeline,
        signal: abortController.signal,
        onAgentTrace: (traces, active) => {
          if (abortController.signal.aborted) return;
          record.agentTraces = traces;
          const totalActive = Math.max(
            1,
            normalizedPipeline.enabledAgents.length
          );
          const doneAgents = traces.filter((t) => t.status === "completed").length;
          const pct = 12 + Math.round((doneAgents / totalActive) * 20);
          const msg = `① [${active.name}] ${active.summary ?? "精修处理中…"}`;
          if (active.status === "completed") {
            pushStage("adapting", msg, Math.min(31, pct));
          } else {
            record.stageMessage = msg;
            record.progress = Math.max(record.progress, Math.min(30, pct));
            record.updatedAt = new Date().toISOString();
            void persistProductionRecord(record).catch(() => {});
          }
        },
        settings: params.settings,
      });
      checkAborted();

      const savedProj: DramaProject = await saveProject(adapted.project);
      const activeEp =
        savedProj.episodes?.find((e) => e.id === savedProj.activeEpisodeId) ??
        savedProj.episodes?.[0];
      record.projectId = savedProj.id;
      record.projectName = savedProj.name;
      record.episodeId = activeEp?.id ?? "ep_01";
      record.summary = adapted.summary;
      record.agentTraces = adapted.agentTraces;
      record.auditReport = adapted.auditReport;

      pushStage(
        params.autoProduceMp4 ? "rendering" : "completed",
        `② 多 Agent 精修完成（终审 ${adapted.auditReport.score}/100 分）· 已建项「${savedProj.name}」：${adapted.summary.seasonCount} 季 × ${adapted.summary.episodeCount} 集（${adapted.summary.characterCount} 角色 · ${adapted.summary.sceneCount} 场景）`,
        params.autoProduceMp4 ? 34 : 100
      );

      if (!params.autoProduceMp4) {
        record.status = "completed";
        record.updatedAt = new Date().toISOString();
        await persistProductionRecord(record).catch(() => {});
        return;
      }

      checkAborted();

      // Stage 2: Durable background DAG render
      const jobNodes = activeEp?.nodes ?? savedProj.nodes;
      const jobEdges = activeEp?.edges ?? savedProj.edges;
      const totalNodes = Math.max(1, jobNodes.length);

      const jobId = startBackgroundWorkflowJob({
        projectId: savedProj.id,
        episodeId: record.episodeId,
        nodes: jobNodes,
        edges: jobEdges,
        assets: savedProj.assets,
        scenes: savedProj.scenes ?? [],
        worldContext: savedProj.worldContext ?? null,
        scope: "all",
        forceRefresh: false,
        settings: params.settings,
      });
      record.workflowJobId = jobId;
      pushStage(
        "rendering",
        `③ 后台 DAG 渲染中（共 ${totalNodes} 节点：剧本 → 角色 → 关键帧 → 配音 → 视频 → 口型同步 → 质检）…`,
        36
      );

      // Await durable job completion while mirroring live progress
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let unsub: (() => void) | null = null;
        let completedCount = 0;

        const finish = (err?: Error) => {
          if (settled) return;
          settled = true;
          if (unsub) {
            unsub();
            unsub = null;
          }
          if (err) reject(err);
          else resolve();
        };

        const onAbort = () => {
          void cancelBackgroundWorkflowJob(jobId);
          finish(new Error("__MANUAL_CANCEL__"));
        };
        if (abortController.signal.aborted) {
          onAbort();
          return;
        }
        abortController.signal.addEventListener("abort", onAbort, { once: true });

        void subscribeToJob(jobId, (ev: ExecutionSSEEvent) => {
          if (settled) return;
          if (ev.type === "node:succeeded" || ev.type === "node:cached") {
            completedCount++;
            const pct = 36 + Math.round((completedCount / totalNodes) * 48);
            record.progress = Math.min(84, pct);
            record.stageMessage = `③ 后台渲染中（已完成 ${completedCount}/${totalNodes} 节点 · 最新：${ev.nodeLabel ?? ev.nodeId}）`;
            record.updatedAt = new Date().toISOString();
            void persistProductionRecord(record).catch(() => {});
          } else if (ev.type === "node:queued" && ev.nodeLabel) {
            record.stageMessage = `③ 后台渲染中（${completedCount}/${totalNodes} · 正在执行：${ev.nodeLabel}）`;
            record.updatedAt = new Date().toISOString();
          } else if (ev.type === "run:complete") {
            abortController.signal.removeEventListener("abort", onAbort);
            finish();
          } else if (ev.type === "run:error") {
            abortController.signal.removeEventListener("abort", onAbort);
            if (abortController.signal.aborted) {
              finish(new Error("__MANUAL_CANCEL__"));
            } else {
              finish(new Error(ev.error || "工作流渲染异常中断"));
            }
          }
        }).then((u) => {
          if (settled) u();
          else unsub = u;
        });
      });

      checkAborted();

      // Stage 3: Reload flushed project & run FFmpeg master MP4 export on server
      const freshProj = await loadProject(savedProj.id);
      const freshEp =
        freshProj.episodes?.find((e) => e.id === record.episodeId) ??
        freshProj.episodes?.[0];
      const freshNodes = freshEp?.nodes ?? freshProj.nodes;
      const freshEdges = freshEp?.edges ?? freshProj.edges;
      const clips = extractTimelineClipsFromGraph(freshNodes, freshEdges);

      if (clips.length > 0) {
        pushStage(
          "exporting",
          `④ 正在调用 FFmpeg 合成 ${clips.length} 镜头成片 MP4（音画与口型对齐 + 字幕 + BGM 闪避混音）…`,
          88
        );
        const tlNode = freshNodes.find((n) => n.type === "timeline");
        const transition =
          tlNode?.data.nodeType === "timeline" &&
          typeof (tlNode.data as Record<string, unknown>).transitionStyle === "string"
            ? ((tlNode.data as Record<string, unknown>)
                .transitionStyle as ExportTransition)
            : "fade";

        const mp4Result = await renderTimelineToMp4({
          projectTitle: `${freshProj.name}_${freshEp?.code ?? "EP01"}`,
          clips,
          aspectRatio: params.aspectRatio,
          burnSubtitles: true,
          mixBgm: true,
          transition,
          colorGrade: "director_auto",
          directorStyleId: freshProj.worldContext?.directorStyleId,
        });
        checkAborted();

        record.exportedMp4Url = mp4Result.fileUrl;
        record.totalDurationSec = mp4Result.totalDurationSec;
        record.status = "completed";
        pushStage(
          "completed",
          `⑤ 一键成片交付完成！MP4 总时长 ${mp4Result.totalDurationSec ?? 0}s，可直接播放/下载。`,
          100
        );
      } else {
        record.status = "completed";
        pushStage(
          "completed",
          `⑤ 项目建图与渲染流程已结束（共 ${freshNodes.length} 节点）。`,
          100
        );
      }
    } catch (err) {
      if (
        abortController.signal.aborted ||
        (err instanceof Error && err.message === "__MANUAL_CANCEL__")
      ) {
        record.status = "cancelled";
        record.stage = "cancelled";
        record.stageMessage =
          "⏹ 已手动中断一键成片任务（已完成的项目结构与渲染节点均已保留）";
        record.updatedAt = new Date().toISOString();
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        record.status = "failed";
        record.stage = "failed";
        record.error = msg;
        record.stageMessage = `⚠️ 一键成片失败：${msg}`;
        record.updatedAt = new Date().toISOString();
      }
      await persistProductionRecord(record).catch(() => {});
    } finally {
      setTimeout(() => activeProductions.delete(productionId), 300_000);
    }
  })();

  return record;
}

export async function getOneClickProduction(
  productionId: string
): Promise<OneClickProductionRecord | null> {
  const active = activeProductions.get(productionId);
  if (active) return active.record;

  const safeId = productionId.replace(/[^a-zA-Z0-9_-]/g, "");
  try {
    const raw = await fs.readFile(
      path.join(PRODUCTIONS_DIR, `${safeId}.json`),
      "utf-8"
    );
    const parsed = JSON.parse(raw) as OneClickProductionRecord;
    return await healOrphanedProductionIfNeeded(parsed);
  } catch {
    return null;
  }
}

export async function listOneClickProductions(
  projectId?: string
): Promise<OneClickProductionRecord[]> {
  await fs.mkdir(PRODUCTIONS_DIR, { recursive: true });
  const byId = new Map<string, OneClickProductionRecord>();

  for (const runtime of activeProductions.values()) {
    const rec = runtime.record;
    if (!projectId || rec.projectId === projectId) {
      byId.set(rec.productionId, rec);
    }
  }

  const files = (await fs.readdir(PRODUCTIONS_DIR)).filter((f) =>
    f.endsWith(".json")
  );
  for (const file of files) {
    try {
      const raw = await fs.readFile(path.join(PRODUCTIONS_DIR, file), "utf-8");
      const parsed = JSON.parse(raw) as OneClickProductionRecord;
      if (byId.has(parsed.productionId)) continue;
      if (!projectId || parsed.projectId === projectId) {
        const healed = await healOrphanedProductionIfNeeded(parsed);
        byId.set(healed.productionId, healed);
      }
    } catch {
      // ignore corrupt
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 25);
}

export async function cancelOneClickProduction(
  productionId: string
): Promise<{ cancelled: boolean; production: OneClickProductionRecord | null }> {
  const runtime = activeProductions.get(productionId);
  if (!runtime) {
    const existing = await getOneClickProduction(productionId);
    if (existing && existing.status === "running") {
      if (existing.workflowJobId) {
        await cancelBackgroundWorkflowJob(existing.workflowJobId).catch(() => {});
      }
      const updated: OneClickProductionRecord = {
        ...existing,
        status: "cancelled",
        stage: "cancelled",
        stageMessage:
          "⏹ 已手动中断一键成片任务（已完成的项目结构与渲染节点均已保留）",
        updatedAt: new Date().toISOString(),
      };
      await persistProductionRecord(updated).catch(() => {});
      return { cancelled: true, production: updated };
    }
    return { cancelled: false, production: existing };
  }

  if (!runtime.abortController.signal.aborted) {
    runtime.abortController.abort("manual_cancel");
  }
  if (runtime.record.workflowJobId) {
    await cancelBackgroundWorkflowJob(runtime.record.workflowJobId).catch(
      () => {}
    );
  }

  runtime.record.status = "cancelled";
  runtime.record.stage = "cancelled";
  runtime.record.stageMessage =
    "⏹ 已手动中断一键成片任务（已完成的项目结构与渲染节点均已保留）";
  runtime.record.updatedAt = new Date().toISOString();
  await persistProductionRecord(runtime.record).catch(() => {});

  return { cancelled: true, production: runtime.record };
}
