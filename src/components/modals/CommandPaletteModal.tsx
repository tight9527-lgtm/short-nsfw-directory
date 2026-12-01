"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Clapperboard,
  CornerDownLeft,
  Film,
  Layers,
  LayoutGrid,
  Library,
  MapPin,
  Play,
  Search,
  Settings,
  Smartphone,
  Sparkles,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import { DIRECTOR_STYLE_PRESETS } from "@/lib/directors/presets";

interface PaletteItem {
  id: string;
  group: "actions" | "nodes" | "episodes" | "bible" | "directors";
  groupLabel: string;
  title: string;
  subtitle: string;
  keywords: string;
  badge?: string;
  accent?: string;
  run: () => void;
}

export function CommandPaletteModal() {
  const open = useStudioStore((s) => s.commandPaletteOpen);
  const setOpen = useStudioStore((s) => s.setCommandPaletteOpen);
  const nodes = useStudioStore((s) => s.nodes);
  const assets = useStudioStore((s) => s.assets);
  const scenes = useStudioStore((s) => s.scenes);
  const episodes = useStudioStore((s) => s.episodes);
  const seasonPlan = useStudioStore((s) => s.seasonPlan);
  const activeEpisodeId = useStudioStore((s) => s.activeEpisodeId);
  const canvasViewMode = useStudioStore((s) => s.canvasViewMode);
  const worldContext = useStudioStore((s) => s.worldContext);

  const selectNode = useStudioStore((s) => s.selectNode);
  const switchEpisode = useStudioStore((s) => s.switchEpisode);
  const applyDirectorStyle = useStudioStore((s) => s.applyDirectorStyle);
  const setCanvasViewMode = useStudioStore((s) => s.setCanvasViewMode);
  const setLeftTab = useStudioStore((s) => s.setLeftTab);
  const setTimelineOpen = useStudioStore((s) => s.setTimelineOpen);
  const setReviewModalOpen = useStudioStore((s) => s.setReviewModalOpen);
  const setSeasonMatrixOpen = useStudioStore((s) => s.setSeasonMatrixOpen);
  const setHarnessModalOpen = useStudioStore((s) => s.setHarnessModalOpen);
  const setMonitorModalOpen = useStudioStore((s) => s.setMonitorModalOpen);
  const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen);
  const openLibrary = useStudioStore((s) => s.openLibrary);
  const runWorkflow = useStudioStore((s) => s.runWorkflow);

  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const allItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [
      {
        id: "act_run_all",
        group: "actions",
        groupLabel: "高频动作",
        title: "运行全图工作流",
        subtitle: "执行当前分集 DAG 所有待计算节点（智能命中缓存）",
        keywords: "run workflow execute 运行 全图 执行",
        badge: "Run",
        run: () => void runWorkflow("all", undefined, false),
      },
      {
        id: "act_toggle_view",
        group: "actions",
        groupLabel: "高频动作",
        title:
          canvasViewMode === "storyboard"
            ? "切回无限节点画布"
            : "切换至分镜故事板墙",
        subtitle: "在节点 DAG 与线性导演分镜墙之间即时切换",
        keywords: "storyboard wall graph view 分镜墙 画布 视图",
        badge: "View",
        run: () =>
          setCanvasViewMode(
            canvasViewMode === "storyboard" ? "graph" : "storyboard"
          ),
      },
      {
        id: "act_season_matrix",
        group: "actions",
        groupLabel: "高频动作",
        title: "打开全剧分季与全集矩阵",
        subtitle: "浏览全部季/集、按需 7-Agent 展开或批量展开",
        keywords: "season episode matrix 全集 分季 矩阵",
        badge: "Matrix",
        run: () => setSeasonMatrixOpen(true),
      },
      {
        id: "act_review",
        group: "actions",
        groupLabel: "高频动作",
        title: "进入导演审片台（全集连播 & 批注重拍）",
        subtitle: "支持键盘快捷过审/打回、安全区框与批注写入 Prompt 重拍",
        keywords: "review room approve reject 审片 批注 重拍",
        badge: "Review",
        run: () => setReviewModalOpen(true),
      },
      {
        id: "act_timeline",
        group: "actions",
        groupLabel: "高频动作",
        title: "打开多轨时间线与电影级调色导出",
        subtitle: "23 位导演 FFmpeg 调色、16:9/9:16 导出、SRT 字幕与剪映草稿",
        keywords: "timeline export mp4 srt color grade 时间线 导出 调色 字幕",
        badge: "Export",
        run: () => setTimelineOpen(true),
      },
      {
        id: "act_harness",
        group: "actions",
        groupLabel: "高频动作",
        title: "打开 Short-Drama Harness 自治控制台",
        subtitle: "自治闭环、Eval 评测、预算熔断、HITL 门禁与多集连续成片",
        keywords: "harness eval autonomous 自治 评测 控制台",
        badge: "Harness",
        run: () => setHarnessModalOpen(true),
      },
      {
        id: "act_library",
        group: "actions",
        groupLabel: "高频动作",
        title: "打开跨项目全局资产库",
        subtitle: "复用角色卡、LoRA 与爆款运镜配方",
        keywords: "library global character lora camera 资产库 角色库",
        badge: "Library",
        run: () => openLibrary("characters"),
      },
      {
        id: "act_monitor",
        group: "actions",
        groupLabel: "高频动作",
        title: "打开 ComfyUI & GPU/CPU 实时监控",
        subtitle: "查看本机显存、队列状态与算力节点健康度",
        keywords: "monitor gpu cpu comfyui 监控 显存",
        badge: "Monitor",
        run: () => setMonitorModalOpen(true),
      },
      {
        id: "act_settings",
        group: "actions",
        groupLabel: "高频动作",
        title: "打开运行时引擎与 Live/Sandbox 设置",
        subtitle: "配置 LLM、ComfyUI、TTS 与云视频供应商",
        keywords: "settings live sandbox comfyui tts llm 设置",
        badge: "Settings",
        run: () => setSettingsOpen(true),
      },
    ];

    // Episodes (including planned outlines)
    const epSeen = new Set<string>();
    const outlines = seasonPlan?.outlines ?? [];
    for (const o of outlines) {
      epSeen.add(o.id);
      const isMat = episodes.some((e) => e.id === o.id);
      items.push({
        id: `ep_${o.id}`,
        group: "episodes",
        groupLabel: "分集跳转",
        title: `${o.code} · ${o.title}`,
        subtitle: o.synopsis,
        keywords: `${o.code} ${o.title} ${o.synopsis} ${o.seasonCode} 分集`,
        badge:
          o.id === activeEpisodeId
            ? "当前集"
            : isMat
              ? "已展开"
              : "按需展开",
        run: () => switchEpisode(o.id),
      });
    }
    for (const ep of episodes) {
      if (epSeen.has(ep.id)) continue;
      items.push({
        id: `ep_${ep.id}`,
        group: "episodes",
        groupLabel: "分集跳转",
        title: `${ep.code} · ${ep.title}`,
        subtitle: ep.synopsis || `共 ${ep.nodes.length} 个工作流节点`,
        keywords: `${ep.code} ${ep.title} 分集`,
        badge: ep.id === activeEpisodeId ? "当前集" : "已展开",
        run: () => switchEpisode(ep.id),
      });
    }

    // Current canvas nodes
    for (const n of nodes) {
      const promptPreview =
        "prompt" in n.data && typeof n.data.prompt === "string"
          ? n.data.prompt.slice(0, 60)
          : "dialogue" in n.data && typeof n.data.dialogue === "string"
            ? n.data.dialogue.slice(0, 60)
            : `节点类型：${n.type}`;
      items.push({
        id: `node_${n.id}`,
        group: "nodes",
        groupLabel: "画布节点",
        title: n.data.label,
        subtitle: promptPreview,
        keywords: `${n.data.label} ${n.type} ${promptPreview} 节点`,
        badge: n.type.toUpperCase(),
        run: () => {
          setCanvasViewMode("graph");
          selectNode(n.id);
        },
      });
    }

    // Characters & Scenes
    for (const c of assets) {
      items.push({
        id: `char_${c.id}`,
        group: "bible",
        groupLabel: "角色与场景圣经",
        title: `@${c.alias} · ${c.role}`,
        subtitle: c.appearance.slice(0, 64),
        keywords: `@${c.alias} ${c.name} ${c.role} ${c.appearance} 角色`,
        badge: "角色",
        accent: c.accentColor,
        run: () => setLeftTab("assets"),
      });
    }
    for (const sc of scenes) {
      items.push({
        id: `scene_${sc.id}`,
        group: "bible",
        groupLabel: "角色与场景圣经",
        title: `#${sc.alias}`,
        subtitle: `${sc.environment.slice(0, 40)} · ${sc.lighting.slice(0, 28)}`,
        keywords: `#${sc.alias} ${sc.name} ${sc.environment} ${sc.lighting} 场景`,
        badge: "场景",
        accent: sc.accentColor,
        run: () => setLeftTab("assets"),
      });
    }

    // 23 Master Directors
    for (const d of DIRECTOR_STYLE_PRESETS) {
      items.push({
        id: `dir_${d.id}`,
        group: "directors",
        groupLabel: "切换大师导演风格",
        title: `切换导演风格：${d.name} (${d.englishName})`,
        subtitle: `${d.lane} · 代表作：${d.representativeWorks}`,
        keywords: `${d.name} ${d.englishName} ${d.lane} ${d.representativeWorks} ${d.signatureSummary} 导演 风格`,
        badge:
          worldContext?.directorStyleId === d.id ? "当前风格" : d.lane,
        accent: d.accentColor,
        run: () => applyDirectorStyle(d.id),
      });
    }

    return items;
  }, [
    nodes,
    assets,
    scenes,
    episodes,
    seasonPlan,
    activeEpisodeId,
    canvasViewMode,
    worldContext?.directorStyleId,
    runWorkflow,
    setCanvasViewMode,
    setSeasonMatrixOpen,
    setReviewModalOpen,
    setTimelineOpen,
    setHarnessModalOpen,
    openLibrary,
    setMonitorModalOpen,
    setSettingsOpen,
    switchEpisode,
    selectNode,
    setLeftTab,
    applyDirectorStyle,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 40);
    const terms = q.split(/\s+/).filter(Boolean);
    return allItems
      .filter((item) => {
        const hay =
          `${item.title} ${item.subtitle} ${item.keywords} ${item.groupLabel}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .slice(0, 40);
  }, [allItems, query]);

  const safeIdx = Math.min(activeIdx, Math.max(0, filtered.length - 1));

  if (!open) return null;

  const executeItem = (item: PaletteItem | undefined) => {
    if (!item) return;
    setOpen(false);
    item.run();
  };

  const renderIcon = (item: PaletteItem) => {
    if (item.group === "directors") {
      return (
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: item.accent ?? "#A855F7" }}
        />
      );
    }
    if (item.group === "episodes") return <Layers className="h-3.5 w-3.5 text-fuchsia-400" />;
    if (item.group === "nodes") return <Clapperboard className="h-3.5 w-3.5 text-cyan-400" />;
    if (item.group === "bible") {
      return item.badge === "角色" ? (
        <Users className="h-3.5 w-3.5 text-amber-400" />
      ) : (
        <MapPin className="h-3.5 w-3.5 text-cyan-400" />
      );
    }
    if (item.id === "act_run_all") return <Play className="h-3.5 w-3.5 text-violet-400" />;
    if (item.id === "act_toggle_view") return <LayoutGrid className="h-3.5 w-3.5 text-fuchsia-400" />;
    if (item.id === "act_review") return <Smartphone className="h-3.5 w-3.5 text-pink-400" />;
    if (item.id === "act_timeline") return <Film className="h-3.5 w-3.5 text-rose-400" />;
    if (item.id === "act_harness") return <Wrench className="h-3.5 w-3.5 text-emerald-400" />;
    if (item.id === "act_library") return <Library className="h-3.5 w-3.5 text-amber-400" />;
    if (item.id === "act_monitor") return <Activity className="h-3.5 w-3.5 text-cyan-400" />;
    if (item.id === "act_settings") return <Settings className="h-3.5 w-3.5 text-slate-300" />;
    return <Sparkles className="h-3.5 w-3.5 text-violet-400" />;
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 px-4 pt-[12vh] backdrop-blur-sm"
    >
      <div className="flex max-h-[72vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0e111a] shadow-2xl shadow-black/80">
        {/* Search Input */}
        <div className="flex items-center gap-2.5 border-b border-white/10 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-violet-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                executeItem(filtered[safeIdx]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                setOpen(false);
              }
            }}
            placeholder="搜索节点、分集、@角色、#场景、23 位大师导演或工作室指令…"
            className="flex-1 bg-transparent text-sm text-white outline-none placeholder:text-slate-500"
          />
          <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
            ESC
          </span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              未匹配到相关节点、角色、导演或命令
            </div>
          ) : (
            <div className="space-y-0.5">
              {filtered.map((item, idx) => {
                const selected = idx === safeIdx;
                const prevGroup = idx > 0 ? filtered[idx - 1].groupLabel : null;
                return (
                  <React.Fragment key={item.id}>
                    {item.groupLabel !== prevGroup && (
                      <div className="px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        {item.groupLabel}
                      </div>
                    )}
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => executeItem(item)}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
                        selected
                          ? "bg-violet-600/25 text-white ring-1 ring-violet-400/50"
                          : "text-slate-300 hover:bg-white/[0.04]"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {renderIcon(item)}
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-white">
                            {item.title}
                          </div>
                          <div className="truncate text-[10px] text-slate-400">
                            {item.subtitle}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {item.badge && (
                          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-slate-200">
                            {item.badge}
                          </span>
                        )}
                        {selected && (
                          <CornerDownLeft className="h-3.5 w-3.5 text-violet-300" />
                        )}
                      </div>
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between border-t border-white/10 bg-black/40 px-4 py-2 text-[10px] text-slate-400">
          <div className="flex items-center gap-3">
            <span>↑ / ↓ 选择</span>
            <span>Enter 执行</span>
            <span>ESC 关闭</span>
          </div>
          <span>DramaFlow 导演指令面板 · Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
