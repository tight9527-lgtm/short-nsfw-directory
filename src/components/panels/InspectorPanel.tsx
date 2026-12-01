"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Cpu,
  FileSpreadsheet,
  FileText,
  Loader2,
  Play,
  RefreshCw,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import { resolveAssetContext } from "@/lib/assets/resolver";
import {
  DIRECTOR_CATEGORIES,
  DIRECTOR_STYLE_PRESETS,
  getDirectorPreset,
} from "@/lib/directors/presets";
import {
  exportStoryboardToCsv,
  exportStoryboardToMarkdown,
} from "@/lib/export/storyboard";
import { MultiAgentPipelinePanel } from "@/components/shared/MultiAgentPipelinePanel";
import { DEFAULT_PIPELINE_CONFIG } from "@/lib/agent/pipeline/types";
import { MentionTextarea } from "@/components/common/MentionTextarea";
import {
  FLUX_T2I_COMFY_TEMPLATE,
  injectComfyTemplate,
  LATENTSYNC_LIPSYNC_COMFY_TEMPLATE,
  LTX2_I2V_COMFY_TEMPLATE,
  QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE,
  RIFE_UPSCALE_COMFY_TEMPLATE,
  SDXL_T2I_COMFY_TEMPLATE,
  WAN21_FLF2V_COMFY_TEMPLATE,
  WAN22_I2V_COMFY_TEMPLATE,
} from "@/lib/engine/adapters/comfyui-templates";
import type {
  CharacterFacialDNA,
  CharacterNodeData,
  CharacterOutfit,
  I2VNodeData,
  LipSyncNodeData,
  QCNodeData,
  ScriptNodeData,
  T2INodeData,
  TimelineNodeData,
  TTSNodeData,
  UpscaleNodeData,
} from "@/types/workflow";

