"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GitFork,
  Keyboard,
  ListVideo,
  MessageSquarePlus,
  Monitor,
  RefreshCw,
  Repeat,
  Smartphone,
  Sparkles,
  Trophy,
  X,
  XCircle,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import type { TimelineNodeData } from "@/types/workflow";

export function ReviewModeModal() {
  const open = useStudioStore((s) => s.reviewModalOpen);
  const setOpen = useStudioStore((s) => s.setReviewModalOpen);
  const nodes = useStudioStore((s) => s.nodes);
  const getTimelineClips = useStudioStore((s) => s.getTimelineClips);
  const setNodeReview = useStudioStore((s) => s.setNodeReview);
  const rejectAndRerollNode = useStudioStore((s) => s.rejectAndRerollNode);
  const selectBranchWinner = useStudioStore((s) => s.selectBranchWinner);
  const isRunning = useStudioStore((s) => s.isRunning);

  const clips = getTimelineClips();
  const [idx, setIdx] = useState(0);
  const [comment, setComment] = useState("");
  const [showSafeZone, setShowSafeZone] = useState(true);
  const [continuousPlay, setContinuousPlay] = useState(true);
  const [applyPromptPatch, setApplyPromptPatch] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);

  const timelineNode = useMemo(
    () => nodes.find((n) => n.type === "timeline"),
    [nodes]
  );
  const tlData = timelineNode?.data as TimelineNodeData | undefined;
  const isLandscape = tlData?.resolution === "1920x1080";

  const safeIdx = Math.min(idx, Math.max(0, clips.length - 1));
  const currentClip = clips[safeIdx];

  const targetNode = useMemo(
    () => nodes.find((n) => n.id === currentClip?.nodeId) ?? null,
    [nodes, currentClip]
  );

  const siblingBranches = useMemo(() => {
    const groupId = targetNode?.data.branchGroupId;
    if (!groupId) return [];
    return nodes.filter((n) => n.data.branchGroupId === groupId);
  }, [nodes, targetNode]);

  const reviewStats = useMemo(() => {
    let approved = 0;
    let rejected = 0;
    for (const c of clips) {
      const n = nodes.find((x) => x.id === c.nodeId);
      if (n?.data.reviewStatus === "approved") approved++;
      else if (n?.data.reviewStatus === "rejected") rejected++;
    }
    return {
      total: clips.length,
      approved,
      rejected,
      pending: Math.max(0, clips.length - approved - rejected),
    };
  }, [clips, nodes]);

  // Director keyboard shortcuts (suppressed while typing in inputs/textareas)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (e.target as HTMLElement | null)?.isContentEditable
      ) {
        return;
      }
      if (e.key === "ArrowUp" || e.key === "k" || e.key === "K") {
        e.preventDefault();
        setIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "ArrowDown" || e.key === "j" || e.key === "J") {
        e.preventDefault();
        setIdx((i) => Math.min(Math.max(0, clips.length - 1), i + 1));
      } else if ((e.key === "a" || e.key === "A") && targetNode) {
        e.preventDefault();
        setNodeReview(targetNode.id, "approved");
      } else if ((e.key === "x" || e.key === "X") && targetNode) {
        e.preventDefault();
        setNodeReview(targetNode.id, "rejected");
      } else if (e.key === " ") {
        const vid = videoRef.current;
        if (vid) {
          e.preventDefault();
          if (vid.paused) void vid.play().catch(() => {});
          else vid.pause();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, clips.length, targetNode, setNodeReview]);

  if (!open) return null;

  const reviewStatus = targetNode?.data.reviewStatus ?? "pending";
  const comments = targetNode?.data.reviewComments ?? [];
  const approvalPct =
    reviewStats.total > 0
      ? Math.round((reviewStats.approved / reviewStats.total) * 100)
      : 0;

  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetNode || !comment.trim()) return;
    setNodeReview(targetNode.id, reviewStatus, comment.trim());
    setComment("");
  };

  const handleRerollWithComment = async () => {
    if (!targetNode || isRunning) return;
    const text = comment.trim() || undefined;
    await rejectAndRerollNode(targetNode.id, text, applyPromptPatch);
    if (text) setComment("");
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md"
    >
      <div className="flex h-[88vh] w-full max-w-6xl overflow-hidden rounded-2xl border border-white/15 bg-[#0c0e15] shadow-2xl">
        {/* Left: Adaptive 9:16 / 16:9 Short-Drama Review Player */}
        <div
          className={`relative flex shrink-0 flex-col items-center justify-center border-r border-white/10 bg-black p-4 ${
            isLandscape ? "w-[540px]" : "w-[410px]"
          }`}
        >
          <div className="mb-2 flex w-full items-center justify-between text-xs text-slate-300">
            <span className="flex items-center gap-1.5 font-semibold text-white">
              {isLandscape ? (
                <Monitor className="h-4 w-4 text-cyan-400" />
              ) : (
                <Smartphone className="h-4 w-4 text-pink-400" />
              )}
              {isLandscape ? "横屏电影审片台" : "竖屏审片台"} (
              {clips.length > 0 ? `${safeIdx + 1} / ${clips.length}` : "0 / 0"})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setContinuousPlay((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-semibold transition ${
                  continuousPlay
                    ? "border-violet-400/50 bg-violet-500/20 text-violet-200"
                    : "border-white/10 bg-white/5 text-slate-400 hover:text-white"
                }`}
                title="切换全集连播模式 vs 单镜循环精审模式"
              >
                {continuousPlay ? (
                  <>
                    <ListVideo className="h-3 w-3" /> 全集连播
                  </>
                ) : (
                  <>
                    <Repeat className="h-3 w-3" /> 单镜循环
                  </>
                )}
              </button>
              {!isLandscape && (
                <button
                  type="button"
                  onClick={() => setShowSafeZone((v) => !v)}
                  className={`rounded-md border px-2 py-1 text-[10px] font-semibold transition ${
                    showSafeZone
                      ? "border-cyan-400/50 bg-cyan-500/20 text-cyan-200"
                      : "border-white/10 bg-white/5 text-slate-400 hover:text-white"
                  }`}
                  title="叠加抖音/红果 9:16 投放 UI 安全区参考框"
                >
                  安全区框
                </button>
              )}
              <button
                type="button"
                disabled={safeIdx <= 0}
                onClick={() => setIdx((i) => Math.max(0, i - 1))}
                className="rounded-lg bg-white/10 p-1.5 text-slate-200 hover:bg-white/20 disabled:opacity-30"
                title="上一镜 (↑ / K)"
              >
                <ChevronUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={safeIdx >= clips.length - 1}
                onClick={() => setIdx((i) => Math.min(clips.length - 1, i + 1))}
                className="rounded-lg bg-white/10 p-1.5 text-slate-200 hover:bg-white/20 disabled:opacity-30"
                title="下一镜 (↓ / J)"
              >
                <ChevronDown className="h-4 w-4" />
              </button>
            </div>
          </div>

          {currentClip ? (
            <div
              className={`relative w-full overflow-hidden rounded-2xl border border-white/15 bg-slate-950 shadow-2xl ${
                isLandscape
                  ? "aspect-[16/9]"
                  : "aspect-[9/16] max-h-[72vh]"
              }`}
            >
              <video
                ref={videoRef}
                key={currentClip.videoUrl}
                src={currentClip.videoUrl}
                poster={currentClip.posterUrl}
                controls
                autoPlay
                loop={!continuousPlay}
                onEnded={() => {
                  if (continuousPlay && safeIdx + 1 < clips.length) {
                    setIdx(safeIdx + 1);
                  }
                }}
                className="h-full w-full object-cover"
              />
              {/* 9:16 Douyin/Hongguo Safe-Zone Overlay */}
              {!isLandscape && showSafeZone && (
                <div className="pointer-events-none absolute inset-0">
                  <div className="absolute bottom-[22%] right-1.5 top-[42%] w-11 rounded-lg border border-dashed border-rose-400/70 bg-rose-500/10">
                    <span className="block pt-1 text-center text-[8px] font-bold text-rose-300">
                      互动区
                    </span>
                  </div>
                  <div className="absolute inset-x-1.5 bottom-1.5 h-[20%] rounded-lg border border-dashed border-rose-400/70 bg-rose-500/10">
                    <span className="block pt-1 text-center text-[8px] font-bold text-rose-300">
                      抖音/红果底部遮挡区
                    </span>
                  </div>
                  <div className="absolute bottom-[22%] left-2 right-14 top-10 rounded-lg border border-dashed border-cyan-400/50" />
                </div>
              )}
              {/* Status overlay */}
              <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5">
                <span className="rounded-full bg-black/70 px-2.5 py-0.5 text-[11px] font-bold text-white backdrop-blur">
                  S{currentClip.shotIndex} · {currentClip.durationSec}s
                </span>
                {reviewStatus === "approved" && (
                  <span className="rounded-full bg-emerald-500/90 px-2.5 py-0.5 text-[10px] font-bold text-slate-950">
                    ✓ 已过审
                  </span>
                )}
                {reviewStatus === "rejected" && (
                  <span className="rounded-full bg-rose-500/90 px-2.5 py-0.5 text-[10px] font-bold text-white">
                    ✕ 已打回
                  </span>
                )}
              </div>
              {/* Subtitle overlay */}
              {currentClip.dialogue && (
                <div className="pointer-events-none absolute inset-x-3 bottom-12 rounded-lg bg-black/75 px-3 py-1.5 text-center text-xs font-medium text-white">
                  {currentClip.dialogue}
                </div>
              )}
            </div>
          ) : (
            <div
              className={`flex w-full items-center justify-center rounded-2xl border border-dashed border-white/15 p-6 text-center text-xs text-slate-500 ${
                isLandscape ? "aspect-[16/9]" : "aspect-[9/16] max-h-[70vh]"
              }`}
            >
              当前分集尚未产出可审片视频，请先点击画布顶部「运行全图」
            </div>
          )}

          {/* Keyboard Shortcut Legend */}
          <div className="mt-2.5 flex w-full items-center justify-center gap-3 text-[10px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Keyboard className="h-3 w-3" />
              ↑/↓ 切镜
            </span>
            <span>Space 播/停</span>
            <span className="text-emerald-400/80">A 通过</span>
            <span className="text-rose-400/80">X 打回</span>
          </div>
        </div>

        {/* Right: Director Review Controls, Progress Bar, Branch Switcher & Comments */}
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
            <div>
              <h2 className="text-sm font-bold text-white">
                {currentClip ? currentClip.title : "导演审片与打回工作台"}
              </h2>
              <p className="text-[11px] text-slate-400">
                批注可自动注入 Prompt 并递增 Seed 触发精准局部重拍
              </p>
            </div>
            <button
              type="button"
              aria-label="关闭审片台"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.05] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-white/15 hover:text-white"
            >
              <X className="h-3.5 w-3.5" /> 关闭 (ESC)
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
            {/* Episode Review Progress Bar */}
            {reviewStats.total > 0 && (
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="mb-1.5 flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-white">
                    本集过审进度：{reviewStats.approved} / {reviewStats.total} 镜（
                    {approvalPct}%）
                  </span>
                  <div className="flex items-center gap-2 text-[10px]">
                    <span className="text-emerald-300">
                      ✓ 过审 {reviewStats.approved}
                    </span>
                    <span className="text-rose-300">
                      ✕ 待改 {reviewStats.rejected}
                    </span>
                    <span className="text-slate-400">
                      待审 {reviewStats.pending}
                    </span>
                  </div>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all"
                    style={{ width: `${approvalPct}%` }}
                  />
                </div>
              </div>
            )}

            {/* Shot Quick Strip */}
            {clips.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {clips.map((c, i) => {
                  const n = nodes.find((x) => x.id === c.nodeId);
                  const st = n?.data.reviewStatus;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setIdx(i)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                        i === safeIdx
                          ? "border-pink-400 bg-pink-500/20 text-white"
                          : st === "approved"
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:border-emerald-400/60"
                            : st === "rejected"
                              ? "border-rose-500/30 bg-rose-500/10 text-rose-200 hover:border-rose-400/60"
                              : "border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25"
                      }`}
                    >
                      S{c.shotIndex}{" "}
                      {st === "approved" ? "✓" : st === "rejected" ? "✕" : ""}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Primary Decision Buttons */}
            {targetNode && (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setNodeReview(targetNode.id, "approved")}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold transition ${
                      reviewStatus === "approved"
                        ? "border-emerald-400 bg-emerald-500/25 text-emerald-200"
                        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4" /> 通过本镜 (A)
                  </button>
                  <button
                    type="button"
                    onClick={() => setNodeReview(targetNode.id, "rejected")}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold transition ${
                      reviewStatus === "rejected"
                        ? "border-rose-400 bg-rose-500/25 text-rose-200"
                        : "border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                    }`}
                  >
                    <XCircle className="h-4 w-4" /> 标记待改 (X)
                  </button>
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => void handleRerollWithComment()}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 py-2.5 text-xs font-bold text-slate-950 hover:from-amber-400 hover:to-rose-400 disabled:opacity-40"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${isRunning ? "animate-spin" : ""}`}
                    />
                    {comment.trim() && applyPromptPatch
                      ? "按批注改词重拍"
                      : "打回换 Seed 重抽"}
                  </button>
                </div>

                <label className="flex items-center gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-1.5 text-[11px] text-amber-200/95">
                  <input
                    type="checkbox"
                    checked={applyPromptPatch}
                    onChange={(e) => setApplyPromptPatch(e.target.checked)}
                  />
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>
                    打回重拍时自动将下方导演批注写入分镜 Prompt（联动上游关键帧与视频节点）
                  </span>
                </label>
              </div>
            )}

            {/* Branch Switcher if shot has Fork branches */}
            {siblingBranches.length > 1 && (
              <div className="space-y-2 rounded-xl border border-violet-500/25 bg-violet-500/5 p-3.5">
                <div className="flex items-center gap-1.5 font-semibold text-violet-200">
                  <GitFork className="h-3.5 w-3.5" /> 同镜头分支抽卡快速切换
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {siblingBranches.map((br) => (
                    <button
                      key={br.id}
                      type="button"
                      onClick={() => selectBranchWinner(br.id)}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-[11px] ${
                        br.data.isWinner
                          ? "border-amber-400/60 bg-amber-500/15 text-amber-200"
                          : "border-white/10 bg-black/40 text-slate-300 hover:border-white/30"
                      }`}
                    >
                      <span className="truncate">
                        {br.data.branchLabel ?? br.data.label}
                      </span>
                      {br.data.isWinner && (
                        <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Comments List */}
            <div className="space-y-2">
              <div className="font-semibold text-slate-300">
                审片批注记录 ({comments.length})
              </div>
              {comments.length === 0 ? (
                <div className="rounded-xl border border-white/8 bg-white/[0.02] py-6 text-center text-slate-500">
                  暂无批注，可在下方输入修改意见后直接点击「按批注改词重拍」
                </div>
              ) : (
                <div className="space-y-2">
                  {comments.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-white/10 bg-white/[0.03] p-3"
                    >
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span className="font-semibold text-violet-300">
                          {c.author}
                        </span>
                        <span>
                          {new Date(c.createdAt).toLocaleTimeString("zh-CN")}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-200">{c.text}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Comment Input */}
          {targetNode && (
            <form
              onSubmit={handleAddComment}
              className="flex gap-2 border-t border-white/10 p-4"
            >
              <input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="输入修改指令（如：表情更冷峻、慢推近景、背景加大雨雾），可直接点上方「按批注改词重拍」…"
                className="flex-1 rounded-lg border border-white/12 bg-black/50 px-3 py-2 text-xs text-white outline-none focus:border-violet-500"
              />
              <button
                type="submit"
                disabled={!comment.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" /> 仅记批注
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
