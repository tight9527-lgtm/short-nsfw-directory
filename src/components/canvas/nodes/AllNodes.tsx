"use client";

import React from "react";
import type { NodeProps, NodeTypes } from "@xyflow/react";
import {
  Clapperboard,
  FileText,
  Film,
  Image as ImageIcon,
  Layers,
  Mic,
  Play,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Volume2,
  Wand2,
} from "lucide-react";
import type {
  CharacterNodeData,
  I2VNodeData,
  IteratorNodeData,
  LipSyncNodeData,
  QCNodeData,
  ScriptNodeData,
  T2INodeData,
  TimelineNodeData,
  TTSNodeData,
  UpscaleNodeData,
} from "@/types/workflow";
import { BaseNodeCard } from "./BaseNodeCard";
import { useStudioStore } from "@/store/useStudioStore";
import { useVideoPool } from "@/lib/media/videoPool";

export const ScriptNode = React.memo(function ScriptNode({
  id,
  data,
  selected,
}: NodeProps) {
  const d = data as unknown as ScriptNodeData;
  const shots =
    d.storyboardShots && d.storyboardShots.length > 0
      ? d.storyboardShots
      : d.output?.shots ?? [];
  const totalSec = shots
    .reduce((acc, s) => acc + (s.estimatedDurationSec || 8), 0)
    .toFixed(1);
  const lipCount = shots.filter(
    (s) => s.needsLipSync !== false && Boolean(s.dialogue?.trim())
  ).length;

  return (
    <BaseNodeCard
      id={id}
      nodeType="script"
      data={d}
      selected={selected}
      accentColor="#A855F7"
      icon={<FileText className="h-3.5 w-3.5" />}
      widthClass="w-[330px]"
    >
      <div className="flex items-center justify-between text-[10px] text-slate-400">
        <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-purple-300">
          {d.genre}
        </span>
        <span>
          {shots.length > 0
            ? `${shots.length} 镜 · 总计 ${totalSec}s · ${lipCount} 口型`
            : `目标分镜：${d.shotCount} 镜 (5–15s/镜)`}
        </span>
      </div>
      <p className="line-clamp-3 rounded-lg bg-black/35 p-2 text-[11px] leading-relaxed text-slate-300">
        {d.storyInput}
      </p>
      {shots.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-purple-500/20 bg-purple-500/5 p-2">
          <div className="flex items-center justify-between text-[10px] font-semibold text-purple-300">
            <span>5–15s 详细分镜脚本 ({shots.length})</span>
            <span className="text-[9px] text-violet-300">点击右侧可编辑全镜</span>
          </div>
          {shots.slice(0, 4).map((s) => (
            <div
              key={s.id}
              className="space-y-0.5 rounded bg-black/35 px-1.5 py-1 text-[10px]"
            >
              <div className="flex items-center justify-between gap-1 text-slate-200">
                <span className="truncate font-semibold">
                  S{s.shotIndex} [{s.shotSize}/{s.cameraMove}] {s.title}
                </span>
                <span className="shrink-0 font-mono text-[9px] text-cyan-300">
                  {s.estimatedDurationSec}s
                  {s.needsLipSync !== false && s.dialogue?.trim() ? " · 口型" : ""}
                </span>
              </div>
              {s.dialogue && (
                <div className="truncate text-[9px] text-slate-400">
                  {s.sceneAlias ? `#${s.sceneAlias} · ` : ""}“{s.dialogue}”
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </BaseNodeCard>
  );
});

export const CharacterNode = React.memo(function CharacterNode({
  id,
  data,
  selected,
}: NodeProps) {
  const d = data as unknown as CharacterNodeData;
  const openImageLightbox = useStudioStore((s) => s.openImageLightbox);

  return (
    <BaseNodeCard
      id={id}
      nodeType="character"
      data={d}
      selected={selected}
      accentColor="#F59E0B"
      icon={<UserCheck className="h-3.5 w-3.5" />}
      widthClass="w-[290px]"
    >
      {d.output?.imageUrl ? (
        <div
          onDoubleClick={(e) => {
            e.stopPropagation();
            openImageLightbox({
              src: d.output!.imageUrl!,
              title: `角色圣经 · @${d.alias}`,
              subtitle: `${d.role} · ${d.appearance.slice(0, 60)}`,
            });
          }}
          title="双击弹窗完整预览原图"
          className="nodrag group relative cursor-zoom-in overflow-hidden rounded-lg border border-white/10"
        >
          <img
            src={d.output.imageUrl}
            alt={d.name}
            className="h-28 w-full object-cover transition group-hover:brightness-110"
          />
          <span className="pointer-events-none absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[9px] text-slate-200 opacity-0 transition group-hover:opacity-100">
            双击完整预览
          </span>
        </div>
      ) : (
        <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-amber-500/30 bg-amber-500/5 text-[11px] text-amber-200/80">
          运行生成三视图视觉锚点
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono font-semibold text-amber-300">
          @{d.alias}
        </span>
        <span className="rounded bg-white/8 px-1.5 py-0.5 text-slate-300">
          {d.role}
        </span>
      </div>
      <div className="line-clamp-2 text-[10px] text-slate-400">
        {d.appearance} · {d.outfit}
      </div>
      {(d.personalityAnchors || d.personality) && (
        <div className="line-clamp-1 rounded bg-fuchsia-500/10 px-1.5 py-0.5 text-[9px] text-fuchsia-200/90">
          性格锚点：{d.personalityAnchors || d.personality}
        </div>
      )}
      <div className="truncate font-mono text-[10px] text-slate-500">
        LoRA: {d.loraName || "未绑定"}
      </div>
    </BaseNodeCard>
  );
});

export const IteratorNode = React.memo(function IteratorNode({
  id,
  data,
  selected,
}: NodeProps) {
  const d = data as unknown as IteratorNodeData;
  const expandIteratorShots = useStudioStore((s) => s.expandIteratorShots);

  return (
    <BaseNodeCard
      id={id}
      nodeType="iterator"
      data={d}
      selected={selected}
      accentColor="#3B82F6"
      icon={<Layers className="h-3.5 w-3.5" />}
      widthClass="w-[260px]"
    >
      <div className="text-[11px] text-slate-300">
        {d.output?.summary ?? "接收上游分镜数组，一键扇出并行生成链路"}
      </div>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          expandIteratorShots(id);
        }}
        className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-500/20 py-1.5 text-[11px] font-semibold text-blue-200 hover:bg-blue-500/35"
      >
        <Sparkles className="h-3.5 w-3.5" /> 扇出展开分镜流 (Fan-out)
      </button>
    </BaseNodeCard>
  );
});

export const T2INode = React.memo(function T2INode({
  id,
  data,
  selected,
}: NodeProps) {
  const d = data as unknown as T2INodeData;
  const openImageLightbox = useStudioStore((s) => s.openImageLightbox);

  return (
    <BaseNodeCard
      id={id}
      nodeType="t2i"
      data={d}
      selected={selected}
      accentColor="#10B981"
      icon={<ImageIcon className="h-3.5 w-3.5" />}
      widthClass="w-[305px]"
      canFork
    >
      {d.output?.imageUrl ? (
        <div
          onDoubleClick={(e) => {
            e.stopPropagation();
            openImageLightbox({
              src: d.output!.imageUrl!,
              title: d.label,
              subtitle: `${d.aspectRatio} · Seed ${d.seed} · ${d.model}`,
            });
          }}
          title="双击弹窗完整预览原图"
          className="nodrag group relative cursor-zoom-in overflow-hidden rounded-lg border border-white/10 bg-black/50"
        >
          <img
            src={d.output.imageUrl}
            alt={d.label}
            className="h-40 w-full object-cover transition group-hover:brightness-110"
          />
          <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[9px] text-slate-200 opacity-0 transition group-hover:opacity-100">
            双击完整预览
          </span>
          <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
            {d.aspectRatio} · Seed {d.seed}
          </span>
        </div>
      ) : (
        <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-emerald-500/25 bg-emerald-500/5 text-[11px] text-emerald-300/70">
          待生成关键帧 ({d.model})
        </div>
      )}
      <p className="line-clamp-2 text-[11px] text-slate-300">{d.prompt}</p>
      {d.output?.matchedAliases && d.output.matchedAliases.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {d.output.matchedAliases.map((alias) => (
            <span
              key={alias}
              className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300"
            >
              {alias} 已锁定
            </span>
          ))}
        </div>
      )}
    </BaseNodeCard>
  );
});

export const TTSNode = React.memo(function TTSNode({
  id,
  data,
  selected,
}: NodeProps) {
  const d = data as unknown as TTSNodeData;

  return (
    <BaseNodeCard
      id={id}
      nodeType="tts"
      data={d}
      selected={selected}
      accentColor="#06B6D4"
      icon={<Mic className="h-3.5 w-3.5" />}
      widthClass="w-[290px]"
    >
      <div className="flex items-center justify-between text-[10px]">
        <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-300">
          @{d.speakerAlias} · {d.emotion}
        </span>
        <span className="font-mono text-cyan-200">
          {d.output?.durationSec ? `定拍 ${d.output.durationSec}s` : `语速 ${d.speed}x`}
        </span>
      </div>
      <p className="line-clamp-2 rounded-lg bg-black/35 p-2 text-[11px] text-slate-200">
        “{d.dialogue}”
      </p>
      {d.output?.audioUrl && (
        <audio
          controls
          preload="none"
          src={d.output.audioUrl}
          className="h-8 w-full"
          onClick={(e) => e.stopPropagation()}
        />
      )}
    </BaseNodeCard>
  );
});

export const I2VNode = React.memo(function I2VNode({
  id,
  data,
  selected,
}: NodeProps) {
  const d = data as unknown as I2VNodeData;
  const activeIds = useVideoPool((s) => s.activeIds);
  const acquire = useVideoPool((s) => s.acquire);
  const openImageLightbox = useStudioStore((s) => s.openImageLightbox);
  const isVideoActive = activeIds.includes(id);

  return (
    <BaseNodeCard
      id={id}
      nodeType="i2v"
      data={d}
      selected={selected}
      accentColor="#F43F5E"
      icon={<Film className="h-3.5 w-3.5" />}
      widthClass="w-[320px]"
      canFork
    >
      {d.output?.videoUrl ? (
        <div
          className="relative overflow-hidden rounded-lg border border-white/10 bg-black"
          onClick={(e) => e.stopPropagation()}
        >
          {isVideoActive ? (
            <video
              src={d.output.videoUrl}
              poster={d.output.posterUrl}
              controls
              autoPlay
              loop
              playsInline
              className="h-44 w-full object-cover"
            />
          ) : (
            <button
              type="button"
              onClick={() => acquire(id)}
              className="group relative flex h-44 w-full items-center justify-center overflow-hidden bg-slate-950"
            >
              {d.output.posterUrl && (
                <img
                  src={d.output.posterUrl}
                  alt={d.label}
                  className="h-full w-full object-cover opacity-80 transition group-hover:scale-105"
                />
              )}
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/35">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-500/90 text-white shadow-lg">
                  <Play className="ml-0.5 h-5 w-5" />
                </div>
                <span className="mt-1.5 rounded bg-black/70 px-2 py-0.5 text-[9px] text-slate-200">
                  点击激活播放（LRU 防 OOM 静态省内存态）
                </span>
              </div>
            </button>
          )}
          <div className="absolute left-1.5 top-1.5 flex items-center gap-1">
            <span className="rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold text-rose-300">
              {d.cameraMove} · {d.output.durationSec ?? d.durationSec}s
            </span>
            {d.output.audioUrl && (
              <span className="inline-flex items-center gap-0.5 rounded bg-cyan-500/80 px-1 py-0.5 text-[9px] font-semibold text-slate-950">
                <Volume2 className="h-2.5 w-2.5" /> 音画同步
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="flex h-24 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-rose-500/30 bg-rose-500/5 text-[11px] text-rose-200/75">
          <span>
            {d.model} · {d.cameraMove}
          </span>
          <span className="text-[10px] text-slate-400">
            {d.useLightningLora ? "Lightning 4步加速" : "20步 精渲"} · {d.durationSec}s
          </span>
        </div>
      )}
      <p className="line-clamp-2 text-[11px] text-slate-300">{d.prompt}</p>
      {d.output?.lastFrameUrl && (
        <div
          onDoubleClick={(e) => {
            e.stopPropagation();
            openImageLightbox({
              src: d.output!.lastFrameUrl!,
              title: `${d.label} · 尾帧参考图`,
              subtitle: "已抽取用于下游首尾帧衔接（双击完整预览）",
            });
          }}
          title="双击完整预览尾帧"
          className="nodrag flex cursor-zoom-in items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-2 py-1 hover:border-emerald-400/50"
        >
          <img
            src={d.output.lastFrameUrl}
            alt="尾帧"
            className="h-7 w-7 rounded border border-white/10 object-cover"
          />
          <span className="text-[10px] text-emerald-300">
            尾帧已抽取 · 双击完整预览，可直接连出至下镜首帧
          </span>
        </div>
      )}
    </BaseNodeCard>
  );
});

export const QCNode = React.memo(function QCNode({
  id,
  data,
  selected,
}: NodeProps) {
  const d = data as unknown as QCNodeData;
  const score = d.output?.qcScore;
  const passed = d.output?.qcPassed;

  return (
    <BaseNodeCard
      id={id}
      nodeType="qc"
      data={d}
      selected={selected}
      accentColor="#22C55E"
      icon={<ShieldCheck className="h-3.5 w-3.5" />}
      widthClass="w-[275px]"
    >
      <div className="flex items-center justify-between text-[10px] text-slate-400">
        <span>通过阈值 ≥ {d.threshold}</span>
        <span>{d.autoRetry ? "自动重抽: 开" : "自动重抽: 关"}</span>
      </div>
      {score !== undefined ? (
        <div className="space-y-1.5 rounded-lg bg-black/35 p-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-100">
              一致性得分：{score} / 100
            </span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                passed
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-rose-500/20 text-rose-300"
              }`}
            >
              {passed ? "PASSED" : "RETRY"}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full ${passed ? "bg-emerald-400" : "bg-rose-400"}`}
              style={{ width: `${Math.min(100, score)}%` }}
            />
          </div>
          {d.output?.retried && (
            <div className="text-[10px] text-amber-300">
              ↻ 已自动触发换 Seed 重抽并通过质检
            </div>
          )}
          <div className="text-[10px] text-slate-400">{d.output?.qcNotes}</div>
        </div>
      ) : (
        <div className="rounded-lg bg-black/30 p-2 text-[11px] text-slate-400">
          校验角色人脸相似度与画面手部/物理结构完整性
        </div>
      )}
    </BaseNodeCard>
  );
});

export const TimelineNode = React.memo(function TimelineNode({
  id,
  data,
  selected,
}: NodeProps) {
  const d = data as unknown as TimelineNodeData;
  const setTimelineOpen = useStudioStore((s) => s.setTimelineOpen);
  const getTimelineClips = useStudioStore((s) => s.getTimelineClips);
  const openImageLightbox = useStudioStore((s) => s.openImageLightbox);
  const clips = getTimelineClips();

  return (
    <BaseNodeCard
      id={id}
      nodeType="timeline"
      data={d}
      selected={selected}
      accentColor="#EC4899"
      icon={<Clapperboard className="h-3.5 w-3.5" />}
      widthClass="w-[340px]"
    >
      <div className="flex items-center justify-between text-[10px] text-slate-400">
        <span>{d.resolution} · {d.fps}fps</span>
        <span>已汇聚 {clips.length} 镜头</span>
      </div>

      {/* Mini filmstrip */}
      <div className="flex gap-1.5 overflow-x-auto rounded-lg bg-black/40 p-2">
        {clips.length > 0 ? (
          clips.map((c) => (
            <div
              key={c.id}
              className="flex w-20 shrink-0 flex-col rounded border border-white/10 bg-slate-900 p-1"
            >
              {c.posterUrl && (
                <img
                  src={c.posterUrl}
                  alt={c.title}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    openImageLightbox({
                      src: c.posterUrl!,
                      title: `S${c.shotIndex} · ${c.title}`,
                      subtitle: `时长 ${c.durationSec}s`,
                    });
                  }}
                  title="双击完整预览封面图"
                  className="nodrag h-12 w-full cursor-zoom-in rounded object-cover hover:brightness-110"
                />
              )}
              <span className="mt-1 truncate text-[9px] text-slate-200">
                S{c.shotIndex} · {c.durationSec}s
              </span>
            </div>
          ))
        ) : (
          <div className="w-full py-3 text-center text-[11px] text-slate-500">
            运行上游视频节点后自动汇聚成片轨
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setTimelineOpen(true);
        }}
        className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-pink-500/80 to-violet-500/80 py-1.5 text-[11px] font-semibold text-white hover:from-pink-500 hover:to-violet-500"
      >
        <Clapperboard className="h-3.5 w-3.5" /> 打开多轨时间线预览 & 导出成片
      </button>
    </BaseNodeCard>
  );
});

export const LipSyncNode = React.memo(function LipSyncNode({
  id,
  data,
  selected,
}: NodeProps) {
  const d = data as unknown as LipSyncNodeData;
  const activeIds = useVideoPool((s) => s.activeIds);
  const acquire = useVideoPool((s) => s.acquire);
  const [videoDecodeWarn, setVideoDecodeWarn] = React.useState<string | null>(
    null
  );
  const isVideoActive = activeIds.includes(id);

  React.useEffect(() => {
    setVideoDecodeWarn(null);
  }, [d.output?.videoUrl]);

  return (
    <BaseNodeCard
      id={id}
      nodeType="lipsync"
      data={d}
      selected={selected}
      accentColor="#8B5CF6"
      icon={<Volume2 className="h-3.5 w-3.5" />}
      widthClass="w-[295px]"
    >
      <div className="flex items-center justify-between text-[10px] text-slate-400">
        <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-violet-300">
          {d.model}
        </span>
        <span>强度 {d.syncStrength} · {d.enhanceFace ? "人脸增强" : "原画"}</span>
      </div>
      {d.output?.videoUrl ? (
        <div
          className="relative overflow-hidden rounded-lg border border-white/10 bg-black"
          onClick={(e) => e.stopPropagation()}
        >
          {isVideoActive ? (
            <>
              <video
                src={d.output.videoUrl}
                poster={d.output.posterUrl}
                controls
                autoPlay
                loop
                playsInline
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (v.videoWidth === 0 || v.videoHeight === 0) {
                    setVideoDecodeWarn("检测到视频轨无有效画面，请点击重跑该节点");
                  } else {
                    setVideoDecodeWarn(null);
                  }
                }}
                onError={() =>
                  setVideoDecodeWarn("视频解码异常，请点击节点重跑以重新封装 H.264")
                }
                className="h-36 w-full object-cover"
              />
              {videoDecodeWarn && (
                <div className="bg-rose-950/90 px-2 py-1 text-[10px] text-rose-200">
                  ⚠ {videoDecodeWarn}
                </div>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => acquire(id)}
              className="relative flex h-36 w-full items-center justify-center bg-slate-950"
            >
              {d.output.posterUrl && (
                <img
                  src={d.output.posterUrl}
                  alt={d.label}
                  className="h-full w-full object-cover opacity-80"
                />
              )}
              <div className="absolute flex h-9 w-9 items-center justify-center rounded-full bg-violet-600/90 text-white">
                <Play className="ml-0.5 h-4 w-4" />
              </div>
            </button>
          )}
        </div>
      ) : (
        <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-violet-500/30 bg-violet-500/5 text-[11px] text-violet-200/80">
          连接视频 + 配音执行 LatentSync 对口型
        </div>
      )}
    </BaseNodeCard>
  );
});

export const UpscaleNode = React.memo(function UpscaleNode({
  id,
  data,
  selected,
}: NodeProps) {
  const d = data as unknown as UpscaleNodeData;
  const activeIds = useVideoPool((s) => s.activeIds);
  const acquire = useVideoPool((s) => s.acquire);
  const openImageLightbox = useStudioStore((s) => s.openImageLightbox);
  const isVideoActive = activeIds.includes(id);

  return (
    <BaseNodeCard
      id={id}
      nodeType="upscale"
      data={d}
      selected={selected}
      accentColor="#6366F1"
      icon={<Wand2 className="h-3.5 w-3.5" />}
      widthClass="w-[295px]"
    >
      <div className="flex items-center justify-between text-[10px] text-slate-400">
        <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-indigo-300">
          {d.targetResolution.toUpperCase()} · {d.targetFps}fps
        </span>
        <span>{d.model}</span>
      </div>
      {d.output?.videoUrl ? (
        <div
          className="relative overflow-hidden rounded-lg border border-white/10 bg-black"
          onClick={(e) => e.stopPropagation()}
        >
          {isVideoActive ? (
            <video
              src={d.output.videoUrl}
              poster={d.output.posterUrl}
              controls
              autoPlay
              loop
              playsInline
              className="h-36 w-full object-cover"
            />
          ) : (
            <button
              type="button"
              onClick={() => acquire(id)}
              className="relative flex h-36 w-full items-center justify-center bg-slate-950"
            >
              {d.output.posterUrl && (
                <img
                  src={d.output.posterUrl}
                  alt={d.label}
                  className="h-full w-full object-cover opacity-80"
                />
              )}
              <div className="absolute flex h-9 w-9 items-center justify-center rounded-full bg-indigo-600/90 text-white">
                <Play className="ml-0.5 h-4 w-4" />
              </div>
            </button>
          )}
        </div>
      ) : (
        <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-indigo-500/30 bg-indigo-500/5 text-[11px] text-indigo-200/80">
          RIFE 补帧 + 4x 超分画质增强
        </div>
      )}
    </BaseNodeCard>
  );
});

export const WORKFLOW_NODE_TYPES: NodeTypes = {
  script: ScriptNode,
  character: CharacterNode,
  iterator: IteratorNode,
  t2i: T2INode,
  tts: TTSNode,
  i2v: I2VNode,
  lipsync: LipSyncNode,
  upscale: UpscaleNode,
  qc: QCNode,
  timeline: TimelineNode,
};
