"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Bot,
  ChevronDown,
  Clapperboard,
  CloudUpload,
  Download,
  ExternalLink,
  FolderKanban,
  Layers,
  LayoutGrid,
  Library,
  Loader2,
  MoreHorizontal,
  Play,
  Plus,
  Radio,
  Redo2,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Smartphone,
  Sparkles,
  Square,
  Undo2,
  Upload,
  Users,
  Wrench,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import { computeWorkflowCostReport } from "@/lib/engine/cost";
import {
  DIRECTOR_CATEGORIES,
  DIRECTOR_STYLE_PRESETS,
  getDirectorPreset,
  type DirectorCategoryId,
} from "@/lib/directors/presets";

export function TopToolbar() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [directorMenuOpen, setDirectorMenuOpen] = useState(false);
  const [directorCategory, setDirectorCategory] = useState<
    DirectorCategoryId | "all"
  >("all");

  const projectName = useStudioStore((s) => s.projectName);
  const projectId = useStudioStore((s) => s.projectId);
  const nodes = useStudioStore((s) => s.nodes);
  const edges = useStudioStore((s) => s.edges);
  const assets = useStudioStore((s) => s.assets);
  const scenes = useStudioStore((s) => s.scenes);
  const worldContext = useStudioStore((s) => s.worldContext);
  const applyDirectorStyle = useStudioStore((s) => s.applyDirectorStyle);
  const episodes = useStudioStore((s) => s.episodes);
  const activeEpisodeId = useStudioStore((s) => s.activeEpisodeId);
  const seasonPlan = useStudioStore((s) => s.seasonPlan);
  const runtimeSettings = useStudioStore((s) => s.runtimeSettings);
  const isRunning = useStudioStore((s) => s.isRunning);
  const isProducingNovel = useStudioStore((s) => s.isProducingNovel);
  const cancelActiveProduction = useStudioStore((s) => s.cancelActiveProduction);
  const leftTab = useStudioStore((s) => s.leftTab);
  const canvasViewMode = useStudioStore((s) => s.canvasViewMode);
  const setCanvasViewMode = useStudioStore((s) => s.setCanvasViewMode);
  const timelineOpen = useStudioStore((s) => s.timelineOpen);
  const pastLen = useStudioStore((s) => s.past.length);
  const futureLen = useStudioStore((s) => s.future.length);

  const setLeftTab = useStudioStore((s) => s.setLeftTab);
  const setTimelineOpen = useStudioStore((s) => s.setTimelineOpen);
  const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen);
  const openGallery = useStudioStore((s) => s.openGallery);
  const setCostModalOpen = useStudioStore((s) => s.setCostModalOpen);
  const setDeployModalOpen = useStudioStore((s) => s.setDeployModalOpen);
  const setReviewModalOpen = useStudioStore((s) => s.setReviewModalOpen);
  const setSeasonMatrixOpen = useStudioStore((s) => s.setSeasonMatrixOpen);
  const setCommandPaletteOpen = useStudioStore((s) => s.setCommandPaletteOpen);
  const setJobsDrawerOpen = useStudioStore((s) => s.setJobsDrawerOpen);
  const setHarnessModalOpen = useStudioStore((s) => s.setHarnessModalOpen);
  const setMonitorModalOpen = useStudioStore((s) => s.setMonitorModalOpen);
  const openLibrary = useStudioStore((s) => s.openLibrary);
  const switchEpisode = useStudioStore((s) => s.switchEpisode);
  const createEpisode = useStudioStore((s) => s.createEpisode);
  const collabConnected = useStudioStore((s) => s.collabConnected);
  const collabPeers = useStudioStore((s) => s.collabPeers);
  const runWorkflow = useStudioStore((s) => s.runWorkflow);
  const autoLayout = useStudioStore((s) => s.autoLayout);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const loadInitialProject = useStudioStore((s) => s.loadInitialProject);
  const importWorkflowJson = useStudioStore((s) => s.importWorkflowJson);

  const costReport = useMemo(() => computeWorkflowCostReport(nodes), [nodes]);

  const handleExportWorkflow = () => {
    const payload = {
      id: projectId,
      name: projectName,
      exportedAt: new Date().toISOString(),
      nodes,
      edges,
      assets,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${projectId}.dramaflow.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <header className="relative z-30 flex h-13 shrink-0 items-center justify-between gap-1.5 border-b border-white/10 bg-[#0d0f16] px-2.5 whitespace-nowrap">
      {/* Left Brand + Panel Switchers */}
      <div className="flex min-w-0 shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => openGallery("projects")}
          title="切换项目或打开工作流模板广场"
          className="group flex shrink-0 items-center gap-2 rounded-lg px-1.5 py-1 text-left transition hover:bg-white/[0.06]"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-fuchsia-500 shadow-lg shadow-violet-500/25">
            <Sparkles className="h-4 w-4 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold tracking-tight text-white">
                DramaFlow
              </span>
              <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-violet-300">
                v0.30
              </span>
              <FolderKanban className="h-3 w-3 text-slate-400 group-hover:text-violet-300" />
            </div>
            <div className="flex max-w-[92px] items-center gap-1 truncate text-[10px] text-slate-400 2xl:max-w-[130px]">
              <span className="truncate">{projectName}</span>
              <ChevronDown className="h-3 w-3 shrink-0" />
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => openGallery("create")}
          title="新建项目：支持导入小说一键 Agent 改编成片，或创建空白画布"
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-fuchsia-500/35 bg-fuchsia-500/15 px-2 py-1.5 text-xs font-semibold text-fuchsia-200 transition hover:bg-fuchsia-500/25"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" /> 新建
        </button>

        <div className="h-5 w-px shrink-0 bg-white/10" />

        {/* Multi-Season + Episode Switcher Pill */}
        <div className="hidden shrink-0 items-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.03] p-0.5 xl:flex">
          {seasonPlan && seasonPlan.seasons.length > 1 && (
            <select
              value={
                episodes.find((e) => e.id === activeEpisodeId)?.seasonId ??
                seasonPlan.seasons[0].id
              }
              onChange={(e) => {
                const targetSeason = seasonPlan.seasons.find(
                  (s) => s.id === e.target.value
                );
                if (targetSeason?.episodeIds[0]) {
                  switchEpisode(targetSeason.episodeIds[0]);
                }
              }}
              title={`Agent 自主规划 ${seasonPlan.totalSeasons} 季 × 共 ${seasonPlan.totalEpisodes} 集`}
              className="rounded-md bg-fuchsia-500/20 px-1.5 py-1 font-mono text-[10px] font-bold text-fuchsia-200 outline-none"
            >
              {seasonPlan.seasons.map((se) => (
                <option key={se.id} value={se.id} className="bg-[#12151f] text-white">
                  {se.code} ({se.episodeIds.length}集)
                </option>
              ))}
            </select>
          )}
          {(() => {
            const activeSeasonId =
              episodes.find((e) => e.id === activeEpisodeId)?.seasonId ??
              seasonPlan?.seasons[0]?.id;
            const activeEpItem =
              seasonPlan && activeSeasonId
                ? seasonPlan.outlines.find((o) => o.id === activeEpisodeId) ??
                  seasonPlan.outlines.find((o) => o.seasonId === activeSeasonId)
                : episodes.find((e) => e.id === activeEpisodeId) ?? episodes[0];
            return activeEpItem ? (
              <button
                type="button"
                onClick={() => setSeasonMatrixOpen(true)}
                title={`当前分集 ${activeEpItem.code} · 点击展开全剧分季与全集矩阵`}
                className="shrink-0 whitespace-nowrap rounded-md bg-violet-600 px-1.5 py-1 font-mono text-[10px] font-semibold text-white transition hover:bg-violet-500"
              >
                {activeEpItem.code}
              </button>
            ) : null;
          })()}
          <button
            type="button"
            onClick={() => setSeasonMatrixOpen(true)}
            title="打开全剧分季与全集总览矩阵（支持搜索、按需展开与批量展开）"
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-violet-500/30 bg-violet-500/15 px-1.5 py-1 text-[10px] font-semibold text-violet-200 hover:bg-violet-500/30"
          >
            <Layers className="h-3 w-3 shrink-0" />
            全集({seasonPlan?.totalEpisodes ?? episodes.length})
          </button>
          <button
            type="button"
            onClick={() => createEpisode()}
            title="新建下一分集（共享全剧 @角色 与 #场景 圣经）"
            className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
          <button
            type="button"
            onClick={() => setLeftTab(leftTab === "agent" ? null : "agent")}
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-xs font-medium transition ${
              leftTab === "agent"
                ? "bg-violet-500/25 text-violet-200"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Bot className="h-3.5 w-3.5 shrink-0" /> 导演
          </button>
          <button
            type="button"
            onClick={() => setLeftTab(leftTab === "assets" ? null : "assets")}
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-xs font-medium transition ${
              leftTab === "assets"
                ? "bg-amber-500/25 text-amber-200"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Users className="h-3.5 w-3.5 shrink-0" /> 圣经({assets.length + scenes.length})
          </button>
          <button
            type="button"
            onClick={() =>
              setCanvasViewMode(
                canvasViewMode === "storyboard" ? "graph" : "storyboard"
              )
            }
            title="在无限节点画布与线性分镜故事板墙之间一键切换（数据实时双向同步）"
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-xs font-medium transition ${
              canvasViewMode === "storyboard"
                ? "bg-fuchsia-500/30 text-fuchsia-200"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5 shrink-0" />{" "}
            {canvasViewMode === "storyboard" ? "画布" : "分镜墙"}
          </button>
          <button
            type="button"
            onClick={() => setTimelineOpen(!timelineOpen)}
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-xs font-medium transition ${
              timelineOpen
                ? "bg-pink-500/25 text-pink-200"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Clapperboard className="h-3.5 w-3.5 shrink-0" /> 时间线
          </button>
          <button
            type="button"
            onClick={() => setReviewModalOpen(true)}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-xs font-medium text-pink-300 hover:bg-pink-500/15"
          >
            <Smartphone className="h-3.5 w-3.5 shrink-0" /> 审片
          </button>
        </div>

        {/* Master Director Style Direction Quick Switcher */}
        <div className="relative shrink-0">
          {(() => {
            const activeDir = getDirectorPreset(worldContext?.directorStyleId);
            return (
              <button
                type="button"
                onClick={() => setDirectorMenuOpen((v) => !v)}
                title={
                  activeDir
                    ? `当前风格定向：${activeDir.name}（${activeDir.lane}）· 点击切换`
                    : "选择主流大师导演风格定向（王家卫/诺兰/维伦纽瓦/张艺谋/大卫·芬奇/昆汀/奉俊昊/杜琪峰）"
                }
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 py-1 text-xs font-semibold transition ${
                  activeDir
                    ? "border-fuchsia-500/45 bg-fuchsia-500/15 text-fuchsia-200 hover:bg-fuchsia-500/25"
                    : "border-white/12 bg-white/[0.04] text-slate-300 hover:bg-white/10"
                }`}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: activeDir?.accentColor ?? "#A855F7",
                  }}
                />
                <span>{activeDir ? activeDir.name : "风格"}</span>
                <ChevronDown className="h-3 w-3 shrink-0 opacity-75" />
              </button>
            );
          })()}

          {directorMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setDirectorMenuOpen(false)}
              />
              <div className="absolute left-0 top-full z-50 mt-2 w-[430px] rounded-xl border border-white/15 bg-[#121520] p-2.5 shadow-2xl shadow-black/70 whitespace-normal">
                <div className="mb-2 flex items-center justify-between px-1">
                  <span className="text-[11px] font-bold text-white">
                    大师导演风格定向（{DIRECTOR_STYLE_PRESETS.length} 位全赛道大师 · 全剧生效）
                  </span>
                  {worldContext?.directorStyleId && (
                    <button
                      type="button"
                      onClick={() => {
                        applyDirectorStyle(null);
                        setDirectorMenuOpen(false);
                      }}
                      className="text-[10px] text-slate-400 hover:text-white"
                    >
                      恢复自由风格
                    </button>
                  )}
                </div>
                <div className="mb-2 flex flex-wrap gap-1 px-0.5">
                  <button
                    type="button"
                    onClick={() => setDirectorCategory("all")}
                    className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                      directorCategory === "all"
                        ? "bg-fuchsia-600 text-white"
                        : "bg-white/[0.05] text-slate-400 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    全部 ({DIRECTOR_STYLE_PRESETS.length})
                  </button>
                  {DIRECTOR_CATEGORIES.map((cat) => {
                    const count = DIRECTOR_STYLE_PRESETS.filter(
                      (d) => d.category === cat.id
                    ).length;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setDirectorCategory(cat.id)}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                          directorCategory === cat.id
                            ? "bg-violet-600 text-white"
                            : "bg-white/[0.05] text-slate-400 hover:bg-white/10 hover:text-white"
                        }`}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: cat.accentColor }}
                        />
                        {cat.label} ({count})
                      </button>
                    );
                  })}
                </div>
                <div className="grid max-h-[380px] grid-cols-1 gap-1.5 overflow-y-auto pr-0.5">
                  {(directorCategory === "all"
                    ? DIRECTOR_STYLE_PRESETS
                    : DIRECTOR_STYLE_PRESETS.filter(
                        (d) => d.category === directorCategory
                      )
                  ).map((d) => {
                    const selected = worldContext?.directorStyleId === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          applyDirectorStyle(d.id);
                          setDirectorMenuOpen(false);
                        }}
                        className={`flex flex-col rounded-lg border p-2 text-left transition ${
                          selected
                            ? "border-fuchsia-400/70 bg-fuchsia-500/15"
                            : "border-white/10 bg-white/[0.02] hover:border-white/25 hover:bg-white/[0.06]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: d.accentColor }}
                            />
                            <span className="text-xs font-bold text-white">
                              {d.name}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {d.englishName}
                            </span>
                          </div>
                          <span className="rounded bg-white/8 px-1.5 py-0.5 text-[9px] font-medium text-fuchsia-200">
                            {d.lane}
                          </span>
                        </div>
                        <div className="mt-1 text-[10px] text-slate-400">
                          代表作：{d.representativeWorks}
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-slate-300">
                          {d.signatureSummary}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Center Execution Controls */}
      <div className="flex shrink-0 items-center gap-1.5">
        <div className="hidden shrink-0 items-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.03] p-0.5 lg:flex">
          <button
            type="button"
            disabled={pastLen === 0}
            onClick={undo}
            title="撤销 (Ctrl+Z)"
            className="rounded p-1.5 text-slate-300 hover:bg-white/10 disabled:opacity-30"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={futureLen === 0}
            onClick={redo}
            title="重做 (Ctrl+Y)"
            className="rounded p-1.5 text-slate-300 hover:bg-white/10 disabled:opacity-30"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={autoLayout}
            title="Dagre 一键自动排版"
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded p-1.5 text-[11px] text-slate-300 hover:bg-white/10 2xl:px-2 2xl:py-1"
          >
            <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden 2xl:inline">排版</span>
          </button>
        </div>

        <button
          type="button"
          disabled={isRunning || isProducingNovel}
          onClick={() => void runWorkflow("all", undefined, false)}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3 py-1.5 text-xs font-semibold text-white shadow-lg shadow-violet-600/25 transition hover:from-violet-500 hover:to-fuchsia-500 disabled:opacity-50"
        >
          {isRunning || isProducingNovel ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          ) : (
            <Play className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>
            {isProducingNovel ? "成片中…" : isRunning ? "执行中…" : "运行全图"}
          </span>
        </button>

        {(isRunning || isProducingNovel) && (
          <button
            type="button"
            onClick={() => void cancelActiveProduction()}
            title="手动中断当前一键成片或工作流执行任务（已完成节点自动保留）"
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-rose-400/50 bg-rose-600/90 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-600/30 transition hover:bg-rose-500"
          >
            <Square className="h-3 w-3 shrink-0 fill-current" />
            <span>中断</span>
          </button>
        )}

        <button
          type="button"
          disabled={isRunning}
          onClick={() => void runWorkflow("all", undefined, true)}
          title="忽略内容哈希缓存，强制全图重算"
          className="shrink-0 rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-slate-300 hover:bg-white/10 disabled:opacity-40"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Right Core Actions + Compact "更多" Utility Dropdown (Zero Overflow at 1280-1440px) */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          title="打开全局导演指令面板（搜索节点、分集、@角色、#场景、23 位大师导演或高频动作 · Ctrl+K）"
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-white/12 bg-white/[0.04] px-2 py-1.5 text-[11px] font-medium text-slate-300 hover:border-violet-400/40 hover:bg-white/10 hover:text-white"
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-violet-300" />
          <span className="hidden font-mono text-[10px] text-slate-400 2xl:inline">
            Ctrl+K
          </span>
        </button>

        <button
          type="button"
          onClick={() => openLibrary("characters")}
          title="打开跨项目全局角色 / LoRA / 爆款运镜配方资产库"
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-amber-500/35 bg-amber-500/15 px-2 py-1.5 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25"
        >
          <Library className="h-3.5 w-3.5 shrink-0" />
          <span>资产库</span>
        </button>

        <button
          type="button"
          onClick={() => setHarnessModalOpen(true)}
          title="打开 Short-Drama Harness 控制台（自治闭环 / Eval 评测 / 预算熔断 / HITL 门禁 / 快照回滚 / CLI & MCP）"
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2 py-1.5 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/25"
        >
          <Wrench className="h-3.5 w-3.5 shrink-0" />
          <span>Harness</span>
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
            runtimeSettings.mode === "live"
              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
              : "border-white/12 bg-white/[0.04] text-slate-200 hover:bg-white/10"
          }`}
        >
          <Settings className="h-3.5 w-3.5 shrink-0" />
          <span>{runtimeSettings.mode === "live" ? "Live" : "Sandbox"}</span>
        </button>

        {/* Hidden JSON import input */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === "string") {
                importWorkflowJson(reader.result);
              }
            };
            reader.readAsText(file);
            e.target.value = "";
          }}
        />

        {/* Compact "更多" Utility Dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-label="更多工具"
            title="更多工具：全集矩阵 / 后台任务 / 部署 GPU / 算力成本 / 多人协同 / 导入导出"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] px-2 py-1.5 text-xs text-slate-200 hover:bg-white/10"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">更多</span>
          </button>

          {moreOpen && (
            <>
              <div
                onClick={() => setMoreOpen(false)}
                className="fixed inset-0 z-40"
              />
              <div className="absolute right-0 top-10 z-50 w-56 space-y-1 rounded-xl border border-white/15 bg-[#12151f] p-1.5 text-xs shadow-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setSeasonMatrixOpen(true);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-violet-200 hover:bg-violet-500/15"
                >
                  <span className="flex items-center gap-2">
                    <Layers className="h-3.5 w-3.5 text-violet-400" />
                    <span>全剧分季与全集矩阵</span>
                  </span>
                  <span className="font-mono text-[10px] text-violet-300">
                    {seasonPlan?.totalEpisodes ?? episodes.length}集
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setMonitorModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-cyan-200 hover:bg-cyan-500/15"
                >
                  <Activity className="h-3.5 w-3.5 text-cyan-400" />
                  <span>ComfyUI & GPU/CPU/内存监控</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setJobsDrawerOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-200 hover:bg-white/10"
                >
                  <Activity className="h-3.5 w-3.5 text-sky-400" />
                  <span>持久化后台任务历史</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setDeployModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-200 hover:bg-white/10"
                >
                  <CloudUpload className="h-3.5 w-3.5 text-cyan-400" />
                  <span>LightCC / RunPod GPU 部署</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setCostModalOpen(true);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-slate-200 hover:bg-white/10"
                >
                  <span className="flex items-center gap-2">
                    <BarChart3 className="h-3.5 w-3.5 text-emerald-400" />
                    <span>算力精算 & 磁盘缓存</span>
                  </span>
                  <span className="font-mono text-[10px] text-emerald-300">
                    ¥{costReport.lightccDirtyCny.toFixed(2)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    window.open(
                      `/?project=${encodeURIComponent(projectId)}`,
                      "_blank"
                    );
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-slate-200 hover:bg-white/10"
                >
                  <span className="flex items-center gap-2">
                    <Radio
                      className={`h-3.5 w-3.5 ${
                        collabConnected ? "text-emerald-400" : "text-slate-500"
                      }`}
                    />
                    <span>新开 Yjs 协同分屏</span>
                  </span>
                  <span className="flex items-center gap-1 text-[10px] text-violet-300">
                    {Math.max(1, collabPeers.length)}人
                    <ExternalLink className="h-2.5 w-2.5" />
                  </span>
                </button>
                <div className="my-1 h-px bg-white/10" />
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-200 hover:bg-white/10"
                >
                  <Upload className="h-3.5 w-3.5 text-slate-400" />
                  <span>导入工作流 JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    handleExportWorkflow();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-200 hover:bg-white/10"
                >
                  <Download className="h-3.5 w-3.5 text-slate-400" />
                  <span>导出工作流 JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    void loadInitialProject(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-rose-300 hover:bg-rose-500/15"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>重置示范短剧流</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
