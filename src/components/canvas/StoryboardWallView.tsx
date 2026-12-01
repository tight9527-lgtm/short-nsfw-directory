"use client";

import React, { useMemo } from "react";
import {
  Clapperboard,
  Crosshair,
  FileSpreadsheet,
  FileText,
  Film,
  GitBranch,
  Image as ImageIcon,
  Mic,
  Play,
  RefreshCw,
  RotateCw,
  Sparkles,
  Volume2,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import { getDirectorPreset } from "@/lib/directors/presets";
import {
  exportStoryboardToCsv,
  exportStoryboardToMarkdown,
} from "@/lib/export/storyboard";
import type {
  I2VNodeData,
  ScriptNodeData,
  ShotSpec,
  T2INodeData,
  TTSNodeData,
  WorkflowNode,
} from "@/types/workflow";

interface EnrichedShotCard {
  shotIndex: number;
  shot?: ShotSpec;
  t2iNode?: WorkflowNode;
  ttsNode?: WorkflowNode;
  i2vNode?: WorkflowNode;
  lipNode?: WorkflowNode;
  imageUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  title: string;
  dialogue: string;
  durationSec: number;
  shotSize: string;
  cameraMove: string;
  emotion: string;
  aliases: string[];
  propAliases: string[];
  sceneAlias?: string;
  continuityMode?: ShotSpec["continuityMode"];
  audioBridge?: ShotSpec["audioBridge"];
  needsLipSync: boolean;
}

export function StoryboardWallView() {
  const projectName = useStudioStore((s) => s.projectName);
  const nodes = useStudioStore((s) => s.nodes);
  const edges = useStudioStore((s) => s.edges);
  const worldContext = useStudioStore((s) => s.worldContext);
  const isRunning = useStudioStore((s) => s.isRunning);
  const updateNodeData = useStudioStore((s) => s.updateNodeData);
  const selectNode = useStudioStore((s) => s.selectNode);
  const setCanvasViewMode = useStudioStore((s) => s.setCanvasViewMode);
  const runWorkflow = useStudioStore((s) => s.runWorkflow);
  const forkBranchNode = useStudioStore((s) => s.forkBranchNode);
  const syncStoryboardToCanvas = useStudioStore((s) => s.syncStoryboardToCanvas);
  const openImageLightbox = useStudioStore((s) => s.openImageLightbox);
  const showToast = useStudioStore((s) => s.showToast);

  const activeDirector = getDirectorPreset(worldContext?.directorStyleId);

  const scriptNode = useMemo(
    () => nodes.find((n) => n.data.nodeType === "script"),
    [nodes]
  );
  const sd = scriptNode?.data as ScriptNodeData | undefined;
  const storyboardShots = useMemo(
    () =>
      sd?.storyboardShots && sd.storyboardShots.length > 0
        ? sd.storyboardShots
        : sd?.output?.shots ?? [],
    [sd]
  );

  const cards = useMemo<EnrichedShotCard[]>(() => {
    const t2iNodes = nodes.filter((n) => n.data.nodeType === "t2i");
    const ttsNodes = nodes.filter((n) => n.data.nodeType === "tts");
    const i2vNodes = nodes.filter((n) => n.data.nodeType === "i2v");
    const lipNodes = nodes.filter((n) => n.data.nodeType === "lipsync");

    const indices = new Set<number>();
    storyboardShots.forEach((s) => indices.add(s.shotIndex));
    t2iNodes.forEach((n) => indices.add((n.data as T2INodeData).shotIndex));
    i2vNodes.forEach((n) => indices.add((n.data as I2VNodeData).shotIndex));

    const sorted = Array.from(indices).sort((a, b) => a - b);

    return sorted.map((idx) => {
      const shot = storyboardShots.find((s) => s.shotIndex === idx);
      const t2iNode = t2iNodes.find(
        (n) => (n.data as T2INodeData).shotIndex === idx && n.data.isWinner !== false
      ) ?? t2iNodes.find((n) => (n.data as T2INodeData).shotIndex === idx);
      const ttsNode = ttsNodes.find((n) => (n.data as TTSNodeData).shotIndex === idx);
      const i2vNode = i2vNodes.find(
        (n) => (n.data as I2VNodeData).shotIndex === idx && n.data.isWinner !== false
      ) ?? i2vNodes.find((n) => (n.data as I2VNodeData).shotIndex === idx);

      const lipNode = i2vNode
        ? lipNodes.find((ln) =>
            edges.some((e) => e.source === i2vNode.id && e.target === ln.id)
          )
        : undefined;

      const videoUrl =
        lipNode?.data.output?.videoUrl ?? i2vNode?.data.output?.videoUrl;
      const imageUrl =
        t2iNode?.data.output?.imageUrl ??
        i2vNode?.data.output?.posterUrl ??
        lipNode?.data.output?.posterUrl;
      const audioUrl = ttsNode?.data.output?.audioUrl;

      const t2iData = t2iNode?.data as T2INodeData | undefined;
      const ttsData = ttsNode?.data as TTSNodeData | undefined;
      const i2vData = i2vNode?.data as I2VNodeData | undefined;

      return {
        shotIndex: idx,
        shot,
        t2iNode,
        ttsNode,
        i2vNode,
        lipNode,
        imageUrl,
        videoUrl,
        audioUrl,
        title: shot?.title || t2iData?.label || `分镜 S${idx}`,
        dialogue: shot?.dialogue ?? ttsData?.dialogue ?? "",
        durationSec: shot?.estimatedDurationSec ?? i2vData?.durationSec ?? 8,
        shotSize: shot?.shotSize ?? "中景",
        cameraMove: shot?.cameraMove ?? i2vData?.cameraMove ?? "推镜",
        emotion: shot?.emotion ?? ttsData?.emotion ?? "冷静",
        aliases: shot?.characterAliases ?? (ttsData?.speakerAlias ? [ttsData.speakerAlias] : []),
        propAliases: shot?.propAliases ?? t2iData?.propAliases ?? [],
        sceneAlias: shot?.sceneAlias,
        continuityMode: shot?.continuityMode ?? i2vData?.continuityMode,
        audioBridge: shot?.audioBridge ?? i2vData?.audioBridge,
        needsLipSync: Boolean(
          lipNode || (shot?.needsLipSync !== false && (shot?.dialogue || ttsData?.dialogue)?.trim())
        ),
      };
    });
  }, [nodes, edges, storyboardShots]);

  const totalSec = cards
    .reduce((acc, c) => acc + (Number(c.durationSec) || 8), 0)
    .toFixed(1);

  const patchShot = (shotIndex: number, patch: Partial<ShotSpec>) => {
    if (!scriptNode) return;
    if (storyboardShots.length > 0) {
      const next = storyboardShots.map((s) =>
        s.shotIndex === shotIndex ? { ...s, ...patch } : s
      );
      updateNodeData(scriptNode.id, { storyboardShots: next });
    }
    // Also mirror dialogue & duration live to paired TTS / I2V nodes for instant bidirectional sync
    const card = cards.find((c) => c.shotIndex === shotIndex);
    if (patch.dialogue !== undefined && card?.ttsNode) {
      updateNodeData(card.ttsNode.id, { dialogue: patch.dialogue });
    }
    if (patch.estimatedDurationSec !== undefined && card?.i2vNode) {
      updateNodeData(card.i2vNode.id, { durationSec: patch.estimatedDurationSec });
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#090b12]">
      {/* Storyboard Wall Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0d1019] px-5 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-sm font-bold text-white">
            <Clapperboard className="h-4 w-4 text-fuchsia-400" />
            <span>分镜故事板墙 · {projectName}</span>
          </div>
          <span className="rounded-md bg-white/8 px-2 py-0.5 font-mono text-[11px] text-slate-300">
            共 {cards.length} 镜 · {totalSec}s
          </span>
          {activeDirector && (
            <span className="inline-flex items-center gap-1 rounded-md border border-fuchsia-500/35 bg-fuchsia-500/15 px-2 py-0.5 text-[11px] font-semibold text-fuchsia-200">
              <Sparkles className="h-3 w-3" />
              {activeDirector.name} · {activeDirector.lane}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {storyboardShots.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => {
                  const csv = exportStoryboardToCsv(storyboardShots);
                  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `${projectName || "storyboard"}_分镜表.csv`;
                  a.click();
                  URL.revokeObjectURL(url);
                  showToast("success", `已导出 CSV 剧组拍摄表（${storyboardShots.length} 镜）`);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> 导出 CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  const md = exportStoryboardToMarkdown({
                    title: projectName || "DramaFlow",
                    genre: sd?.genre,
                    shots: storyboardShots,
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
                  showToast("success", `已导出 Markdown 分镜拍摄单（${storyboardShots.length} 镜）`);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25"
              >
                <FileText className="h-3.5 w-3.5" /> 导出 MD
              </button>
            </>
          )}
          {scriptNode && (
            <button
              type="button"
              onClick={() => syncStoryboardToCanvas(scriptNode.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/30"
            >
              <RefreshCw className="h-3.5 w-3.5" /> 同步至画布节点
            </button>
          )}
          <button
            type="button"
            disabled={isRunning}
            onClick={() => void runWorkflow("all", undefined, false)}
            className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3 py-1.5 text-[11px] font-bold text-white hover:brightness-110 disabled:opacity-45"
          >
            <Play className="h-3.5 w-3.5" /> 批量渲染全部镜头
          </button>
        </div>
      </div>

      {/* Responsive Storyboard Card Grid */}
      <div className="flex-1 overflow-y-auto p-5">
        {cards.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-400">
            <Film className="h-10 w-10 text-slate-600" />
            <p className="text-sm font-medium">当前分集暂无分镜卡片</p>
            <p className="text-xs text-slate-500">
              请在右侧「剧本节点」运行多 Agent 精修拆解，或点击顶部「新建」导入小说一键成片
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {cards.map((card) => (
              <div
                key={card.shotIndex}
                className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#111420] shadow-lg transition hover:border-violet-400/40"
              >
                {/* Visual Preview (Video or Keyframe Image — Double-click to Lightbox) */}
                <div className="relative aspect-video w-full overflow-hidden bg-black/70">
                  {card.videoUrl ? (
                    <video
                      src={card.videoUrl}
                      poster={card.imageUrl}
                      controls
                      muted
                      loop
                      playsInline
                      className="h-full w-full object-contain"
                    />
                  ) : card.imageUrl ? (
                    <img
                      src={card.imageUrl}
                      alt={card.title}
                      onDoubleClick={() =>
                        openImageLightbox({
                          src: card.imageUrl!,
                          title: `S${card.shotIndex} · ${card.title}`,
                          subtitle: `${card.shotSize} · ${card.cameraMove} · ${card.durationSec}s`,
                        })
                      }
                      title="双击弹窗完整预览高清关键帧"
                      className="h-full w-full cursor-zoom-in object-cover transition hover:brightness-110"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-slate-500">
                      <ImageIcon className="h-7 w-7 opacity-40" />
                      <span className="text-[11px]">待渲染关键帧与动态视频</span>
                    </div>
                  )}

                  {/* Top Overlay Badges */}
                  <div className="pointer-events-none absolute left-2 top-2 flex flex-wrap items-center gap-1">
                    <span className="rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                      S{card.shotIndex}
                    </span>
                    <span className="rounded-md bg-violet-600/85 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      {card.shotSize} · {card.cameraMove}
                    </span>
                    {card.needsLipSync && (
                      <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-600/85 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                        <Mic className="h-2.5 w-2.5" /> 口型同步
                      </span>
                    )}
                  </div>

                  {/* Right Duration Input */}
                  <div className="absolute right-2 top-2 flex items-center gap-1 rounded-md bg-black/80 px-1.5 py-0.5">
                    <input
                      type="number"
                      min={3}
                      max={300}
                      step={0.5}
                      value={card.durationSec}
                      onChange={(e) =>
                        patchShot(card.shotIndex, {
                          estimatedDurationSec: Math.min(
                            300,
                            Math.max(3, Number(e.target.value) || 8)
                          ),
                        })
                      }
                      className="w-10 bg-transparent text-center font-mono text-[10px] font-bold text-cyan-300 outline-none"
                    />
                    <span className="font-mono text-[9px] text-slate-400">s</span>
                  </div>
                </div>

                {/* Card Body */}
                <div className="flex flex-1 flex-col space-y-2 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-bold text-white">
                      {card.title}
                    </span>
                    <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200">
                      {card.emotion}
                    </span>
                  </div>

                  {/* @character, #scene, $prop & continuity Chips */}
                  <div className="flex flex-wrap gap-1 text-[10px]">
                    {card.aliases.map((a) => (
                      <span
                        key={a}
                        className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-amber-300"
                      >
                        @{a}
                      </span>
                    ))}
                    {card.propAliases.map((p) => (
                      <span
                        key={p}
                        className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-emerald-300"
                      >
                        ${p}
                      </span>
                    ))}
                    {card.sceneAlias && (
                      <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-cyan-300">
                        #{card.sceneAlias}
                      </span>
                    )}
                    {card.continuityMode === "extend_single_shot" && (
                      <span className="rounded bg-fuchsia-500/15 px-1.5 py-0.5 text-fuchsia-200">
                        潜空间续拍
                      </span>
                    )}
                    {card.audioBridge && card.audioBridge !== "none" && (
                      <span className="rounded bg-violet-500/15 px-1.5 py-0.5 uppercase text-violet-200">
                        {card.audioBridge.replace("_", "-")}
                      </span>
                    )}
                  </div>

                  {/* Editable Dialogue (Bidirectional Sync) */}
                  <textarea
                    rows={2}
                    value={card.dialogue}
                    onChange={(e) =>
                      patchShot(card.shotIndex, { dialogue: e.target.value })
                    }
                    placeholder="本镜角色台词（修改后自动同步至画布配音节点）…"
                    className="w-full rounded-lg border border-white/10 bg-black/45 px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-100 placeholder-slate-500 outline-none focus:border-fuchsia-400"
                  />

                  {card.shot?.lightingSpec && (
                    <div className="line-clamp-2 text-[10px] leading-snug text-slate-400">
                      <span className="text-cyan-300">光影/焦段：</span>
                      {card.shot.lensSpec ? `${card.shot.lensSpec} · ` : ""}
                      {card.shot.lightingSpec}
                    </div>
                  )}

                  {card.audioUrl && (
                    <div className="flex items-center gap-1.5 rounded-lg border border-white/8 bg-black/35 px-2 py-1">
                      <Volume2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                      <audio src={card.audioUrl} controls className="h-6 w-full" />
                    </div>
                  )}

                  {/* Quick Production Actions */}
                  <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-white/8 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        const target = card.i2vNode ?? card.t2iNode ?? scriptNode;
                        if (target) selectNode(target.id);
                        setCanvasViewMode("graph");
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/12 px-2 py-1 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/25"
                    >
                      <Crosshair className="h-3 w-3" /> 画布定位
                    </button>
                    {card.t2iNode && (
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() =>
                          void runWorkflow("single", card.t2iNode!.id, true)
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/12 px-2 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-35"
                      >
                        <RotateCw className="h-3 w-3" /> 重拍图
                      </button>
                    )}
                    {card.i2vNode && (
                      <>
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={() =>
                            void runWorkflow("single", card.i2vNode!.id, true)
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-fuchsia-500/30 bg-fuchsia-500/12 px-2 py-1 text-[10px] font-semibold text-fuchsia-200 hover:bg-fuchsia-500/25 disabled:opacity-35"
                        >
                          <Film className="h-3 w-3" /> 重拍片
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            forkBranchNode(card.i2vNode!.id, {
                              branchLabel: `S${card.shotIndex} 备选分支`,
                            });
                            setCanvasViewMode("graph");
                          }}
                          title="创建 A/B 对比分支并在画布中查看"
                          className="ml-auto inline-flex items-center gap-1 rounded-md border border-white/12 bg-white/[0.05] px-2 py-1 text-[10px] text-slate-300 hover:bg-white/12"
                        >
                          <GitBranch className="h-3 w-3" /> A/B分支
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