export function InspectorPanel() {
  const selectedNodeId = useStudioStore((s) => s.selectedNodeId);
  const nodes = useStudioStore((s) => s.nodes);
  const assets = useStudioStore((s) => s.assets);
  const scenes = useStudioStore((s) => s.scenes);
  const props = useStudioStore((s) => s.props);
  const worldContext = useStudioStore((s) => s.worldContext);
  const globalLibrary = useStudioStore((s) => s.globalLibrary);
  const openLibrary = useStudioStore((s) => s.openLibrary);
  const applyGlobalLoraToSelectedNode = useStudioStore(
    (s) => s.applyGlobalLoraToSelectedNode
  );
  const applyGlobalCameraPresetToSelectedNode = useStudioStore(
    (s) => s.applyGlobalCameraPresetToSelectedNode
  );
  const inspectorOpen = useStudioStore((s) => s.inspectorOpen);
  const inspectorTab = useStudioStore((s) => s.inspectorTab);
  const setInspectorOpen = useStudioStore((s) => s.setInspectorOpen);
  const setInspectorTab = useStudioStore((s) => s.setInspectorTab);
  const updateNodeData = useStudioStore((s) => s.updateNodeData);
  const deleteNode = useStudioStore((s) => s.deleteNode);
  const runWorkflow = useStudioStore((s) => s.runWorkflow);
  const isRunning = useStudioStore((s) => s.isRunning);
  const projectId = useStudioStore((s) => s.projectId);
  const projectName = useStudioStore((s) => s.projectName);
  const seasonPlan = useStudioStore((s) => s.seasonPlan);
  const runtimeSettings = useStudioStore((s) => s.runtimeSettings);
  const upsertAsset = useStudioStore((s) => s.upsertAsset);
  const syncStoryboardToCanvas = useStudioStore((s) => s.syncStoryboardToCanvas);
  const runMultiAgentScriptPolish = useStudioStore(
    (s) => s.runMultiAgentScriptPolish
  );
  const defaultPipelineConfig = useStudioStore((s) => s.pipelineConfig);
  const applyDirectorStyle = useStudioStore((s) => s.applyDirectorStyle);
  const clearNodeLogs = useStudioStore((s) => s.clearNodeLogs);
  const showToast = useStudioStore((s) => s.showToast);

  const [showComfyJson, setShowComfyJson] = useState(false);
  const [polishingScript, setPolishingScript] = useState(false);
  const [expandedLogIds, setExpandedLogIds] = useState<Record<string, boolean>>({});
  const [expandedShotDetails, setExpandedShotDetails] = useState<Record<number, boolean>>({ 0: true });
  const [copiedDiag, setCopiedDiag] = useState(false);
  const [refiningChar, setRefiningChar] = useState(false);
  const [charVariation, setCharVariation] = useState(0);
  const [installedComfyLoras, setInstalledComfyLoras] = useState<string[]>([]);
  const [loadingComfyLoras, setLoadingComfyLoras] = useState(false);

  const node = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );

  const compiledContext = useMemo(() => {
    if (!node) return null;
    if (node.data.nodeType === "t2i" || node.data.nodeType === "i2v") {
      return resolveAssetContext({
        prompt: node.data.prompt,
        vaultAssets: assets,
        vaultScenes: scenes,
        vaultProps: props,
        explicitPropAliases:
          node.data.nodeType === "t2i"
            ? (node.data as T2INodeData).propAliases
            : undefined,
        worldContext,
        characterOutfits:
          node.data.nodeType === "t2i"
            ? (node.data as T2INodeData).characterOutfits
            : undefined,
        propStates:
          node.data.nodeType === "t2i"
            ? (node.data as T2INodeData).propStates
            : undefined,
      });
    }
    return null;
  }, [node, assets, scenes, props, worldContext]);

  const comfyPreview = useMemo(() => {
    if (!node) return null;
    if (node.data.nodeType === "lipsync") {
      const d = node.data as LipSyncNodeData;
      return injectComfyTemplate(LATENTSYNC_LIPSYNC_COMFY_TEMPLATE, {
        INPUT_VIDEO: "upstream_video.mp4",
        INPUT_AUDIO: "upstream_voice.wav",
        SEED: 42,
        STEPS: 20,
        FPS: 25,
        SYNC_STRENGTH: d.syncStrength ?? 1.5,
      });
    }
    if (node.data.nodeType === "upscale") {
      const d = node.data as UpscaleNodeData;
      return injectComfyTemplate(RIFE_UPSCALE_COMFY_TEMPLATE, {
        INPUT_VIDEO: "upstream_video.mp4",
        TARGET_FPS: d.targetFps,
        SCALE_FACTOR: d.targetFps === 60 ? 2 : 1,
      });
    }
    if (!compiledContext) return null;
    if (node.data.nodeType === "t2i") {
      const d = node.data as T2INodeData;
      const isSdxl = d.model === "sdxl-illustrious";
      const isQwen = d.model === "qwen-image";
      return injectComfyTemplate(
        isSdxl
          ? SDXL_T2I_COMFY_TEMPLATE
          : isQwen
            ? QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE
            : FLUX_T2I_COMFY_TEMPLATE,
        {
          PROMPT: compiledContext.compiledPrompt,
          NEGATIVE_PROMPT: d.negativePrompt,
          SEED: d.seed,
          STEPS: isSdxl ? Math.min(d.steps, 12) : isQwen ? 8 : d.steps,
          WIDTH: d.aspectRatio === "16:9" ? 1024 : d.aspectRatio === "1:1" ? 1024 : 768,
          HEIGHT: d.aspectRatio === "16:9" ? 576 : d.aspectRatio === "1:1" ? 1024 : 1344,
          LORA_NAME: compiledContext.loraList[0] ?? "none",
          LORA_STRENGTH: d.loraStrength,
        }
      );
    }
    if (node.data.nodeType === "i2v") {
      const d = node.data as I2VNodeData;
      const isLtx2 = d.model === "comfy-ltx2";
      const isFlf2v = d.model === "comfy-wan-flf2v";
      const alignedFrames = isLtx2
        ? Math.max(25, Math.floor((d.durationSec * 24) / 8) * 8 + 1)
        : Math.max(17, Math.floor((d.durationSec * 16) / 4) * 4 + 1);
      return injectComfyTemplate(
        isLtx2
          ? LTX2_I2V_COMFY_TEMPLATE
          : isFlf2v
            ? WAN21_FLF2V_COMFY_TEMPLATE
            : WAN22_I2V_COMFY_TEMPLATE,
        {
          PROMPT: `${compiledContext.compiledPrompt}, camera: ${d.cameraMove}`,
          NEGATIVE_PROMPT: "blurry, distorted face",
          SEED: d.seed,
          STEPS: isLtx2 ? 8 : d.useLightningLora ? 4 : 20,
          WIDTH: isLtx2 ? 512 : 544,
          HEIGHT: isLtx2 ? 896 : 960,
          LORA_NAME: d.useLightningLora
            ? "wan22_lightning_4step.safetensors"
            : compiledContext.loraList[0] ?? "none",
          LORA_STRENGTH: 1.0,
          INPUT_IMAGE: d.output?.posterUrl ?? "upstream_keyframe.png",
          END_IMAGE: "upstream_last_keyframe.png",
          FRAMES: alignedFrames,
          FPS: d.fps,
        }
      );
    }
    return null;
  }, [node, compiledContext]);

  if (!inspectorOpen || !node) return null;

  const nodeLogs = Array.isArray(node.data.logs) ? node.data.logs : [];
  const hasNodeError =
    node.data.status === "failed" ||
    Boolean(node.data.error) ||
    nodeLogs.some((l) => l.level === "error");

  const copyNodeDiagnostic = async () => {
    const report = {
      nodeId: node.id,
      nodeType: node.type,
      label: node.data.label,
      status: node.data.status,
      contentHash: node.data.contentHash,
      provider: node.data.output?.provider,
      executionMs: node.data.output?.executionMs,
      error: node.data.error,
      output: node.data.output,
      logs: nodeLogs,
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      setCopiedDiag(true);
      showToast("success", "已复制当前节点排障诊断报告（JSON）");
      setTimeout(() => setCopiedDiag(false), 1800);
    } catch {
      showToast("error", "剪贴板写入失败");
    }
  };

  const insertAlias = (field: "prompt" | "storyInput", alias: string) => {
    const current = String((node.data as Record<string, unknown>)[field] ?? "");
    updateNodeData(node.id, {
      [field]: `${current}${current.endsWith(" ") || !current ? "" : " "}@${alias} `,
    });
  };

  return (
    <aside className="flex h-full w-88 shrink-0 flex-col border-l border-white/10 bg-[#0d0f16]">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-violet-400" />
          <span className="text-xs font-bold text-white">节点属性检查器</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => deleteNode(node.id)}
            title="删除该节点"
            className="rounded p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setInspectorOpen(false)}
            className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Inspector Tabs: Params vs Per-Node Execution Logs */}
      <div className="flex border-b border-white/10 bg-white/[0.02] px-3 pt-2">
        <button
          type="button"
          onClick={() => setInspectorTab("props")}
          className={`flex items-center gap-1.5 border-b-2 px-3 pb-2 text-[11px] font-semibold transition ${
            inspectorTab === "props"
              ? "border-violet-500 text-white"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <Sliders className="h-3 w-3" /> 参数配置
        </button>
        <button
          type="button"
          onClick={() => setInspectorTab("logs")}
          className={`flex items-center gap-1.5 border-b-2 px-3 pb-2 text-[11px] font-semibold transition ${
            inspectorTab === "logs"
              ? "border-cyan-400 text-cyan-200"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <Terminal className="h-3 w-3" />
          运行日志 ({nodeLogs.length})
          {hasNodeError && (
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
          )}
        </button>
      </div>

      {inspectorTab === "logs" ? (
        <div className="flex flex-1 flex-col overflow-hidden p-3 text-xs">
          {/* Runtime Telemetry Card */}
          <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-semibold text-white">
                {node.data.label}
              </span>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                  node.data.status === "failed"
                    ? "bg-rose-500/20 text-rose-300"
                    : node.data.status === "succeeded"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : node.data.status === "cached"
                        ? "bg-cyan-500/20 text-cyan-300"
                        : node.data.status === "running"
                          ? "bg-violet-500/20 text-violet-300"
                          : "bg-slate-700/70 text-slate-300"
                }`}
              >
                {node.data.status}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px] text-slate-400">
              <div className="truncate">ID: {node.id}</div>
              <div className="truncate">
                耗时:{" "}
                {node.data.output?.executionMs !== undefined
                  ? `${node.data.output.executionMs}ms`
                  : "—"}
              </div>
              <div className="truncate">
                引擎: {node.data.output?.provider ?? node.type}
              </div>
              <div className="truncate">
                Hash:{" "}
                {node.data.contentHash
                  ? `#${node.data.contentHash.slice(0, 8)}`
                  : "—"}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => void runWorkflow("single", node.id, false)}
                className="inline-flex items-center gap-1 rounded-lg bg-violet-600/80 px-2 py-1 text-[10px] font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
              >
                <Play className="h-2.5 w-2.5" /> 单跑排查
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => void runWorkflow("single", node.id, true)}
                title="跳过 SHA-256 缓存强制重新计算并记录全阶段日志"
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/15 px-2 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
              >
                <RefreshCw className="h-2.5 w-2.5" /> 强制重跑
              </button>
              <button
                type="button"
                onClick={() => void copyNodeDiagnostic()}
                className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] px-2 py-1 text-[10px] text-slate-200 hover:bg-white/10"
              >
                {copiedDiag ? (
                  <Check className="h-2.5 w-2.5 text-emerald-400" />
                ) : (
                  <Copy className="h-2.5 w-2.5" />
                )}
                复制排障 JSON
              </button>
              {nodeLogs.length > 0 && (
                <button
                  type="button"
                  onClick={() => clearNodeLogs(node.id)}
                  className="ml-auto rounded-lg px-1.5 py-1 text-[10px] text-slate-500 hover:bg-white/10 hover:text-slate-300"
                >
                  清空
                </button>
              )}
            </div>
          </div>

          {node.data.error && (
            <div className="mt-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] text-rose-200">
              <div className="flex items-center gap-1.5 font-bold text-rose-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> 最近一次执行报错
              </div>
              <div className="mt-1 break-all font-mono text-[10px]">
                {node.data.error}
              </div>
            </div>
          )}

          {/* Per-Node Log Entries */}
          <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto pr-0.5 font-mono text-[10px]">
            {nodeLogs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 px-3 py-8 text-center font-sans text-[11px] text-slate-500">
                暂无本节点运行日志。点击上方「单跑排查」或「强制重跑」即可采集依赖输入、三合一圣经编译、SHA-256 缓存、引擎路由及报错堆栈。
              </div>
            ) : (
              nodeLogs.map((entry) => {
                const isExp = Boolean(expandedLogIds[entry.id]);
                const hasDetail =
                  entry.detail && Object.keys(entry.detail).length > 0;
                const timeStr = new Date(entry.timestamp).toLocaleTimeString(
                  "zh-CN",
                  { hour12: false }
                );
                const levelTone =
                  entry.level === "error"
                    ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
                    : entry.level === "warn"
                      ? "border-amber-500/35 bg-amber-500/10 text-amber-200"
                      : entry.level === "cache"
                        ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                        : entry.level === "success"
                          ? "border-sky-500/35 bg-sky-500/10 text-sky-200"
                          : entry.level === "debug"
                            ? "border-white/8 bg-white/[0.02] text-slate-400"
                            : "border-white/10 bg-white/[0.03] text-slate-200";

                return (
                  <div
                    key={entry.id}
                    className={`rounded-lg border p-2 ${levelTone}`}
                  >
                    <div
                      onClick={() =>
                        hasDetail &&
                        setExpandedLogIds((prev) => ({
                          ...prev,
                          [entry.id]: !prev[entry.id],
                        }))
                      }
                      className={`flex items-start gap-1.5 ${hasDetail ? "cursor-pointer" : ""}`}
                    >
                      {hasDetail ? (
                        isExp ? (
                          <ChevronDown className="mt-0.5 h-3 w-3 shrink-0 opacity-70" />
                        ) : (
                          <ChevronRight className="mt-0.5 h-3 w-3 shrink-0 opacity-70" />
                        )
                      ) : (
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-50" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[9px] opacity-75">
                          <span>{timeStr}</span>
                          <span className="rounded bg-black/40 px-1 py-0.2 uppercase">
                            {entry.stage}
                          </span>
                          <span className="uppercase">{entry.level}</span>
                        </div>
                        <div className="mt-0.5 break-words font-sans text-[11px] leading-snug">
                          {entry.message}
                        </div>
                      </div>
                    </div>
                    {hasDetail && isExp && (
                      <pre className="mt-2 max-h-48 overflow-auto rounded bg-black/60 p-2 text-[9px] leading-relaxed text-cyan-200">
                        {JSON.stringify(entry.detail, null, 2)}
                      </pre>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        {/* Common Label */}
        <div>
          <label className="mb-1 block text-[10px] font-semibold text-slate-400">
            节点标题
          </label>
          <input
            value={node.data.label}
            onChange={(e) => updateNodeData(node.id, { label: e.target.value })}
            className="w-full rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-violet-500"
          />
        </div>

        {/* Script Node Fields */}
        {node.data.nodeType === "script" && (() => {
          const sd = node.data as ScriptNodeData;
          const activeShots =
            sd.storyboardShots && sd.storyboardShots.length > 0
              ? sd.storyboardShots
              : sd.output?.shots ?? [];
          const totalStoryboardSec = activeShots
            .reduce((acc, s) => acc + (s.estimatedDurationSec || 8), 0)
            .toFixed(1);

          const updateShotField = (
            shotIdx: number,
            patch: Record<string, unknown>
          ) => {
            const nextShots = activeShots.map((s, idx) =>
              idx === shotIdx ? { ...s, ...patch } : s
            );
            updateNodeData(node.id, { storyboardShots: nextShots });
          };

          return (
            <>
              <div className="rounded-lg border border-fuchsia-500/25 bg-fuchsia-500/[0.06] p-2">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold text-fuchsia-200">
                    大师导演风格定向
                  </span>
                  {worldContext?.directorStyleId && (
                    <span className="rounded bg-fuchsia-500/25 px-1.5 py-0.5 text-[9px] text-fuchsia-100">
                      {getDirectorPreset(worldContext.directorStyleId)?.lane}
                    </span>
                  )}
                </div>
                <select
                  value={worldContext?.directorStyleId ?? ""}
                  onChange={(e) =>
                    applyDirectorStyle(e.target.value ? e.target.value : null)
                  }
                  className="w-full rounded-md border border-white/12 bg-black/60 px-2 py-1 text-[11px] text-white outline-none focus:border-fuchsia-400"
                >
                  <option value="">自由写实默认风格（未指定特定导演）</option>
                  {DIRECTOR_CATEGORIES.map((cat) => (
                    <optgroup key={cat.id} label={`── ${cat.label} ──`}>
                      {DIRECTOR_STYLE_PRESETS.filter(
                        (d) => d.category === cat.id
                      ).map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}（{d.lane} · {d.representativeWorks}）
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">题材</label>
                  <input
                    value={sd.genre}
                    onChange={(e) => updateNodeData(node.id, { genre: e.target.value })}
                    className="w-full rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">
                    拆解分镜数 (5–15s/镜)
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={12}
                    value={sd.shotCount}
                    onChange={(e) =>
                      updateNodeData(node.id, {
                        shotCount: Math.max(2, Math.min(12, Number(e.target.value) || 4)),
                      })
                    }
                    className="w-full rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-[10px] text-slate-400">故事大纲 / 小说输入</label>
                  <div className="flex flex-wrap gap-1">
                    {assets.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => insertAlias("storyInput", a.alias)}
                        className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] text-amber-300 hover:bg-amber-500/30"
                      >
                        +@{a.alias}
                      </button>
                    ))}
                  </div>
                </div>
                <MentionTextarea
                  rows={4}
                  value={sd.storyInput}
                  assets={assets}
                  scenes={scenes}
                  onChange={(val) => updateNodeData(node.id, { storyInput: val })}
                  placeholder="键入 @ 呼出角色圣经，键入 # 呼出场景圣经…"
                />
              </div>

              {/* Composable Multi-Agent Script Polishing Pipeline */}
              <div className="space-y-2">
                <MultiAgentPipelinePanel
                  config={sd.pipelineConfig ?? defaultPipelineConfig ?? DEFAULT_PIPELINE_CONFIG}
                  onChange={(nextCfg) =>
                    updateNodeData(node.id, { pipelineConfig: nextCfg })
                  }
                  traces={sd.agentTraces}
                  auditReport={sd.auditReport}
                  busy={polishingScript || isRunning}
                  onRerunFromAgent={async (agentId, directorNote) => {
                    setPolishingScript(true);
                    try {
                      await runMultiAgentScriptPolish(node.id, {
                        startFromAgent: agentId,
                        directorNote,
                      });
                    } finally {
                      setPolishingScript(false);
                    }
                  }}
                  compact
                  title="多 Agent 剧本精修流水线"
                />
                <button
                  type="button"
                  disabled={polishingScript || isRunning}
                  onClick={async () => {
                    setPolishingScript(true);
                    try {
                      await runMultiAgentScriptPolish(node.id);
                    } finally {
                      setPolishingScript(false);
                    }
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-fuchsia-600 via-violet-600 to-cyan-600 px-3 py-2 text-[11px] font-bold text-white shadow-md shadow-violet-600/25 transition hover:brightness-110 disabled:opacity-45"
                >
                  {polishingScript ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      多 Agent 逐工种精修打磨中…
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" />
                      多 Agent 流水线精修拆解（同步补全 @角色/#场景 圣经）
                    </>
                  )}
                </button>
              </div>

              {/* Detailed 5–15s Storyboard Sheet & All-Shot LipSync Sync */}
              <div className="space-y-2 rounded-xl border border-purple-500/30 bg-purple-500/[0.05] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-[11px] font-bold text-purple-200">
                    5–15s 详细分镜表 ({activeShots.length} 镜 · {totalStoryboardSec}s)
                  </span>
                  <div className="flex items-center gap-1">
                    {activeShots.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const csv = exportStoryboardToCsv(activeShots);
                            const blob = new Blob([csv], {
                              type: "text/csv;charset=utf-8",
                            });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement("a");
                            a.href = url;
                            a.download = `${projectName || "storyboard"}_分镜表.csv`;
                            a.click();
                            URL.revokeObjectURL(url);
                            showToast("success", `已导出剧组 Excel 分镜表 CSV（共 ${activeShots.length} 镜）`);
                          }}
                          title="导出 UTF-8 BOM CSV 剧组拍摄表（Excel / WPS 直开不乱码）"
                          className="inline-flex items-center gap-0.5 rounded-md border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-1 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/30"
                        >
                          <FileSpreadsheet className="h-3 w-3" /> CSV
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const md = exportStoryboardToMarkdown({
                              title: projectName || "DramaFlow 短剧",
                              genre: sd.genre,
                              shots: activeShots,
                              worldContext,
                            });
                            const blob = new Blob([md], {
                              type: "text/markdown;charset=utf-8",
                            });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement("a");
                            a.href = url;
                            a.download = `${projectName || "storyboard"}_分镜拍摄单.md`;
                            a.click();
                            URL.revokeObjectURL(url);
                            showToast("success", `已导出剧组 Markdown 分镜拍摄单（共 ${activeShots.length} 镜）`);
                          }}
                          title="导出 Markdown 剧组拍摄单（含大师导演风格与完整 Prompt 明细）"
                          className="inline-flex items-center gap-0.5 rounded-md border border-cyan-500/35 bg-cyan-500/15 px-1.5 py-1 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/30"
                        >
                          <FileText className="h-3 w-3" /> MD
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => syncStoryboardToCanvas(node.id)}
                      className="rounded-md bg-violet-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-violet-500"
                    >
                      同步画布 + 补齐口型节点
                    </button>
                  </div>
                </div>

                {activeShots.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-white/10 p-3 text-center text-[10px] text-slate-400">
                    点击节点「单跑」或顶部「运行全图」即可按 5–15 秒自动拆解机位焦段、物理光影、微表情性格表演、分时动作、台词、音效与口型同步分镜表
                  </div>
                ) : (
                  <div className="max-h-96 space-y-2 overflow-y-auto pr-0.5">
                    {activeShots.map((shot, idx) => {
                      const isExpanded = Boolean(expandedShotDetails[idx]);
                      return (
                        <div
                          key={shot.id || idx}
                          className="space-y-1.5 rounded-lg border border-white/10 bg-black/50 p-2 text-[10px]"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedShotDetails((prev) => ({
                                  ...prev,
                                  [idx]: !prev[idx],
                                }))
                              }
                              className="truncate text-left font-bold text-slate-100 hover:text-violet-300"
                              title="点击展开/收起机位、焦段、光影、微表情与动态运镜详情"
                            >
                              {isExpanded ? "▾" : "▸"} S{shot.shotIndex} · {shot.title}
                            </button>
                            <div className="flex shrink-0 items-center gap-1">
                              <input
                                type="number"
                                min={5}
                                max={15}
                                step={0.5}
                                value={shot.estimatedDurationSec}
                                onChange={(e) =>
                                  updateShotField(idx, {
                                    estimatedDurationSec: Math.min(
                                      15,
                                      Math.max(5, Number(e.target.value) || 8)
                                    ),
                                  })
                                }
                                title="分镜时长 (5–15s)"
                                className="w-12 rounded border border-cyan-500/35 bg-black/70 px-1 py-0.5 text-center font-mono text-[10px] text-cyan-200"
                              />
                              <span className="text-[9px] text-slate-400">s</span>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-1">
                            <input
                              value={shot.sceneSetting ?? ""}
                              onChange={(e) =>
                                updateShotField(idx, { sceneSetting: e.target.value })
                              }
                              placeholder="场景地点/时间/陈设…"
                              className="rounded border border-white/10 bg-black/40 px-1.5 py-1 text-[10px] text-slate-200"
                            />
                            <input
                              value={shot.soundDesign ?? ""}
                              onChange={(e) =>
                                updateShotField(idx, { soundDesign: e.target.value })
                              }
                              placeholder="环境音/拟音SFX/配乐…"
                              className="rounded border border-white/10 bg-black/40 px-1.5 py-1 text-[10px] text-slate-200"
                            />
                          </div>

                          <textarea
                            rows={2}
                            value={shot.microExpression ?? ""}
                            onChange={(e) =>
                              updateShotField(idx, { microExpression: e.target.value })
                            }
                            placeholder="五官物理微表情与角色性格视觉锚点（眉/眼/咬肌/嘴角/呼吸）…"
                            className="w-full rounded border border-fuchsia-500/25 bg-fuchsia-500/[0.04] px-1.5 py-1 text-[10px] leading-snug text-fuchsia-100"
                          />

                          <textarea
                            rows={2}
                            value={shot.characterAction ?? ""}
                            onChange={(e) =>
                              updateShotField(idx, { characterAction: e.target.value })
                            }
                            placeholder="分时动作调度（如 0-3s起势 → 3-8s单一主动作讲台词 → 8-12s定格）…"
                            className="w-full rounded border border-white/10 bg-black/40 px-1.5 py-1 text-[10px] leading-snug text-slate-200"
                          />

                          {isExpanded && (
                            <div className="space-y-1.5 rounded-md border border-cyan-500/20 bg-cyan-500/[0.04] p-1.5">
                              <div className="text-[9px] font-semibold text-cyan-300">
                                工业级镜头 / 光影 / Wan2.2 运镜提示词
                              </div>
                              <div className="grid grid-cols-2 gap-1">
                                <input
                                  value={shot.cameraAngle ?? ""}
                                  onChange={(e) =>
                                    updateShotField(idx, { cameraAngle: e.target.value })
                                  }
                                  placeholder="机位角度与构图法则（平视OTS/微仰三分法）…"
                                  className="rounded border border-white/10 bg-black/45 px-1.5 py-1 text-[10px] text-slate-200"
                                />
                                <input
                                  value={shot.lensSpec ?? ""}
                                  onChange={(e) =>
                                    updateShotField(idx, { lensSpec: e.target.value })
                                  }
                                  placeholder="物理焦段与景深（50mm T1.5 浅景深锁眼）…"
                                  className="rounded border border-white/10 bg-black/45 px-1.5 py-1 text-[10px] text-slate-200"
                                />
                              </div>
                              <textarea
                                rows={2}
                                value={shot.lightingSpec ?? ""}
                                onChange={(e) =>
                                  updateShotField(idx, { lightingSpec: e.target.value })
                                }
                                placeholder="物理主光/轮廓光方向、色温与三色电影调色…"
                                className="w-full rounded border border-white/10 bg-black/45 px-1.5 py-1 text-[10px] leading-snug text-slate-200"
                              />
                              <textarea
                                rows={2}
                                value={shot.spatialBlocking ?? ""}
                                onChange={(e) =>
                                  updateShotField(idx, { spatialBlocking: e.target.value })
                                }
                                placeholder="空间站位、人物左右分布、视线与手中持物位置…"
                                className="w-full rounded border border-amber-500/25 bg-amber-500/[0.04] px-1.5 py-1 text-[10px] leading-snug text-amber-100"
                              />
                              <textarea
                                rows={2}
                                value={shot.environmentDetails ?? ""}
                                onChange={(e) =>
                                  updateShotField(idx, { environmentDetails: e.target.value })
                                }
                                placeholder="前景 / 中景 / 背景三层具体陈设、材质与天气粒子…"
                                className="w-full rounded border border-white/10 bg-black/45 px-1.5 py-1 text-[10px] leading-snug text-slate-200"
                              />
                              <input
                                value={shot.physicalState ?? ""}
                                onChange={(e) =>
                                  updateShotField(idx, { physicalState: e.target.value })
                                }
                                placeholder="物理服化状态（衣物褶皱/雨痕/发丝风动/道具反光）…"
                                className="w-full rounded border border-white/10 bg-black/45 px-1.5 py-1 text-[10px] text-slate-200"
                              />
                              <textarea
                                rows={2}
                                value={shot.motionPrompt ?? ""}
                                onChange={(e) =>
                                  updateShotField(idx, { motionPrompt: e.target.value })
                                }
                                placeholder="Wan2.2 / Seedance 动态运动提示词（初始状态+物理动作+单一平稳运镜+口型清晰）…"
                                className="w-full rounded border border-white/10 bg-black/45 px-1.5 py-1 text-[10px] leading-snug text-cyan-100"
                              />
                            </div>
                          )}

                          <textarea
                            rows={2}
                            value={shot.dialogue}
                            onChange={(e) =>
                              updateShotField(idx, { dialogue: e.target.value })
                            }
                            placeholder="本镜完整台词（5–15s）…"
                            className="w-full rounded border border-white/10 bg-black/40 px-1.5 py-1 text-[10px] text-amber-100"
                          />

                          <div className="flex items-center justify-between gap-2 text-[9px] text-slate-400">
                            <div className="flex items-center gap-1.5">
                              <span>
                                {shot.shotSize} · {shot.cameraMove} · {shot.emotion}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedShotDetails((prev) => ({
                                    ...prev,
                                    [idx]: !prev[idx],
                                  }))
                                }
                                className="rounded bg-white/8 px-1.5 py-0.5 text-[9px] text-cyan-300 hover:bg-white/15"
                              >
                                {isExpanded ? "收起镜头光影" : "镜头/光影/运镜"}
                              </button>
                            </div>
                            <label className="flex items-center gap-1 text-violet-300">
                              <input
                                type="checkbox"
                                checked={shot.needsLipSync !== false}
                                onChange={(e) =>
                                  updateShotField(idx, {
                                    needsLipSync: e.target.checked,
                                  })
                                }
                              />
                              LatentSync 口型同步
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          );
        })()}

        {/* Character Node Fields */}
        {node.data.nodeType === "character" && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">@别名</label>
                <input
                  value={(node.data as CharacterNodeData).alias}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      alias: e.target.value.replace(/^@/, ""),
                      name: e.target.value.replace(/^@/, ""),
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 font-mono text-xs text-amber-300"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">定位</label>
                <input
                  value={(node.data as CharacterNodeData).role}
                  onChange={(e) => updateNodeData(node.id, { role: e.target.value })}
                  className="w-full rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-[10px] text-slate-400">
                  外貌与骨相锁定词（10 维真人锁脸，修改自动标脏下游）
                </label>
                <button
                  type="button"
                  disabled={refiningChar}
                  onClick={async () => {
                    const cd = node.data as CharacterNodeData;
                    setRefiningChar(true);
                    const nextVar = charVariation + 1;
                    try {
                      const slotIndex = Math.max(
                        0,
                        assets.findIndex(
                          (a) => a.id === cd.assetId || a.alias === cd.alias
                        )
                      );
                      const res = await fetch("/api/agent/refine-character", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          projectId,
                          bookId: seasonPlan?.bookId,
                          name: cd.name,
                          alias: cd.alias,
                          role: cd.role,
                          genre: worldContext?.era || "都市动作悬疑微短剧",
                          worldContext,
                          slotIndex,
                          variationIndex: nextVar,
                          settings: runtimeSettings,
                        }),
                      });
                      const data = (await res.json()) as {
                        profile?: {
                          role: string;
                          personality?: string;
                          personalityAnchors?: string;
                          signatureProps?: string;
                          facialDna?: CharacterFacialDNA;
                          appearance: string;
                          outfit: string;
                          outfits?: CharacterOutfit[];
                          styleTags: string;
                          voiceId: string;
                        };
                        error?: string;
                      };
                      if (!res.ok || !data.profile) {
                        throw new Error(data.error ?? "细化失败");
                      }
                      setCharVariation(nextVar);
                      updateNodeData(node.id, {
                        role: data.profile.role,
                        personality: data.profile.personality,
                        personalityAnchors: data.profile.personalityAnchors,
                        signatureProps: data.profile.signatureProps,
                        facialDna: data.profile.facialDna ?? cd.facialDna,
                        appearance: data.profile.appearance,
                        outfit: data.profile.outfit,
                        outfits:
                          data.profile.outfits && data.profile.outfits.length > 0
                            ? data.profile.outfits
                            : cd.outfits,
                        defaultOutfitId:
                          data.profile.outfits?.[0]?.id ?? cd.defaultOutfitId,
                        styleTags: data.profile.styleTags,
                        voiceId: data.profile.voiceId,
                      });
                      const existing = assets.find(
                        (a) => a.id === cd.assetId || a.alias === cd.alias
                      );
                      if (existing) {
                        upsertAsset({
                          ...existing,
                          role: data.profile.role,
                          personality: data.profile.personality,
                          personalityAnchors: data.profile.personalityAnchors,
                          signatureProps: data.profile.signatureProps,
                          facialDna: data.profile.facialDna ?? existing.facialDna,
                          appearance: data.profile.appearance,
                          outfit: data.profile.outfit,
                          outfits:
                            data.profile.outfits && data.profile.outfits.length > 0
                              ? data.profile.outfits
                              : existing.outfits,
                          defaultOutfitId:
                            data.profile.outfits?.[0]?.id ?? existing.defaultOutfitId,
                          styleTags: data.profile.styleTags,
                          voiceId: data.profile.voiceId,
                        });
                      }
                      showToast(
                        "success",
                        `已为 @${cd.alias} 生成 10 维外貌锁脸、性格视觉锚点与多层次服装词`
                      );
                    } catch (err) {
                      showToast(
                        "error",
                        err instanceof Error ? err.message : "细化失败"
                      );
                    } finally {
                      setRefiningChar(false);
                    }
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded bg-fuchsia-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-fuchsia-200 hover:bg-fuchsia-500/35 disabled:opacity-50"
                >
                  {refiningChar ? (
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-2.5 w-2.5" />
                  )}
                  AI 10维细化(外貌+性格)
                </button>
              </div>
              <textarea
                rows={4}
                value={(node.data as CharacterNodeData).appearance}
                onChange={(e) => updateNodeData(node.id, { appearance: e.target.value })}
                className="w-full rounded-lg border border-white/12 bg-black/40 p-2 text-xs leading-relaxed text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">
                核心性格底色与情绪反差
              </label>
              <textarea
                rows={2}
                value={(node.data as CharacterNodeData).personality ?? ""}
                onChange={(e) => updateNodeData(node.id, { personality: e.target.value })}
                placeholder="如：外松内紧、表面吊儿郎当实则铁血警觉、护短重义…"
                className="w-full rounded-lg border border-white/12 bg-black/40 p-2 text-xs leading-relaxed text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 flex items-center justify-between text-[10px] text-fuchsia-300">
                <span>性格视觉锚点（眼神 / 微表情基调 / 体态 / 习惯动作）</span>
                <span className="rounded bg-fuchsia-500/15 px-1 py-0.5 text-[8px]">
                  自动注入所有分镜
                </span>
              </label>
              <textarea
                rows={3}
                value={(node.data as CharacterNodeData).personalityAnchors ?? ""}
                onChange={(e) =>
                  updateNodeData(node.id, { personalityAnchors: e.target.value })
                }
                placeholder="将性格翻译为镜头可拍的物理表现：常态眼神、站姿重心、微表情基调与习惯小动作…"
                className="w-full rounded-lg border border-fuchsia-500/30 bg-fuchsia-500/[0.05] p-2 text-xs leading-relaxed text-fuchsia-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">
                多层次服装锁定词（内搭/外衣/下装/鞋履与褶皱质感）
              </label>
              <textarea
                rows={2}
                value={(node.data as CharacterNodeData).outfit}
                onChange={(e) => updateNodeData(node.id, { outfit: e.target.value })}
                className="w-full rounded-lg border border-white/12 bg-black/40 p-2 text-xs leading-relaxed text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">
                标志性随身道具与印记（跨镜头锁细节）
              </label>
              <input
                value={(node.data as CharacterNodeData).signatureProps ?? ""}
                onChange={(e) =>
                  updateNodeData(node.id, { signatureProps: e.target.value })
                }
                placeholder="如：磨旧黑色电子表、胸口圆珠笔、右眉尾旧浅疤…"
                className="w-full rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 text-xs text-slate-100"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-[10px] text-slate-400">专属 LoRA 权重</label>
                <button
                  type="button"
                  disabled={loadingComfyLoras}
                  onClick={async () => {
                    setLoadingComfyLoras(true);
                    try {
                      const url = runtimeSettings.comfyui.serverUrl || "http://127.0.0.1:8188";
                      const res = await fetch(
                        `/api/comfyui/inventory?serverUrl=${encodeURIComponent(url)}`,
                        { cache: "no-store" }
                      );
                      const data = (await res.json()) as {
                        online?: boolean;
                        inventory?: { loras?: string[] };
                      };
                      const list = data.inventory?.loras ?? [];
                      setInstalledComfyLoras(list);
                      if (data.online) {
                        showToast("success", `已读取 ComfyUI 实装 LoRA 共 ${list.length} 个`);
                      } else {
                        showToast("error", "ComfyUI 当前离线，无法读取实装 LoRA");
                      }
                    } catch {
                      showToast("error", "读取 ComfyUI LoRA 清单失败");
                    } finally {
                      setLoadingComfyLoras(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-50"
                >
                  {loadingComfyLoras ? (
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  ) : (
                    <Cpu className="h-2.5 w-2.5" />
                  )}
                  读取 ComfyUI 实装 LoRA
                </button>
              </div>
              <input
                value={(node.data as CharacterNodeData).loraName}
                onChange={(e) => updateNodeData(node.id, { loraName: e.target.value })}
                className="w-full rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 font-mono text-[11px] text-white"
              />
              {installedComfyLoras.length > 0 && (
                <select
                  value=""
                  onChange={(e) => {
                    if (!e.target.value) return;
                    updateNodeData(node.id, { loraName: e.target.value });
                  }}
                  className="mt-1.5 w-full rounded-lg border border-cyan-500/30 bg-black/60 px-2 py-1 font-mono text-[10px] text-cyan-200"
                >
                  <option value="">
                    — 从 ComfyUI 已安装的 {installedComfyLoras.length} 个 LoRA 中选择 —
                  </option>
                  <option value="none">none（跳过 LoRA，直连写实底模）</option>
                  {installedComfyLoras.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </>
        )}

        {/* T2I Fields */}
        {node.data.nodeType === "t2i" && (
          <>
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[10px] text-slate-400">画面提示词（支持 @角色）</label>
                <div className="flex flex-wrap gap-1">
                  {assets.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => insertAlias("prompt", a.alias)}
                      className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] text-amber-300 hover:bg-amber-500/30"
                    >
                      +@{a.alias}
                    </button>
                  ))}
                </div>
              </div>
              <MentionTextarea
                rows={4}
                value={(node.data as T2INodeData).prompt}
                assets={assets}
                scenes={scenes}
                onChange={(val) => updateNodeData(node.id, { prompt: val })}
                placeholder="键入 @ 呼出角色圣经，键入 # 呼出场景圣经…"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">模型引擎</label>
                <select
                  value={(node.data as T2INodeData).model}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      model: e.target.value as T2INodeData["model"],
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-2 py-1.5 text-xs text-white"
                >
                  <option value="sandbox-flux">Sandbox Flux</option>
                  <option value="qwen-image">ComfyUI Qwen-Image 2512 (原生中文防撞脸)</option>
                  <option value="flux-dev">ComfyUI Flux.1 Dev</option>
                  <option value="sdxl-illustrious">ComfyUI SDXL Illustrious</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">画幅比例</label>
                <select
                  value={(node.data as T2INodeData).aspectRatio}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      aspectRatio: e.target.value as T2INodeData["aspectRatio"],
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-2 py-1.5 text-xs text-white"
                >
                  <option value="9:16">9:16 竖屏短剧</option>
                  <option value="16:9">16:9 横屏电影</option>
                  <option value="1:1">1:1 方形</option>
                </select>
              </div>
            </div>
            {/* Per-Shot Character Wardrobe Picker (v0.34) */}
            {compiledContext && compiledContext.matchedAssets.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.05] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold text-amber-200">
                    本镜出场角色着装切换（防全剧同款）
                  </span>
                  {compiledContext.matchedAssets.length >= 2 && (
                    <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-cyan-200">
                      多人同框自动多图锁脸
                    </span>
                  )}
                </div>
                {compiledContext.matchedAssets.map((ca) => {
                  const td = node.data as T2INodeData;
                  const outfitsList =
                    ca.outfits && ca.outfits.length > 0
                      ? ca.outfits
                      : [
                          {
                            id: "default",
                            name: "默认造型",
                            sceneContext: "默认",
                            description: ca.outfit,
                          },
                        ];
                  const selectedVal = td.characterOutfits?.[ca.alias] ?? "";
                  return (
                    <div key={ca.id} className="flex items-center gap-2">
                      <span className="w-16 shrink-0 truncate font-mono text-[10px] font-semibold text-amber-300">
                        @{ca.alias}
                      </span>
                      <select
                        value={selectedVal}
                        onChange={(e) => {
                          const nextMap = { ...(td.characterOutfits ?? {}) };
                          if (e.target.value) {
                            nextMap[ca.alias] = e.target.value;
                          } else {
                            delete nextMap[ca.alias];
                          }
                          updateNodeData(node.id, { characterOutfits: nextMap });
                        }}
                        className="min-w-0 flex-1 rounded-md border border-white/12 bg-black/60 px-2 py-1 text-[10px] text-slate-100 outline-none focus:border-amber-400"
                      >
                        <option value="">
                          自动默认（{outfitsList[0]?.name}）
                        </option>
                        {outfitsList.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name} · {o.sceneContext}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            )}
            {/* Prop Pixel-Lock & Camera Angle Preset (v0.37) */}
            <div className="space-y-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold text-emerald-200">
                  $道具像素锁 &amp; 多机位视角重拍
                </span>
              </div>
              {props.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {props.map((pr) => {
                    const td = node.data as T2INodeData;
                    const active = (td.propAliases ?? []).includes(pr.alias);
                    return (
                      <button
                        key={pr.id}
                        type="button"
                        onClick={() => {
                          const prevList = td.propAliases ?? [];
                          const nextList = active
                            ? prevList.filter((x) => x !== pr.alias)
                            : [...prevList, pr.alias];
                          updateNodeData(node.id, { propAliases: nextList });
                        }}
                        className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition ${
                          active
                            ? "border-emerald-400 bg-emerald-500/25 text-emerald-100"
                            : "border-white/10 bg-black/40 text-slate-400 hover:text-white"
                        }`}
                      >
                        ${pr.alias}
                      </button>
                    );
                  })}
                </div>
              )}
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">机位预设 (同源场景重拍)</label>
                <select
                  value={(node.data as T2INodeData).cameraAnglePreset ?? ""}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      cameraAnglePreset: (e.target.value || undefined) as T2INodeData["cameraAnglePreset"],
                    })
                  }
                  className="w-full rounded-md border border-white/12 bg-black/60 px-2 py-1 text-[10px] text-slate-100"
                >
                  <option value="">默认景别构图</option>
                  <option value="front">正面平视主视角</option>
                  <option value="side_45">45° 侧面近景机位</option>
                  <option value="over_shoulder">过肩反打机位 (OTS)</option>
                  <option value="high_angle">俯拍 25° 调度视角</option>
                  <option value="low_angle">仰拍 18° 张力视角</option>
                  <option value="prop_insert">核心道具/商品微距特写 (Insert)</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">随机种子 (Seed)</label>
                <input
                  type="number"
                  value={(node.data as T2INodeData).seed}
                  onChange={(e) =>
                    updateNodeData(node.id, { seed: Number(e.target.value) || 1 })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">LoRA 强度</label>
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  max={1.5}
                  value={(node.data as T2INodeData).loraStrength}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      loraStrength: Number(e.target.value) || 0.8,
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
            </div>
          </>
        )}

        {/* TTS Fields */}
        {node.data.nodeType === "tts" && (
          <>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">角色台词（真实语音合成）</label>
              <textarea
                rows={3}
                value={(node.data as TTSNodeData).dialogue}
                onChange={(e) => updateNodeData(node.id, { dialogue: e.target.value })}
                className="w-full rounded-lg border border-white/12 bg-black/40 p-2 text-xs text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">配音角色</label>
                <input
                  value={(node.data as TTSNodeData).speakerAlias}
                  onChange={(e) =>
                    updateNodeData(node.id, { speakerAlias: e.target.value })
                  }
                  placeholder="如 周东飞 / 李清芳 / 旁白"
                  className="w-full rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">声线音色</label>
                <select
                  value={(node.data as TTSNodeData).voiceProfile ?? "auto"}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      voiceProfile: e.target.value as TTSNodeData["voiceProfile"],
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-2 py-1.5 text-xs text-white"
                >
                  <option value="auto">自动按角色性别匹配</option>
                  <option value="male_deep">沉稳男声（保镖/硬汉）</option>
                  <option value="male_young">锐利青年男声（反派/少爷）</option>
                  <option value="female_crisp">清冷女声（大小姐/御姐）</option>
                  <option value="female_warm">自然温柔女声</option>
                  <option value="narrator">沉稳旁白声线</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">配音引擎</label>
                <select
                  value={(node.data as TTSNodeData).provider}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      provider: e.target.value as TTSNodeData["provider"],
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-2 py-1.5 text-xs text-white"
                >
                  <option value="local-speech">本机真实中文人声（极速）</option>
                  <option value="comfy-qwen3-tts">ComfyUI Qwen3-TTS 1.7B</option>
                  <option value="sandbox-wav">自动真实人声（兼容旧节点）</option>
                  <option value="cosyvoice">CosyVoice 自托管</option>
                  <option value="fish-speech">Fish Speech 自托管</option>
                  <option value="openai-tts">OpenAI TTS</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">情绪演技</label>
                <select
                  value={(node.data as TTSNodeData).emotion}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      emotion: e.target.value as TTSNodeData["emotion"],
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-2 py-1.5 text-xs text-white"
                >
                  {["冷静", "愤怒", "低语", "惊愕", "悲伤", "暧昧张力"].map((em) => (
                    <option key={em} value={em}>
                      {em}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">语速 ({(node.data as TTSNodeData).speed}x)</label>
              <input
                type="number"
                step={0.05}
                min={0.6}
                max={1.5}
                value={(node.data as TTSNodeData).speed}
                onChange={(e) =>
                  updateNodeData(node.id, { speed: Number(e.target.value) || 1 })
                }
                className="w-full rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 font-mono text-xs text-white"
              />
            </div>
          </>
        )}

        {/* I2V Fields */}
        {node.data.nodeType === "i2v" && (
          <>
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[10px] text-slate-400">动态运镜 Prompt</label>
                <div className="flex flex-wrap gap-1">
                  {assets.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => insertAlias("prompt", a.alias)}
                      className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] text-amber-300"
                    >
                      +@{a.alias}
                    </button>
                  ))}
                </div>
              </div>
              <MentionTextarea
                rows={3}
                value={(node.data as I2VNodeData).prompt}
                assets={assets}
                scenes={scenes}
                onChange={(val) => updateNodeData(node.id, { prompt: val })}
                placeholder="键入 @ 呼出角色圣经，键入 # 呼出场景圣经…"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">视频模型</label>
                <select
                  value={(node.data as I2VNodeData).model}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      model: e.target.value as I2VNodeData["model"],
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-2 py-1.5 text-xs text-white"
                >
                  <option value="sandbox-wan22">Sandbox Wan2.2</option>
                  <option value="comfy-wan22-14b">ComfyUI Wan2.2 14B (单图/S2V无限续拍)</option>
                  <option value="comfy-wan-camera">ComfyUI Wan 2.2 Fun Camera (真3D推拉环绕)</option>
                  <option value="comfy-wan-flf2v">ComfyUI Wan 2.1 FLF2V (双图首尾帧)</option>
                  <option value="comfy-wan-vace">ComfyUI Wan 2.1 VACE (多图参考生视频)</option>
                  <option value="comfy-ltx2">ComfyUI LTX-2</option>
                  <option value="cloud-api">云端商业 API</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">电影运镜</label>
                <select
                  value={(node.data as I2VNodeData).cameraMove}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      cameraMove: e.target.value as I2VNodeData["cameraMove"],
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-2 py-1.5 text-xs text-white"
                >
                  {["推镜", "拉镜", "左摇", "右摇", "环绕", "固定"].map((cm) => (
                    <option key={cm} value={cm}>
                      {cm}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">
                  分镜时长 (3–300s · 单镜续拍)
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={3}
                  max={300}
                  value={(node.data as I2VNodeData).durationSec}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      durationSec: Math.min(300, Math.max(3, Number(e.target.value) || 8)),
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">Seed</label>
                <input
                  type="number"
                  value={(node.data as I2VNodeData).seed}
                  onChange={(e) =>
                    updateNodeData(node.id, { seed: Number(e.target.value) || 1 })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">连贯策略</label>
                <select
                  value={(node.data as I2VNodeData).continuityMode ?? "cut"}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      continuityMode: e.target.value as I2VNodeData["continuityMode"],
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-1.5 py-1 text-[10px] text-white"
                >
                  <option value="cut">切镜</option>
                  <option value="extend_single_shot">单镜潜空间续拍</option>
                  <option value="flf2v_bridge">FLF2V 首尾桥接</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">运镜速度</label>
                <input
                  type="number"
                  step={0.1}
                  min={0.2}
                  max={2.0}
                  value={(node.data as I2VNodeData).cameraSpeed ?? 1.0}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      cameraSpeed: Math.min(2.0, Math.max(0.2, Number(e.target.value) || 1.0)),
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/40 px-2 py-1 font-mono text-[10px] text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">声音桥</label>
                <select
                  value={(node.data as I2VNodeData).audioBridge ?? "none"}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      audioBridge: e.target.value as I2VNodeData["audioBridge"],
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-1.5 py-1 text-[10px] text-white"
                >
                  <option value="none">直切</option>
                  <option value="j_cut">J-Cut 声先入</option>
                  <option value="l_cut">L-Cut 声延续</option>
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-[11px] text-slate-200">
              <input
                type="checkbox"
                checked={(node.data as I2VNodeData).useLightningLora}
                onChange={(e) =>
                  updateNodeData(node.id, { useLightningLora: e.target.checked })
                }
              />
              启用 4步 Lightning 蒸馏加速 LoRA（降本 5x）
            </label>
          </>
        )}

        {/* LipSync Fields */}
        {node.data.nodeType === "lipsync" && (
          <>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">对口型引擎</label>
              <select
                value={(node.data as LipSyncNodeData).model}
                onChange={(e) =>
                  updateNodeData(node.id, {
                    model: e.target.value as LipSyncNodeData["model"],
                  })
                }
                className="w-full rounded-lg border border-white/12 bg-black/60 px-2 py-1.5 text-xs text-white"
              >
                <option value="sandbox-lipsync">Sandbox FFmpeg 对齐</option>
                <option value="comfy-latentsync">ComfyUI LatentSync 1.5</option>
                <option value="comfy-musetalk">ComfyUI MuseTalk</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">
                口型同步强度 ({(node.data as LipSyncNodeData).syncStrength})
              </label>
              <input
                type="range"
                min={0.5}
                max={2.0}
                step={0.1}
                value={(node.data as LipSyncNodeData).syncStrength}
                onChange={(e) =>
                  updateNodeData(node.id, {
                    syncStrength: Number(e.target.value),
                  })
                }
                className="w-full accent-violet-500"
              />
            </div>
            <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-[11px] text-slate-200">
              <input
                type="checkbox"
                checked={(node.data as LipSyncNodeData).enhanceFace}
                onChange={(e) =>
                  updateNodeData(node.id, { enhanceFace: e.target.checked })
                }
              />
              开启嘴部细节与面部超分修复
            </label>
          </>
        )}

        {/* Upscale Fields */}
        {node.data.nodeType === "upscale" && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">目标分辨率</label>
                <select
                  value={(node.data as UpscaleNodeData).targetResolution}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      targetResolution: e.target
                        .value as UpscaleNodeData["targetResolution"],
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-2 py-1.5 text-xs text-white"
                >
                  <option value="1080p">1080p 竖屏高清</option>
                  <option value="2k">2K 影院超清</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">目标帧率 (RIFE)</label>
                <select
                  value={(node.data as UpscaleNodeData).targetFps}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      targetFps: Number(e.target.value) as 24 | 60,
                    })
                  }
                  className="w-full rounded-lg border border-white/12 bg-black/60 px-2 py-1.5 text-xs text-white"
                >
                  <option value={24}>24fps 电影感</option>
                  <option value={60}>60fps 丝滑补帧</option>
                </select>
              </div>
            </div>
          </>
        )}

        {/* QC Fields */}
        {node.data.nodeType === "qc" && (
          <>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">
                一致性通过阈值 ({(node.data as QCNodeData).threshold}分)
              </label>
              <input
                type="range"
                min={60}
                max={95}
                value={(node.data as QCNodeData).threshold}
                onChange={(e) =>
                  updateNodeData(node.id, { threshold: Number(e.target.value) })
                }
                className="w-full accent-emerald-500"
              />
            </div>
            <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-[11px] text-slate-200">
              <input
                type="checkbox"
                checked={(node.data as QCNodeData).autoRetry}
                onChange={(e) =>
                  updateNodeData(node.id, { autoRetry: e.target.checked })
                }
              />
              低于阈值自动换 Seed 重抽（Self-Healing）
            </label>
          </>
        )}

        {/* Timeline Fields */}
        {node.data.nodeType === "timeline" && (
          <div>
            <label className="mb-1 block text-[10px] text-slate-400">成片导出标题</label>
            <input
              value={(node.data as TimelineNodeData).projectTitle}
              onChange={(e) =>
                updateNodeData(node.id, { projectTitle: e.target.value })
              }
              className="w-full rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 text-xs text-white"
            />
          </div>
        )}

        {/* Compiled @Asset Prompt Preview */}
        {(node.data.nodeType === "character" ||
          node.data.nodeType === "t2i" ||
          node.data.nodeType === "i2v") && (
          <div className="space-y-2 rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 text-[10px] font-bold text-cyan-200">
                <Cpu className="h-3 w-3" /> 全局 LoRA / 运镜配方快捷套用
              </span>
              <button
                type="button"
                onClick={() =>
                  openLibrary(
                    node.data.nodeType === "i2v" ? "cameraPresets" : "loras"
                  )
                }
                className="text-[10px] text-amber-300 hover:underline"
              >
                打开完整库 →
              </button>
            </div>

            {globalLibrary && globalLibrary.loras.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {globalLibrary.loras.slice(0, 3).map((lora) => (
                  <button
                    key={lora.id}
                    type="button"
                    onClick={() =>
                      void applyGlobalLoraToSelectedNode(lora, node.id)
                    }
                    className="rounded-md border border-cyan-500/30 bg-black/40 px-2 py-1 text-[10px] text-cyan-200 hover:bg-cyan-500/20"
                  >
                    + LoRA: {lora.name.slice(0, 12)}
                  </button>
                ))}
              </div>
            )}

            {(node.data.nodeType === "i2v" || node.data.nodeType === "t2i") &&
              globalLibrary &&
              globalLibrary.cameraPresets.length > 0 && (
                <div className="space-y-1 pt-1">
                  <div className="flex items-center gap-1 text-[10px] text-fuchsia-300">
                    <Camera className="h-3 w-3" /> 爆款运镜配方
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {globalLibrary.cameraPresets.slice(0, 3).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          void applyGlobalCameraPresetToSelectedNode(
                            preset,
                            node.id
                          )
                        }
                        className="rounded-md border border-fuchsia-500/30 bg-black/40 px-2 py-1 text-[10px] text-fuchsia-200 hover:bg-fuchsia-500/20"
                      >
                        ⚡ {preset.name.slice(0, 12)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
          </div>
        )}

        {compiledContext && (
          <div className="space-y-1.5 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
            <div className="text-[10px] font-bold text-amber-300">
              @角色 / #场景 / 全局语境编译注入预览
            </div>
            <div className="text-[11px] leading-relaxed text-slate-200">
              {compiledContext.compiledPrompt}
            </div>
            {compiledContext.loraList.length > 0 && (
              <div className="font-mono text-[10px] text-amber-200/80">
                挂载 LoRA: {compiledContext.loraList.join(", ")}
              </div>
            )}
          </div>
        )}

        {(node.data.nodeType === "t2i" || node.data.nodeType === "i2v") &&
          node.data.output?.compiledPrompt && (
            <div className="space-y-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
              <div className="flex items-center justify-between text-[10px] font-bold text-emerald-300">
                <span>实际下发给模型的最终高遵循 Prompt</span>
                <span className="font-mono text-[9px] text-emerald-400/80">
                  {node.data.output.compiledPrompt.length} 字符
                </span>
              </div>
              <div className="max-h-40 overflow-y-auto whitespace-pre-wrap text-[11px] leading-relaxed text-slate-200">
                {node.data.output.compiledPrompt}
              </div>
            </div>
          )}

        {/* ComfyUI API JSON Live Mapping Preview */}
        {comfyPreview && (
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setShowComfyJson((v) => !v)}
              className="flex w-full items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] font-medium text-slate-200 hover:bg-white/[0.08]"
            >
              <span className="flex items-center gap-1.5">
                <Code2 className="h-3.5 w-3.5 text-cyan-400" />
                预览 ComfyUI API JSON 映射
              </span>
              <span className="text-[10px] text-slate-400">
                {showComfyJson ? "收起" : "展开"}
              </span>
            </button>
            {showComfyJson && (
              <pre className="max-h-56 overflow-auto rounded-lg border border-white/10 bg-black/70 p-2.5 font-mono text-[10px] text-cyan-200">
                {JSON.stringify(comfyPreview, null, 2)}
              </pre>
            )}
          </div>
        )}
      </div>
      )}
    </aside>
  );
}
