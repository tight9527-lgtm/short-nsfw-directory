"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Crosshair,
  Download,
  FileArchive,
  FileCode2,
  Film,
  Loader2,
  Music,
  Palette,
  Play,
  RotateCw,
  Sparkles,
  Subtitles,
  Upload,
  X,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import { formatSeconds } from "@/lib/utils";
import { getDirectorPreset } from "@/lib/directors/presets";
import {
  COLOR_GRADE_PRESETS,
  type ColorGradePresetId,
} from "@/lib/export/colorGrading";
import { exportTimelineToSrt } from "@/lib/export/storyboard";
import type { TimelineNodeData } from "@/types/workflow";

export function TimelineDrawer() {
  const timelineOpen = useStudioStore((s) => s.timelineOpen);
  const setTimelineOpen = useStudioStore((s) => s.setTimelineOpen);
  const projectId = useStudioStore((s) => s.projectId);
  const projectName = useStudioStore((s) => s.projectName);
  const nodes = useStudioStore((s) => s.nodes);
  const worldContext = useStudioStore((s) => s.worldContext);
  const getTimelineClips = useStudioStore((s) => s.getTimelineClips);
  const reorderTimelineClips = useStudioStore((s) => s.reorderTimelineClips);
  const updateNodeData = useStudioStore((s) => s.updateNodeData);
  const selectNode = useStudioStore((s) => s.selectNode);
  const runWorkflow = useStudioStore((s) => s.runWorkflow);
  const isRunning = useStudioStore((s) => s.isRunning);
  const openImageLightbox = useStudioStore((s) => s.openImageLightbox);
  const showToast = useStudioStore((s) => s.showToast);

  const activeDirector = useMemo(
    () => getDirectorPreset(worldContext?.directorStyleId),
    [worldContext?.directorStyleId]
  );

  const clips = getTimelineClips();
  const [activeIndex, setActiveIndex] = useState(0);
  const [burnSubtitles, setBurnSubtitles] = useState(true);
  const [subtitleStyle, setSubtitleStyle] = useState<"douyin_safe" | "classic">(
    "douyin_safe"
  );
  const [transition, setTransition] = useState<
    | "cut"
    | "fade"
    | "dissolve"
    | "smoothleft"
    | "smoothright"
    | "fadeblack"
    | "fadewhite"
  >(activeDirector?.preferredTransition ?? "fade");

  useEffect(() => {
    if (activeDirector?.preferredTransition) {
      setTransition(activeDirector.preferredTransition);
    }
  }, [activeDirector?.id, activeDirector?.preferredTransition]);
  const [colorGrade, setColorGrade] =
    useState<ColorGradePresetId>("director_auto");
  const [mixBgm, setMixBgm] = useState(true);
  const [enableSfx, setEnableSfx] = useState(true);
  const [enableAudioBridge, setEnableAudioBridge] = useState(true);
  const [includeTitleCard, setIncludeTitleCard] = useState(false);
  const [includeOutroCard, setIncludeOutroCard] = useState(false);
  const [exportingMp4, setExportingMp4] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const exportedMp4Url = useStudioStore((s) => s.lastExportedMp4Url);
  const setExportedMp4Url = useStudioStore((s) => s.setLastExportedMp4Url);
  const videoRef = useRef<HTMLVideoElement>(null);

  const timelineNode = useMemo(
    () => nodes.find((n) => n.type === "timeline"),
    [nodes]
  );
  const tlData = timelineNode?.data as TimelineNodeData | undefined;
  const exportTitle = tlData?.projectTitle ?? projectName;
  const exportAspectRatio: "9:16" | "16:9" =
    tlData?.resolution === "1920x1080" ? "16:9" : "9:16";
  const customBgmUrl = tlData?.customBgmUrl;
  const customBgmName = tlData?.customBgmName;

  if (!timelineOpen) return null;

  const totalSec = clips.reduce((s, c) => s + c.durationSec, 0);
  const safeIndex = Math.min(activeIndex, Math.max(0, clips.length - 1));
  const currentClip = clips[safeIndex];

  const handleExportSrt = () => {
    if (clips.length === 0) {
      showToast("error", "请先运行工作流生成视频片段");
      return;
    }
    const srt = exportTimelineToSrt(clips);
    if (!srt.trim()) {
      showToast("error", "当前时间线片段暂无对白字幕可导出");
      return;
    }
    const blob = new Blob([srt], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${exportTitle}.srt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("success", `已导出标准外挂字幕文件 ${exportTitle}.srt`);
  };

  const handleExportMp4 = async () => {
    if (clips.length === 0) {
      showToast("error", "请先运行工作流生成视频片段");
      return;
    }
    setExportingMp4(true);
    try {
      const res = await fetch("/api/export/mp4", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectTitle: exportTitle,
          clips,
          aspectRatio: exportAspectRatio,
          colorGrade,
          directorStyleId: worldContext?.directorStyleId,
          burnSubtitles,
          subtitleStyle,
          mixBgm,
          customBgmUrl,
          transition,
          enableSfx,
          enableAudioBridge,
          includeTitleCard,
          includeOutroCard,
        }),
      });
      const data = (await res.json()) as {
        fileUrl?: string;
        totalDurationSec?: number;
        aspectRatio?: "9:16" | "16:9";
        colorGradeLabel?: string;
        subtitlesBurned?: boolean;
        bgmMixed?: boolean;
        sfxMixed?: boolean;
        transition?: string;
        blockCount?: number;
        cachedBlocks?: number;
        audioBridgeApplied?: boolean;
        error?: string;
      };
      if (!res.ok || !data.fileUrl) {
        throw new Error(data.error ?? "合成失败");
      }
      setExportedMp4Url(data.fileUrl);
      const flags = [
        data.aspectRatio ?? exportAspectRatio,
        data.blockCount && data.blockCount > 1
          ? `分场无损拼接:${data.blockCount}块(缓存${data.cachedBlocks ?? 0})`
          : "",
        data.audioBridgeApplied ? "J/L-Cut声音桥" : "",
        data.colorGradeLabel ? `调色:${data.colorGradeLabel}` : "",
        data.transition && data.transition !== "cut" ? `转场:${data.transition}` : "",
        data.subtitlesBurned
          ? subtitleStyle === "douyin_safe"
            ? "安全区硬字幕"
            : "硬字幕"
          : "",
        data.bgmMixed ? "BGM闪避" : "",
        data.sfxMixed ? "SFX音效" : "",
      ].filter(Boolean);
      showToast(
        "success",
        `FFmpeg 合成完成（总时长 ${data.totalDurationSec}s${flags.length ? ` · ${flags.join(" + ")}` : ""}）`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "合成失败");
    } finally {
      setExportingMp4(false);
    }
  };

  const handleExportJianyingZip = async () => {
    if (clips.length === 0) {
      showToast("error", "请先运行工作流生成视频片段");
      return;
    }
    setExportingZip(true);
    try {
      const res = await fetch("/api/export/jianying-zip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          projectTitle: exportTitle,
          clips,
          customBgmUrl,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? "打包失败");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${exportTitle}_jianying_draft.zip`;
      a.click();
      URL.revokeObjectURL(url);
      const count = res.headers.get("X-Packaged-Files") ?? "";
      showToast(
        "success",
        `已导出剪映完整草稿包 .zip${count ? `（含 ${count} 个草稿与真实媒体文件）` : ""}`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "导出失败");
    } finally {
      setExportingZip(false);
    }
  };

  const handleUploadBgm = async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    form.append("kind", "audio");
    const res = await fetch("/api/upload", { method: "POST", body: form });
    const data = (await res.json()) as { url?: string; name?: string; error?: string };
    if (!res.ok || !data.url) {
      showToast("error", data.error ?? "BGM 上传失败");
      return;
    }
    if (timelineNode) {
      updateNodeData(timelineNode.id, {
        customBgmUrl: data.url,
        customBgmName: data.name ?? file.name,
      });
    }
    setMixBgm(true);
    showToast("success", `已绑定自定义 BGM：${file.name}`);
  };

  const handleExportJianying = async () => {
    if (clips.length === 0) {
      showToast("error", "请先运行工作流生成视频片段");
      return;
    }
    try {
      const res = await fetch("/api/export/jianying", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          projectTitle: exportTitle,
          clips,
        }),
      });
      const draft = await res.json();
      if (!res.ok) throw new Error(draft.error ?? "导出失败");

      const blob = new Blob([JSON.stringify(draft, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${exportTitle}_jianying_draft.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("success", "已导出剪映草稿 draft_content.json");
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "导出失败");
    }
  };

  return (
    <section className="flex h-68 shrink-0 flex-col border-t border-white/15 bg-[#0b0d14]">
      {/* Drawer Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5 text-xs font-bold text-white">
            <Clapperboard className="h-4 w-4 text-pink-400" />
            多轨音画时间线合成器
          </span>
          <span className="rounded bg-white/8 px-2 py-0.5 font-mono text-[10px] text-slate-300">
            {clips.length} 镜头 · 总时长 {formatSeconds(totalSec)} · {exportAspectRatio}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeDirector && (
            <span
              title={`已自动匹配大师导演「${activeDirector.name}」推荐转场（${activeDirector.preferredTransition}）与专属电影调色`}
              className="inline-flex items-center gap-1 rounded-lg border border-fuchsia-500/35 bg-fuchsia-500/15 px-2 py-1 text-[10px] font-semibold text-fuchsia-200"
            >
              <Sparkles className="h-3 w-3 text-fuchsia-300" />
              {activeDirector.name}
            </span>
          )}
          <div className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/60 px-2 py-1 text-[11px] text-slate-200">
            <Palette className="h-3 w-3 text-fuchsia-300" />
            <select
              value={colorGrade}
              onChange={(e) =>
                setColorGrade(e.target.value as ColorGradePresetId)
              }
              title="FFmpeg 电影级调色预设（默认跟随当前大师导演自动调色）"
              className="bg-transparent text-[11px] text-slate-200 outline-none"
            >
              {COLOR_GRADE_PRESETS.map((preset) => (
                <option
                  key={preset.id}
                  value={preset.id}
                  className="bg-[#12151f] text-white"
                >
                  {preset.label}
                </option>
              ))}
            </select>
          </div>
          <select
            value={transition}
            onChange={(e) =>
              setTransition(
                e.target.value as
                  | "cut"
                  | "fade"
                  | "dissolve"
                  | "smoothleft"
                  | "smoothright"
                  | "fadeblack"
                  | "fadewhite"
              )
            }
            title="镜头转场特效"
            className="rounded-lg border border-white/10 bg-black/60 px-2 py-1 text-[11px] text-slate-200"
          >
            <option value="fade">转场：柔滑叠化（推荐）</option>
            <option value="dissolve">转场：胶片溶镜</option>
            <option value="smoothleft">转场：丝滑左推</option>
            <option value="smoothright">转场：丝滑右推</option>
            <option value="fadeblack">转场：暗场渐隐</option>
            <option value="fadewhite">转场：柔光闪白</option>
            <option value="cut">转场：利落硬切</option>
          </select>
          <label className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={burnSubtitles}
              onChange={(e) => setBurnSubtitles(e.target.checked)}
            />
            硬字幕
          </label>
          {burnSubtitles && (
            <button
              type="button"
              onClick={() =>
                setSubtitleStyle((s) =>
                  s === "douyin_safe" ? "classic" : "douyin_safe"
                )
              }
              title="切换抖音/红果安全区字幕 vs 经典底部字幕"
              className={`rounded-lg border px-2 py-1 text-[10px] font-semibold ${
                subtitleStyle === "douyin_safe"
                  ? "border-cyan-500/40 bg-cyan-500/15 text-cyan-200"
                  : "border-white/10 bg-white/[0.03] text-slate-400"
              }`}
            >
              {subtitleStyle === "douyin_safe" ? "安全区" : "经典位"}
            </button>
          )}
          <label className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={mixBgm}
              onChange={(e) => setMixBgm(e.target.checked)}
            />
            <Music className="h-3 w-3 text-amber-400" />
            BGM
          </label>
          <label className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={enableSfx}
              onChange={(e) => setEnableSfx(e.target.checked)}
            />
            SFX
          </label>
          <label
            title="开启 J-Cut / L-Cut 声音桥交叠混音，跨切镜音画无缝丝滑过渡"
            className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] text-cyan-200"
          >
            <input
              type="checkbox"
              checked={enableAudioBridge}
              onChange={(e) => setEnableAudioBridge(e.target.checked)}
            />
            J/L声音桥
          </label>
          <label className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={includeTitleCard && includeOutroCard}
              onChange={(e) => {
                setIncludeTitleCard(e.target.checked);
                setIncludeOutroCard(e.target.checked);
              }}
            />
            片头尾卡
          </label>
          <label className="flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] text-amber-200 hover:bg-white/10">
            <Upload className="h-3 w-3" />
            <span className="max-w-[90px] truncate">
              {customBgmName ? customBgmName : "上传BGM"}
            </span>
            <input
              type="file"
              accept=".mp3,.wav"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadBgm(f);
                e.target.value = "";
              }}
            />
          </label>
          {exportedMp4Url && (
            <a
              href={exportedMp4Url}
              download
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/35"
            >
              <Download className="h-3.5 w-3.5" /> 下载 MP4
            </a>
          )}
          <button
            type="button"
            disabled={exportingMp4 || clips.length === 0}
            onClick={() => void handleExportMp4()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-pink-600 to-violet-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:from-pink-500 hover:to-violet-500 disabled:opacity-40"
          >
            {exportingMp4 ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Film className="h-3.5 w-3.5" />
            )}
            合成 MP4
          </button>
          <button
            type="button"
            disabled={exportingZip || clips.length === 0}
            onClick={() => void handleExportJianyingZip()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-3 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
          >
            {exportingZip ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileArchive className="h-3.5 w-3.5" />
            )}
            剪映草稿 .zip
          </button>
          <button
            type="button"
            disabled={clips.length === 0}
            onClick={handleExportSrt}
            title="导出标准 .srt 外挂字幕文件（适用于 Premiere / DaVinci / 剪映 / YouTube）"
            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
          >
            <Subtitles className="h-3.5 w-3.5" />
            导出 SRT
          </button>
          <button
            type="button"
            disabled={clips.length === 0}
            onClick={() => void handleExportJianying()}
            title="仅导出纯 JSON 结构"
            className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] px-2 py-1.5 text-[11px] text-slate-300 hover:bg-white/10 disabled:opacity-40"
          >
            <FileCode2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setTimelineOpen(false)}
            className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Preview + Multi-Track Body */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Compact Player */}
        <div className="flex w-64 shrink-0 flex-col items-center justify-center border-r border-white/10 bg-black/50 p-3">
          {currentClip ? (
            <div className="relative h-full w-full overflow-hidden rounded-lg border border-white/10 bg-black">
              <video
                ref={videoRef}
                key={currentClip.videoUrl}
                src={currentClip.videoUrl}
                poster={currentClip.posterUrl}
                controls
                autoPlay
                onEnded={() => {
                  if (safeIndex + 1 < clips.length) {
                    setActiveIndex(safeIndex + 1);
                  }
                }}
                className="h-full w-full object-contain"
              />
              {currentClip.dialogue && (
                <div className="pointer-events-none absolute inset-x-2 bottom-9 rounded bg-black/75 px-2 py-1 text-center text-[10px] text-white">
                  {currentClip.dialogue}
                </div>
              )}
            </div>
          ) : (
            <div className="text-center text-xs text-slate-500">
              点击顶部「运行全图」生成视频后即可在此连播预览与导出
            </div>
          )}
        </div>

        {/* Right Tracks */}
        <div className="flex-1 overflow-x-auto p-3 space-y-2.5">
          {/* Video Track */}
          <div>
            <div className="mb-1 text-[10px] font-semibold text-rose-300">
              V1 视频轨（仅自动采用 Winner 胜出分支）
            </div>
            <div className="flex gap-2">
              {clips.map((clip, idx) => (
                <div
                  key={clip.id}
                  style={{ width: `${Math.max(188, clip.durationSec * 38)}px` }}
                  className={`flex h-14 shrink-0 items-center justify-between gap-1.5 rounded-lg border px-2 transition ${
                    idx === safeIndex
                      ? "border-pink-400 bg-pink-500/20"
                      : "border-white/10 bg-white/[0.04] hover:border-white/25"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    {clip.posterUrl ? (
                      <img
                        src={clip.posterUrl}
                        alt={clip.title}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          openImageLightbox({
                            src: clip.posterUrl!,
                            title: `S${clip.shotIndex} · ${clip.title}`,
                            subtitle: `时长 ${clip.durationSec}s`,
                          });
                        }}
                        title="双击完整预览原图"
                        className="h-10 w-10 shrink-0 cursor-zoom-in rounded object-cover hover:brightness-110"
                      />
                    ) : (
                      <Play className="h-4 w-4 text-pink-300" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-semibold text-white">
                        S{clip.shotIndex} · {clip.title}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400">
                        {clip.durationSec}s
                      </div>
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveIndex(idx);
                          selectNode(clip.nodeId);
                        }}
                        title="定位到画布对应节点并打开属性检查器"
                        className="rounded bg-sky-500/15 p-0.5 text-sky-300 hover:bg-sky-500/30"
                      >
                        <Crosshair className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => {
                          setActiveIndex(idx);
                          selectNode(clip.nodeId);
                          void runWorkflow("single", clip.nodeId, true);
                        }}
                        title="强制重拍本镜头（跳过缓存重新生成）"
                        className="rounded bg-amber-500/15 p-0.5 text-amber-300 hover:bg-amber-500/30 disabled:opacity-30"
                      >
                        <RotateCw className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => reorderTimelineClips(idx, idx - 1)}
                        title="向前移动镜头"
                        className="rounded bg-white/10 p-0.5 text-slate-300 hover:bg-white/25 disabled:opacity-20"
                      >
                        <ChevronLeft className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === clips.length - 1}
                        onClick={() => reorderTimelineClips(idx, idx + 1)}
                        title="向后移动镜头"
                        className="rounded bg-white/10 p-0.5 text-slate-300 hover:bg-white/25 disabled:opacity-20"
                      >
                        <ChevronRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Audio Track */}
          <div>
            <div className="mb-1 text-[10px] font-semibold text-cyan-300">
              A1 配音轨（Audio-First 定拍同步）
            </div>
            <div className="flex gap-2">
              {clips.map((clip, idx) => (
                <div
                  key={`a_${clip.id}`}
                  style={{ width: `${Math.max(120, clip.durationSec * 36)}px` }}
                  className={`flex h-9 shrink-0 items-center rounded-lg border px-2.5 text-[10px] ${
                    idx === safeIndex
                      ? "border-cyan-400/60 bg-cyan-500/15 text-cyan-100"
                      : "border-white/8 bg-cyan-950/25 text-cyan-300/80"
                  }`}
                >
                  <span className="truncate">
                    {clip.dialogue ? `“${clip.dialogue}”` : "无对白（环境音）"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
