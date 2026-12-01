"use client";

import React, { useMemo, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  Clapperboard,
  Film,
  Layers,
  Loader2,
  Play,
  Plus,
  Search,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import type { DramaProject, EpisodeData } from "@/types/workflow";

const MAX_BATCH_MATERIALIZE = 5;

interface UnifiedEpisodeRow {
  id: string;
  code: string;
  title: string;
  seasonId: string;
  seasonCode: string;
  synopsis: string;
  cliffhanger?: string;
  targetDurationSec?: number;
  chapterRange?: [number, number];
  materialized: boolean;
  shotCount: number;
  renderedVideoCount: number;
}

export function SeasonMatrixModal() {
  const open = useStudioStore((s) => s.seasonMatrixOpen);
  const setOpen = useStudioStore((s) => s.setSeasonMatrixOpen);
  const projectId = useStudioStore((s) => s.projectId);
  const projectName = useStudioStore((s) => s.projectName);
  const seasonPlan = useStudioStore((s) => s.seasonPlan);
  const episodes = useStudioStore((s) => s.episodes);
  const activeEpisodeId = useStudioStore((s) => s.activeEpisodeId);
  const switchEpisode = useStudioStore((s) => s.switchEpisode);
  const createEpisode = useStudioStore((s) => s.createEpisode);
  const saveProjectToServer = useStudioStore((s) => s.saveProjectToServer);
  const syncProjectFromServer = useStudioStore((s) => s.syncProjectFromServer);
  const setHarnessModalOpen = useStudioStore((s) => s.setHarnessModalOpen);
  const showToast = useStudioStore((s) => s.showToast);

  const [selectedSeasonId, setSelectedSeasonId] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "materialized" | "planned"
  >("all");
  const [query, setQuery] = useState("");
  const [batching, setBatching] = useState<{
    done: number;
    total: number;
    currentCode: string;
  } | null>(null);

  const episodeById = useMemo(() => {
    const map = new Map<string, EpisodeData>();
    for (const ep of episodes) {
      map.set(ep.id, ep);
    }
    return map;
  }, [episodes]);

  const unifiedRows = useMemo<UnifiedEpisodeRow[]>(() => {
    const rows: UnifiedEpisodeRow[] = [];
    const seen = new Set<string>();

    if (seasonPlan && seasonPlan.outlines.length > 0) {
      for (const outline of seasonPlan.outlines) {
        seen.add(outline.id);
        const mat = episodeById.get(outline.id);
        const shotCount = mat
          ? mat.nodes.filter((n) => n.type === "t2i" || n.type === "i2v").length
          : outline.recommendedShots;
        const renderedVideoCount = mat
          ? mat.nodes.filter(
              (n) =>
                (n.type === "i2v" || n.type === "lipsync" || n.type === "upscale") &&
                Boolean(n.data.outputVideoUrl)
            ).length
          : 0;
        rows.push({
          id: outline.id,
          code: outline.code,
          title: outline.title,
          seasonId: outline.seasonId,
          seasonCode: outline.seasonCode,
          synopsis: outline.synopsis,
          cliffhanger: outline.cliffhanger,
          targetDurationSec: outline.targetDurationSec,
          chapterRange: outline.chapterRange,
          materialized: Boolean(mat),
          shotCount,
          renderedVideoCount,
        });
      }
    }

    for (const ep of episodes) {
      if (seen.has(ep.id)) continue;
      const shotCount = ep.nodes.filter(
        (n) => n.type === "t2i" || n.type === "i2v"
      ).length;
      const renderedVideoCount = ep.nodes.filter(
        (n) =>
          (n.type === "i2v" || n.type === "lipsync" || n.type === "upscale") &&
          Boolean(n.data.outputVideoUrl)
      ).length;
      rows.push({
        id: ep.id,
        code: ep.code,
        title: ep.title,
        seasonId: ep.seasonId ?? "s01",
        seasonCode: ep.seasonCode ?? "S01",
        synopsis: ep.synopsis ?? "已建立独立分集工作流画布，共享全剧角色与场景圣经。",
        targetDurationSec: ep.targetDurationSec,
        materialized: true,
        shotCount,
        renderedVideoCount,
      });
    }

    return rows;
  }, [seasonPlan, episodes, episodeById]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return unifiedRows.filter((row) => {
      if (selectedSeasonId !== "all" && row.seasonId !== selectedSeasonId) {
        return false;
      }
      if (statusFilter === "materialized" && !row.materialized) return false;
      if (statusFilter === "planned" && row.materialized) return false;
      if (!q) return true;
      return (
        row.code.toLowerCase().includes(q) ||
        row.title.toLowerCase().includes(q) ||
        row.synopsis.toLowerCase().includes(q) ||
        (row.cliffhanger?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [unifiedRows, selectedSeasonId, statusFilter, query]);

  const pendingInView = useMemo(
    () => filteredRows.filter((r) => !r.materialized),
    [filteredRows]
  );

  const materializedCount = useMemo(
    () => unifiedRows.filter((r) => r.materialized).length,
    [unifiedRows]
  );

  if (!open) return null;

  const handleBatchMaterialize = async () => {
    if (batching || pendingInView.length === 0) return;
    const targets = pendingInView.slice(0, MAX_BATCH_MATERIALIZE);
    setBatching({
      done: 0,
      total: targets.length,
      currentCode: targets[0].code,
    });
    try {
      await saveProjectToServer();
      let successCount = 0;
      let lastProject: DramaProject | null = null;
      for (let i = 0; i < targets.length; i++) {
        const ep = targets[i];
        setBatching({
          done: i,
          total: targets.length,
          currentCode: ep.code,
        });
        const res = await fetch("/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "materialize_episode",
            projectId,
            episodeId: ep.id,
          }),
        });
        const data = (await res.json()) as {
          project?: DramaProject;
          error?: string;
        };
        if (res.ok && data.project) {
          lastProject = data.project;
          successCount++;
        }
      }
      if (lastProject) {
        await syncProjectFromServer();
      }
      showToast(
        "success",
        `已通过 7-Agent 流水线批量展开 ${successCount}/${targets.length} 集分镜工作流`
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "批量展开分集失败"
      );
    } finally {
      setBatching(null);
    }
  };

  const activeSeasonMeta =
    selectedSeasonId !== "all"
      ? seasonPlan?.seasons.find((s) => s.id === selectedSeasonId)
      : null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !batching) setOpen(false);
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
    >
      <div className="flex h-[86vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0c0e15] shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-600 shadow-lg shadow-violet-600/25">
              <Layers className="h-4.5 w-4.5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-white">
                  全剧分季与全集总览矩阵 · {projectName}
                </h2>
                <span className="rounded-full bg-violet-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-violet-200">
                  已展开 {materializedCount} / 共 {unifiedRows.length} 集
                </span>
                {seasonPlan && (
                  <span className="rounded-full bg-fuchsia-500/15 px-2 py-0.5 text-[10px] font-medium text-fuchsia-200">
                    {seasonPlan.totalSeasons} 季 · 目标每集{" "}
                    {seasonPlan.targetEpisodeDurationSec}s
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400">
                支持百集级分季检索、按需 7-Agent 精修展开（自动衔接上一集悬念记忆）、批量展开最多{" "}
                {MAX_BATCH_MATERIALIZE} 集并一键进入画布
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                createEpisode();
                setOpen(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.05] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              <Plus className="h-3.5 w-3.5" /> 新建分集
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setHarnessModalOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
            >
              <Wrench className="h-3.5 w-3.5" /> Harness 批量成片
            </button>
            <button
              type="button"
              disabled={Boolean(batching)}
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.05] px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/15 hover:text-white disabled:opacity-40"
            >
              <X className="h-3.5 w-3.5" /> 关闭
            </button>
          </div>
        </div>

        {/* Season Tabs + Filter + Batch Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/10 bg-white/[0.02] px-5 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedSeasonId("all")}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                selectedSeasonId === "all"
                  ? "bg-violet-600 text-white"
                  : "bg-white/[0.05] text-slate-400 hover:bg-white/10 hover:text-white"
              }`}
            >
              全部季 ({unifiedRows.length})
            </button>
            {seasonPlan?.seasons.map((se) => (
              <button
                key={se.id}
                type="button"
                onClick={() => setSelectedSeasonId(se.id)}
                title={se.arcSummary}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  selectedSeasonId === se.id
                    ? "bg-fuchsia-600 text-white"
                    : "bg-white/[0.05] text-slate-400 hover:bg-white/10 hover:text-white"
                }`}
              >
                {se.code} · {se.title} ({se.episodeIds.length})
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-white/10 bg-black/40 p-0.5 text-[11px]">
              {(
                [
                  ["all", "全部"],
                  ["materialized", "已展开"],
                  ["planned", "待展开"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setStatusFilter(id)}
                  className={`rounded-md px-2 py-1 font-medium transition ${
                    statusFilter === id
                      ? "bg-white/15 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜集号 / 标题 / 梗概 / 钩子…"
                className="w-52 rounded-lg border border-white/12 bg-black/50 py-1.5 pl-8 pr-3 text-xs text-white outline-none focus:border-violet-500"
              />
            </div>

            {pendingInView.length > 0 && (
              <button
                type="button"
                disabled={Boolean(batching)}
                onClick={() => void handleBatchMaterialize()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3 py-1.5 text-xs font-semibold text-white hover:from-violet-500 hover:to-fuchsia-500 disabled:opacity-60"
              >
                {batching ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    展开 {batching.currentCode} ({batching.done + 1}/
                    {batching.total})…
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    批量展开本屏待展开集（
                    {Math.min(MAX_BATCH_MATERIALIZE, pendingInView.length)} 集）
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Optional Season Arc Banner */}
        {activeSeasonMeta && (
          <div className="flex items-center gap-2 border-b border-fuchsia-500/15 bg-fuchsia-500/5 px-5 py-2 text-[11px] text-fuchsia-200">
            <BookOpen className="h-3.5 w-3.5 shrink-0 text-fuchsia-400" />
            <span>
              <b>
                {activeSeasonMeta.code} {activeSeasonMeta.title}：
              </b>
              {activeSeasonMeta.arcSummary}
            </span>
          </div>
        )}

        {/* Episode Matrix Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          {filteredRows.length === 0 ? (
            <div className="flex h-52 flex-col items-center justify-center rounded-xl border border-dashed border-white/10 text-xs text-slate-500">
              未找到匹配的分集记录，请调整筛选条件或清空关键词
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {filteredRows.map((row) => {
                const isActive = row.id === activeEpisodeId;
                return (
                  <div
                    key={row.id}
                    className={`group flex flex-col justify-between rounded-xl border p-3.5 transition ${
                      isActive
                        ? "border-violet-400 bg-violet-500/15 shadow-lg shadow-violet-500/10"
                        : row.materialized
                          ? "border-white/12 bg-white/[0.03] hover:border-violet-400/50 hover:bg-white/[0.05]"
                          : "border-white/8 bg-black/35 hover:border-fuchsia-400/45 hover:bg-fuchsia-500/[0.04]"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-violet-500/25 px-1.5 py-0.5 font-mono text-[10px] font-bold text-violet-200">
                            {row.code}
                          </span>
                          {row.chapterRange && (
                            <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                              第{row.chapterRange[0]}–{row.chapterRange[1]}章
                            </span>
                          )}
                        </div>
                        {isActive ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-violet-500 px-2 py-0.5 text-[10px] font-bold text-white">
                            当前画布
                          </span>
                        ) : row.materialized ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" /> 已展开
                          </span>
                        ) : (
                          <span className="rounded-full border border-dashed border-fuchsia-400/40 bg-fuchsia-500/10 px-2 py-0.5 text-[10px] font-medium text-fuchsia-200">
                            待按需展开
                          </span>
                        )}
                      </div>

                      <h3 className="mt-2 line-clamp-1 text-xs font-bold text-white">
                        {row.title}
                      </h3>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-300">
                        {row.synopsis}
                      </p>
                      {row.cliffhanger && (
                        <div className="mt-2 rounded-lg bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200">
                          <span className="font-semibold text-amber-300">
                            尾钩：
                          </span>
                          <span className="line-clamp-1 inline">
                            {row.cliffhanger}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-white/8 pt-2.5">
                      <div className="flex items-center gap-2 font-mono text-[10px] text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Clapperboard className="h-3 w-3 text-slate-500" />
                          {row.shotCount} 镜
                        </span>
                        {row.renderedVideoCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-emerald-300">
                            <Film className="h-3 w-3" />
                            {row.renderedVideoCount} 已成片
                          </span>
                        )}
                        {row.targetDurationSec && (
                          <span>~{row.targetDurationSec}s</span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(batching)}
                        onClick={() => {
                          switchEpisode(row.id);
                          setOpen(false);
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                          row.materialized
                            ? "bg-white/10 text-white hover:bg-violet-600"
                            : "bg-fuchsia-600/80 text-white hover:bg-fuchsia-500"
                        }`}
                      >
                        {row.materialized ? (
                          <>
                            <Play className="h-3 w-3" /> 打开画布
                          </>
                        ) : (
                          <>
                            <Sparkles className="h-3 w-3" /> 7-Agent 展开
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
