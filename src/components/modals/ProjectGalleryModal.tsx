"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  Copy,
  FilePlus2,
  FileText,
  Film,
  FolderKanban,
  Layers,
  Loader2,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import {
  ProductionCancelledError,
  useStudioStore,
} from "@/store/useStudioStore";
import type {
  DramaSeasonPlan,
  OneClickProductionRecord,
} from "@/types/workflow";
import { DirectorStyleSelector } from "@/components/shared/DirectorStyleSelector";
import { MultiAgentPipelinePanel } from "@/components/shared/MultiAgentPipelinePanel";

const SAMPLE_NOVEL_TEXT = `《雨夜回响》第一章：天台旧约

深秋暴雨夜，霓虹雨水拍打着金融塔顶层的湿滑玻璃幕墙。沈青鸢撑着黑伞独自站在风口，冷冽目光落在不远处缓缓走来的顾沉舟身上。

顾沉舟解开黑色羊绒大衣的扣子，低声笑道：“三年了，青鸢，你还是喜欢挑下雨的夜晚和我算账。”

沈青鸢举起手中的加密芯片，在雨幕闪烁的霓虹反光下微微眯眼：“三年前地下拍卖厅那份失踪的协议，今晚必须有个结果。顾沉舟，你以为改了名字，就能抹掉一切？”

电光掠过二人面庞，顾沉舟迈前一步，声音低沉而克制：“如果我说，那份协议是我当年亲手藏起来保护你的，你信吗？”

雨势骤急，天台电梯门突然滑开，白薇带着安保人员冲出暗红走廊，举起终端厉声道：“顾沉舟，董事会已经下令封锁顶层，把芯片交出来！”`;

const SAMPLE_MULTI_SEASON_NOVEL = `第一卷：霓虹暗影·初入迷局

第一章：暴雨天台的失踪协议
深秋暴雨夜，霓虹雨水拍打着金融塔顶层的湿滑玻璃幕墙。沈青鸢撑着黑伞站在风口，将加密芯片亮在顾沉舟眼前：“三年前地下拍卖厅那份失踪的协议，今晚必须有个结果。”
顾沉舟扣上黑色羊绒大衣，低声道：“那份协议是我当年亲手藏起来保护你的。白薇已经封锁了电梯，跟我从停机坪撤离！”

第二章：暗红走廊的反杀突围
警报红光在地下金属走廊疯狂闪烁，白薇带着安保小队堵住出口，冷笑道：“顾沉舟，你以为改名换姓就能逃出董事会的手心？”
沈青鸢猛然启动全息干扰器，全场灯光瞬间熄灭，两人借着雨幕破窗潜入霓虹街道，芯片的生物密钥在黑暗中亮起幽蓝倒计时。

第三章：秘密实验室的旧档案
凌晨三点的赛博暗室里，沈青鸢解码出三年前的原始录音，震惊地发现当年出卖父亲的并非顾沉舟，而是隐藏在董事会背后的代号“夜枭”。
顾沉舟握紧她的手腕：“现在你信我了吗？但夜枭已经启动了全城通缉，明晚的慈善晚宴是我们唯一的反击窗口。”

第二卷：财团风暴·真相撕裂

第四章：奢华夜厅的致命博弈
水晶吊灯映照着暗红丝绒宴会厅，白薇举杯宣布收购沈氏集团残余股权。全场哗然之际，宴会厅巨幕突然被黑客劫持，三年前的违规交易证据公之于众！
沈青鸢身着酒红战裙步入大厅，冷冷开口：“白总监，这份贺礼，你还满意吗？”

第五章：天台终局与新幕后黑手
董事会在资本雪崩中宣布紧急停牌，白薇落荒而逃，却在顶层天台按下红色按钮：“你们以为扳倒我就结束了吗？真正的夜枭，就在境外暗网注视着你们！”
手机屏幕突然弹出一条匿名加密消息——“游戏才刚刚开始，第二轮赌局在海外港口等你。”沈青鸢与顾沉舟对视一眼，转身踏入暴雨夜色。`;

const DURATION_PRESETS = [
  { sec: 30, label: "30秒 · 极速强钩子微短剧" },
  { sec: 60, label: "60秒 · 标准竖屏微短剧（推荐）" },
  { sec: 90, label: "90秒 · 强剧情反转短剧" },
  { sec: 120, label: "120秒 · 精品中短剧" },
  { sec: 180, label: "180秒 · 长篇叙事剧集" },
];

const GENRE_PRESETS = [
  "都市悬疑情感微短剧",
  "古风仙侠权谋短剧",
  "赛博朋克暗黑短剧",
  "民国豪门谍战短剧",
  "校园奇幻青春短剧",
];

export function ProjectGalleryModal() {
  const open = useStudioStore((s) => s.galleryOpen);
  const galleryInitialTab = useStudioStore((s) => s.galleryInitialTab);
  const setOpen = useStudioStore((s) => s.setGalleryOpen);
  const projectId = useStudioStore((s) => s.projectId);
  const projects = useStudioStore((s) => s.projects);
  const templates = useStudioStore((s) => s.templates);
  const fetchProjectsAndTemplates = useStudioStore(
    (s) => s.fetchProjectsAndTemplates
  );
  const loadInitialProject = useStudioStore((s) => s.loadInitialProject);
  const createBlankProject = useStudioStore((s) => s.createBlankProject);
  const produceProjectFromNovel = useStudioStore(
    (s) => s.produceProjectFromNovel
  );
  const cancelActiveProduction = useStudioStore(
    (s) => s.cancelActiveProduction
  );
  const isProducingGlobal = useStudioStore((s) => s.isProducingNovel);
  const novelProductionStageGlobal = useStudioStore(
    (s) => s.novelProductionStage
  );
  const activeProduction = useStudioStore((s) => s.activeProduction);
  const pipelineConfig = useStudioStore((s) => s.pipelineConfig);
  const setPipelineConfig = useStudioStore((s) => s.setPipelineConfig);
  const createProjectFromTemplate = useStudioStore(
    (s) => s.createProjectFromTemplate
  );
  const cloneCurrentProject = useStudioStore((s) => s.cloneCurrentProject);
  const renameCurrentProject = useStudioStore((s) => s.renameCurrentProject);
  const deleteProjectById = useStudioStore((s) => s.deleteProjectById);
  const globalLibrary = useStudioStore((s) => s.globalLibrary);
  const showToast = useStudioStore((s) => s.showToast);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<"create" | "templates" | "projects">(
    galleryInitialTab
  );
  const [createMode, setCreateMode] = useState<"novel" | "blank">("novel");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [renamingName, setRenamingName] = useState<string | null>(null);
  const [recentProductions, setRecentProductions] = useState<
    OneClickProductionRecord[]
  >([]);
  const [selectedGlobalCharIds, setSelectedGlobalCharIds] = useState<string[]>(
    []
  );

  const toggleGlobalChar = (id: string) => {
    setSelectedGlobalCharIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  // Blank project state
  const [blankName, setBlankName] = useState("");
  const [blankGenre, setBlankGenre] = useState("都市悬疑情感微短剧");
  const [blankDirectorId, setBlankDirectorId] = useState<string | null>(null);
  const [blankAspect, setBlankAspect] = useState<"9:16" | "16:9">("9:16");
  const [creatingBlank, setCreatingBlank] = useState(false);

  // Novel-to-Film Agent state (Agent dynamically decides total Seasons & Episodes from duration + story!)
  const [novelTitle, setNovelTitle] = useState("");
  const [novelText, setNovelText] = useState("");
  const [novelFileName, setNovelFileName] = useState<string | null>(null);
  const [uploadedNovelFile, setUploadedNovelFile] = useState<File | null>(null);
  const [novelGenre, setNovelGenre] = useState("都市悬疑情感微短剧");
  const [novelDirectorId, setNovelDirectorId] = useState<string | null>(null);
  const [targetEpisodeDurationSec, setTargetEpisodeDurationSec] = useState(60);
  const [aspectRatio, setAspectRatio] = useState<"9:16" | "16:9">("9:16");
  const [enableLipSync, setEnableLipSync] = useState(true);
  const [enableUpscale, setEnableUpscale] = useState(false);
  const [autoProduceMp4, setAutoProduceMp4] = useState(true);
  const [producingNovel, setProducingNovel] = useState(false);
  const [previewingPlan, setPreviewingPlan] = useState(false);
  const [previewPlan, setPreviewPlan] = useState<DramaSeasonPlan | null>(null);
  const [stageLog, setStageLog] = useState<string[]>([]);

  const handlePreviewSeasonPlan = async (
    overrideText?: string,
    overrideDur?: number,
    overrideFile?: File | null
  ) => {
    const activeFile = overrideFile !== undefined ? overrideFile : uploadedNovelFile;
    const text = (overrideText ?? novelText).trim();
    if (!activeFile && text.length < 10) {
      showToast("error", "请先输入或导入至少 10 字的小说正文再预演分季编排");
      return;
    }
    setPreviewingPlan(true);
    try {
      let res: Response;
      if (activeFile) {
        const form = new FormData();
        form.append("file", activeFile);
        form.append("genre", novelGenre);
        form.append(
          "targetEpisodeDurationSec",
          String(overrideDur ?? targetEpisodeDurationSec)
        );
        form.append("previewOnly", "true");
        res = await fetch("/api/agent/import-book", {
          method: "POST",
          body: form,
        });
      } else {
        res = await fetch("/api/agent/adapt-novel", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            novelText: text,
            genre: novelGenre,
            targetEpisodeDurationSec: overrideDur ?? targetEpisodeDurationSec,
            previewOnly: true,
          }),
        });
      }
      const data = (await res.json()) as {
        seasonPlan?: DramaSeasonPlan;
        error?: string;
      };
      if (!res.ok || !data.seasonPlan) {
        throw new Error(data.error ?? "预演编排失败");
      }
      setPreviewPlan(data.seasonPlan);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "预演编排失败");
    } finally {
      setPreviewingPlan(false);
    }
  };

  const isProducing = producingNovel || isProducingGlobal;

  const handleCloseModal = () => {
    setOpen(false);
    if (isProducing) {
      showToast(
        "info",
        "已收起弹窗，一键成片正在后台继续（可在左侧导演栏或顶部工具栏查看进度或手动中断）"
      );
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, setOpen]);

  useEffect(() => {
    if (open) {
      setTab(galleryInitialTab);
      void fetchProjectsAndTemplates();
      void fetch("/api/agent/one-click", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { productions?: OneClickProductionRecord[] } | null) => {
          if (d?.productions) setRecentProductions(d.productions);
        })
        .catch(() => {});
    }
  }, [open, galleryInitialTab, fetchProjectsAndTemplates]);

  if (!open) return null;

  const handleNovelFileUpload = async (file: File) => {
    setNovelFileName(file.name);
    if (!novelTitle.trim()) {
      setNovelTitle(file.name.replace(/\.(txt|md|markdown)$/i, ""));
    }

    // Large full-length novel (> 150 KB): stream directly via FormData /api/agent/import-book
    if (file.size > 150_000) {
      setUploadedNovelFile(file);
      const headBuf = await file.slice(0, 16384).arrayBuffer();
      const utf8Head = new TextDecoder("utf-8", { fatal: false }).decode(headBuf);
      const hasReplacement = (utf8Head.match(/\uFFFD/g)?.length ?? 0) > 5;
      const previewSample = hasReplacement
        ? new TextDecoder("gb18030").decode(headBuf)
        : utf8Head;
      setNovelText(
        `[完整长篇原著文件：${file.name} · ${(file.size / 1024 / 1024).toFixed(2)} MB · ${hasReplacement ? "GB18030" : "UTF-8"} 自动解码，将走全书分章索引流]\n\n${previewSample.slice(0, 1200)}…`
      );
      showToast(
        "success",
        `已挂载长篇原著「${file.name}」（${(file.size / 1024 / 1024).toFixed(2)} MB），正在自动测算全剧分季…`
      );
      void handlePreviewSeasonPlan(undefined, undefined, file);
      return;
    }

    setUploadedNovelFile(null);
    const buf = await file.arrayBuffer();
    const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(buf);
    const decoded =
      (utf8.match(/\uFFFD/g)?.length ?? 0) > 5
        ? new TextDecoder("gb18030").decode(buf)
        : utf8;
    setNovelText(decoded);
    showToast(
      "success",
      `已导入小说文件「${file.name}」（${decoded.length} 字）`
    );
    void handlePreviewSeasonPlan(decoded, undefined, null);
  };

  const handleCreateBlank = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingBlank(true);
    try {
      await createBlankProject({
        name: blankName.trim() || "未命名短剧项目",
        genre: blankGenre,
        directorStyleId: blankDirectorId ?? undefined,
        aspectRatio: blankAspect,
        globalCharacterIds:
          selectedGlobalCharIds.length > 0 ? selectedGlobalCharIds : undefined,
      });
      setBlankName("");
    } finally {
      setCreatingBlank(false);
    }
  };

  const handleProduceFromNovel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadedNovelFile && novelText.trim().length < 10) {
      showToast("error", "请先上传小说 .txt/.md 文件或粘贴至少 10 字的剧情正文");
      return;
    }
    setProducingNovel(true);
    setStageLog([]);
    try {
      await produceProjectFromNovel({
        title: novelTitle.trim() || undefined,
        novelText,
        novelFile: uploadedNovelFile ?? undefined,
        genre: novelGenre,
        directorStyleId: novelDirectorId ?? undefined,
        targetEpisodeDurationSec,
        aspectRatio,
        enableLipSync,
        enableUpscale,
        autoProduceMp4,
        pipelineConfig,
        globalCharacterIds:
          selectedGlobalCharIds.length > 0 ? selectedGlobalCharIds : undefined,
        onStage: (msg) => setStageLog((prev) => [...prev, msg]),
      });
    } catch (err) {
      if (err instanceof ProductionCancelledError) {
        setStageLog((prev) => [...prev, "⏹ 已手动中断一键成片任务"]);
      } else {
        showToast(
          "error",
          err instanceof Error ? err.message : "小说改编成片失败"
        );
      }
    } finally {
      setProducingNovel(false);
    }
  };

  return (
    <div
      onClick={handleCloseModal}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#11131a] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500/30 to-fuchsia-500/30 text-fuchsia-300">
              <FolderKanban className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                项目管理中心 · 新建项目 / 小说一键 Agent 成片 / 模板广场
              </h2>
              <p className="text-[11px] text-slate-400">
                支持空白建项、导入小说/剧本全自动提炼角色/场景/环境语境并一键渲染成片，或克隆模板与切换项目
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {isProducing && (
              <button
                type="button"
                onClick={handleCloseModal}
                className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/12"
              >
                后台运行并关闭
              </button>
            )}
            <button
              type="button"
              onClick={handleCloseModal}
              title={
                isProducing
                  ? "收起弹窗（一键成片将在后台继续运行）"
                  : "关闭弹窗 (ESC)"
              }
              aria-label="关闭弹窗"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-white/[0.02] px-5 py-2.5">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setTab("create")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === "create"
                  ? "bg-gradient-to-r from-fuchsia-600 to-violet-600 text-white"
                  : "text-slate-400 hover:bg-white/8 hover:text-white"
              }`}
            >
              <Plus className="h-3.5 w-3.5" /> 新建项目（小说 / 空白）
            </button>
            <button
              type="button"
              onClick={() => setTab("templates")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === "templates"
                  ? "bg-violet-600 text-white"
                  : "text-slate-400 hover:bg-white/8 hover:text-white"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" /> 模板广场 ({templates.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("projects")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === "projects"
                  ? "bg-violet-600 text-white"
                  : "text-slate-400 hover:bg-white/8 hover:text-white"
              }`}
            >
              <Layers className="h-3.5 w-3.5" /> 我的本地项目 ({projects.length})
            </button>
          </div>
          <button
            type="button"
            onClick={() => void cloneCurrentProject()}
            className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-white/10"
          >
            <Copy className="h-3.5 w-3.5 text-cyan-400" /> 克隆当前项目副本
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === "create" ? (
            <div className="space-y-4">
              {/* Sub-mode Toggle */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setCreateMode("novel")}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                    createMode === "novel"
                      ? "border-fuchsia-500/60 bg-fuchsia-500/10"
                      : "border-white/10 bg-white/[0.02] hover:border-white/25"
                  }`}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-fuchsia-500/20 text-fuchsia-300">
                    <BookOpen className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                      导入小说 / 剧本一键 Agent 成片
                      <span className="rounded bg-fuchsia-500/25 px-1.5 py-0.5 text-[9px] text-fuchsia-200">
                        推荐
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                      上传 .txt/.md 或粘贴小说，Agent 自动改编多集剧本、抽取
                      @角色 / #场景 / 全局语境圣经，并一键跑通视频与 FFmpeg 成片。
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setCreateMode("blank")}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                    createMode === "blank"
                      ? "border-cyan-500/60 bg-cyan-500/10"
                      : "border-white/10 bg-white/[0.02] hover:border-white/25"
                  }`}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-300">
                    <FilePlus2 className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">
                      新建空白项目画布
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                      从零开始自定义短剧项目名称、题材与画幅比例，自动预置初始剧本与时间线节点。
                    </p>
                  </div>
                </button>
              </div>

              {createMode === "novel" ? (
                <form
                  onSubmit={handleProduceFromNovel}
                  className="space-y-4 rounded-xl border border-white/10 bg-white/[0.02] p-4"
                >
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-300">
                        短剧项目名称（留空则由 Agent 自动命名）
                      </label>
                      <input
                        value={novelTitle}
                        onChange={(e) => setNovelTitle(e.target.value)}
                        placeholder="如：《雨夜回响》短剧"
                        className="w-full rounded-lg border border-white/12 bg-black/50 px-3 py-2 text-xs text-white outline-none focus:border-fuchsia-400"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-300">
                        短剧题材 / 视听语境风格
                      </label>
                      <select
                        value={novelGenre}
                        onChange={(e) => setNovelGenre(e.target.value)}
                        className="w-full rounded-lg border border-white/12 bg-black/70 px-3 py-2 text-xs text-white outline-none focus:border-fuchsia-400"
                      >
                        {GENRE_PRESETS.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Master Director Style Direction */}
                  <DirectorStyleSelector
                    value={novelDirectorId}
                    onChange={setNovelDirectorId}
                  />

                  {/* Novel Input + File Upload */}
                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label className="text-[11px] font-medium text-slate-300">
                        小说原文 / 章节内容 / 剧本大纲
                        {novelFileName && (
                          <span className="ml-2 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                            <FileText className="mr-1 inline h-3 w-3" />
                            {novelFileName}
                          </span>
                        )}
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setUploadedNovelFile(null);
                            setNovelFileName(null);
                            setNovelText(SAMPLE_NOVEL_TEXT);
                            setNovelTitle("雨夜回响");
                            void handlePreviewSeasonPlan(SAMPLE_NOVEL_TEXT, undefined, null);
                          }}
                          className="rounded-md border border-violet-500/30 bg-violet-500/15 px-2 py-1 text-[10px] font-semibold text-violet-200 hover:bg-violet-500/25"
                        >
                          填入单章示范
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setUploadedNovelFile(null);
                            setNovelFileName(null);
                            setNovelText(SAMPLE_MULTI_SEASON_NOVEL);
                            setNovelTitle("霓虹暗影·双卷全季");
                            void handlePreviewSeasonPlan(SAMPLE_MULTI_SEASON_NOVEL, undefined, null);
                          }}
                          className="rounded-md border border-fuchsia-500/35 bg-fuchsia-500/15 px-2 py-1 text-[10px] font-semibold text-fuchsia-200 hover:bg-fuchsia-500/25"
                        >
                          填入多卷长篇（自动分季）
                        </button>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".txt,.md,.markdown"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleNovelFileUpload(f);
                            e.target.value = "";
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1 rounded-md border border-cyan-500/35 bg-cyan-500/15 px-2 py-1 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/25"
                        >
                          <Upload className="h-3 w-3" /> 导入 .txt/.md
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={6}
                      value={novelText}
                      onChange={(e) => setNovelText(e.target.value)}
                      placeholder="直接粘贴小说章节文本、人物对话与场景描写，或点击右上角上传本地 .txt / .md 文件…"
                      className="w-full rounded-xl border border-white/12 bg-black/50 p-3 text-xs leading-relaxed text-white placeholder-slate-500 outline-none focus:border-fuchsia-400"
                    />
                    <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                      <span>
                        Agent 将自动抽取角色实体（@角色）、场景光影（#场景）、全局语境（时代/氛围/色板/声景）及台词
                      </span>
                      <span>当前 {novelText.trim().length} 字</span>
                    </div>
                  </div>

                  {/* Dynamic Duration-Driven Season/Episode Controls (NO fixed episode count!) */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[10px] font-semibold text-fuchsia-200">
                        每集目标时长（不固定集数：Harness Agent 根据小说体量/章回与本时长自主决定总季数与集数）
                      </label>
                      <div className="flex gap-2">
                        <select
                          value={
                            DURATION_PRESETS.some(
                              (d) => d.sec === targetEpisodeDurationSec
                            )
                              ? targetEpisodeDurationSec
                              : "custom"
                          }
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (val > 0) {
                              setTargetEpisodeDurationSec(val);
                              if (novelText.trim().length >= 10) {
                                void handlePreviewSeasonPlan(novelText, val);
                              }
                            }
                          }}
                          className="flex-1 rounded-lg border border-white/12 bg-black/70 px-2.5 py-1.5 text-xs text-white"
                        >
                          {DURATION_PRESETS.map((d) => (
                            <option key={d.sec} value={d.sec}>
                              {d.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={15}
                          max={600}
                          step={15}
                          value={targetEpisodeDurationSec}
                          onChange={(e) => {
                            const v = Math.max(
                              15,
                              Math.min(600, Number(e.target.value) || 60)
                            );
                            setTargetEpisodeDurationSec(v);
                          }}
                          title="自定义每集秒数 (15~600s)"
                          className="w-20 rounded-lg border border-white/12 bg-black/50 px-2 py-1.5 font-mono text-xs text-fuchsia-200"
                        />
                        <button
                          type="button"
                          disabled={
                            previewingPlan ||
                            (!uploadedNovelFile && novelText.trim().length < 10)
                          }
                          onClick={() => void handlePreviewSeasonPlan()}
                          className="shrink-0 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                        >
                          {previewingPlan ? "测算中…" : "⚡ 预演季/集"}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] text-slate-400">
                        画幅比例
                      </label>
                      <select
                        value={aspectRatio}
                        onChange={(e) =>
                          setAspectRatio(e.target.value as "9:16" | "16:9")
                        }
                        className="w-full rounded-lg border border-white/12 bg-black/70 px-2.5 py-1.5 text-xs text-white"
                      >
                        <option value="9:16">9:16 竖屏短剧</option>
                        <option value="16:9">16:9 横屏电影</option>
                      </select>
                    </div>
                  </div>

                  {/* Live Agent Season & Episode Pacing Preview */}
                  {previewPlan && (
                    <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-emerald-200">
                          🤖 Agent 自主编排结论：{previewPlan.totalSeasons} 季 × 共{" "}
                          {previewPlan.totalEpisodes} 集（每集{" "}
                          {previewPlan.targetEpisodeDurationSec}s · 总计约{" "}
                          {(previewPlan.estimatedTotalDurationSec / 60).toFixed(1)}{" "}
                          分钟）
                        </span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-slate-300">
                        {previewPlan.rationale}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {previewPlan.seasons.map((se) => (
                          <span
                            key={se.id}
                            className="rounded-lg border border-fuchsia-500/30 bg-fuchsia-500/10 px-2 py-1 font-mono text-[10px] text-fuchsia-200"
                          >
                            {se.code} · {se.title}（{se.episodeIds.length} 集）
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Optional Global Character Cast Reuse */}
                  {globalLibrary && globalLibrary.characters.length > 0 && (
                    <div className="space-y-1.5 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
                      <div className="text-[11px] font-semibold text-amber-200">
                        可选：复用跨项目全局角色卡（固定 AI 演员班底，保留专属 LoRA 与参考图）
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {globalLibrary.characters.map((gc) => {
                          const active = selectedGlobalCharIds.includes(gc.id);
                          return (
                            <button
                              key={gc.id}
                              type="button"
                              onClick={() => toggleGlobalChar(gc.id)}
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                                active
                                  ? "border-amber-400 bg-amber-500/25 text-amber-100"
                                  : "border-white/10 bg-black/40 text-slate-300 hover:border-amber-400/40"
                              }`}
                            >
                              {active && <Check className="h-3 w-3" />}@{gc.alias} ·{" "}
                              <span className="text-[10px] opacity-75">{gc.role}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Composable Multi-Agent Polishing Pipeline Selector & Live Trace */}
                  <MultiAgentPipelinePanel
                    config={pipelineConfig}
                    onChange={setPipelineConfig}
                    traces={
                      isProducing && activeProduction?.agentTraces
                        ? activeProduction.agentTraces
                        : undefined
                    }
                    auditReport={
                      isProducing ? activeProduction?.auditReport : undefined
                    }
                    readOnly={isProducing}
                  />

                  <div className="flex flex-wrap gap-3">
                    <label className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-slate-200">
                      <input
                        type="checkbox"
                        checked={enableLipSync}
                        onChange={(e) => setEnableLipSync(e.target.checked)}
                      />
                      挂载 LipSync 对口型节点
                    </label>
                    <label className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-slate-200">
                      <input
                        type="checkbox"
                        checked={enableUpscale}
                        onChange={(e) => setEnableUpscale(e.target.checked)}
                      />
                      挂载 RIFE 60fps 超分补帧
                    </label>
                    <label className="flex items-center gap-1.5 rounded-lg border border-fuchsia-500/35 bg-fuchsia-500/10 px-3 py-2 text-[11px] font-semibold text-fuchsia-200">
                      <input
                        type="checkbox"
                        checked={autoProduceMp4}
                        onChange={(e) => setAutoProduceMp4(e.target.checked)}
                      />
                      <Film className="h-3.5 w-3.5 text-fuchsia-300" />
                      Agent 自动执行全流程并合成成片 MP4
                    </label>
                  </div>

                  {(stageLog.length > 0 || (isProducing && novelProductionStageGlobal)) && (
                    <div className="space-y-1 rounded-xl border border-violet-500/30 bg-violet-950/30 p-3 text-[11px] text-violet-100">
                      {stageLog.length > 0 ? (
                        stageLog.map((line, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <span className="h-1.5 w-1.5 rounded-full bg-fuchsia-400" />
                            <span>{line}</span>
                          </div>
                        ))
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="h-1.5 w-1.5 rounded-full bg-fuchsia-400" />
                          <span>{novelProductionStageGlobal}</span>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={
                        isProducing ||
                        (!uploadedNovelFile && novelText.trim().length < 10)
                      }
                      className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-fuchsia-600 via-violet-600 to-indigo-600 py-2.5 text-xs font-bold text-white shadow-lg shadow-fuchsia-600/25 transition hover:brightness-110 disabled:opacity-45"
                    >
                      {isProducing ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Agent 正在全自动改编并生产成片，请稍候…
                        </>
                      ) : (
                        <>
                          <Wand2 className="h-4 w-4" />
                          {autoProduceMp4
                            ? "一键 Agent 小说改编 → 建图 → 渲染并合成成片 MP4"
                            : "一键 Agent 小说改编并生成多集工作流项目"}
                        </>
                      )}
                    </button>
                    {isProducing && (
                      <>
                        <button
                          type="button"
                          onClick={handleCloseModal}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-white/12"
                        >
                          后台收起
                        </button>
                        <button
                          type="button"
                          onClick={() => void cancelActiveProduction()}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-rose-400/50 bg-rose-600 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-rose-600/25 transition hover:bg-rose-500"
                        >
                          <Square className="h-3.5 w-3.5 fill-current" />
                          手动中断
                        </button>
                      </>
                    )}
                  </div>
                </form>
              ) : (
                <form
                  onSubmit={handleCreateBlank}
                  className="space-y-4 rounded-xl border border-white/10 bg-white/[0.02] p-5"
                >
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      新项目名称
                    </label>
                    <input
                      value={blankName}
                      onChange={(e) => setBlankName(e.target.value)}
                      placeholder="例如：霓虹暗影 S2 · 概念短片"
                      required
                      className="w-full rounded-lg border border-white/12 bg-black/50 px-3 py-2 text-xs text-white outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        短剧题材
                      </label>
                      <select
                        value={blankGenre}
                        onChange={(e) => setBlankGenre(e.target.value)}
                        className="w-full rounded-lg border border-white/12 bg-black/70 px-3 py-2 text-xs text-white outline-none"
                      >
                        {GENRE_PRESETS.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        默认画幅比例
                      </label>
                      <select
                        value={blankAspect}
                        onChange={(e) =>
                          setBlankAspect(e.target.value as "9:16" | "16:9")
                        }
                        className="w-full rounded-lg border border-white/12 bg-black/70 px-3 py-2 text-xs text-white outline-none"
                      >
                        <option value="9:16">9:16 竖屏短剧 (1080×1920)</option>
                        <option value="16:9">16:9 横屏电影 (1920×1080)</option>
                      </select>
                    </div>
                  </div>

                  <DirectorStyleSelector
                    value={blankDirectorId}
                    onChange={setBlankDirectorId}
                  />

                  <button
                    type="submit"
                    disabled={creatingBlank || !blankName.trim()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 py-2.5 text-xs font-bold text-white hover:brightness-110 disabled:opacity-50"
                  >
                    {creatingBlank ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <FilePlus2 className="h-4 w-4" />
                    )}
                    创建空白项目并进入画布
                  </button>
                </form>
              )}
            </div>
          ) : tab === "templates" ? (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {templates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex flex-col justify-between rounded-xl border border-white/10 bg-white/[0.03] p-4 transition hover:border-violet-400/50"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: `${tpl.accentColor}22`,
                          color: tpl.accentColor,
                        }}
                      >
                        {tpl.genre}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {tpl.nodeCount} 节点
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-white">{tpl.name}</h3>
                    <p className="text-[11px] leading-relaxed text-slate-400">
                      {tpl.description}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {tpl.highlights.map((h) => (
                        <span
                          key={h}
                          className="rounded bg-black/40 px-2 py-0.5 text-[10px] text-slate-300"
                        >
                          {h}
                        </span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === tpl.id}
                    onClick={async () => {
                      setBusyId(tpl.id);
                      await createProjectFromTemplate(tpl.id);
                      setBusyId(null);
                    }}
                    className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 py-2 text-xs font-semibold text-white hover:from-violet-500 hover:to-fuchsia-500 disabled:opacity-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {busyId === tpl.id ? "正在克隆…" : "一键克隆为新项目"}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2.5">
              {projects.map((p) => {
                const isCurrent = p.id === projectId;
                const runningProd = recentProductions.find(
                  (pr) => pr.projectId === p.id && pr.status === "running"
                );
                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between rounded-xl border p-3.5 transition ${
                      isCurrent
                        ? "border-violet-500/60 bg-violet-500/10"
                        : "border-white/10 bg-white/[0.03] hover:border-white/25"
                    }`}
                  >
                    <div className="min-w-0 flex-1 pr-3">
                      <div className="flex items-center gap-2">
                        {isCurrent && renamingName !== null ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              renameCurrentProject(renamingName);
                              setRenamingName(null);
                            }}
                            className="flex items-center gap-1.5"
                          >
                            <input
                              autoFocus
                              value={renamingName}
                              onChange={(e) => setRenamingName(e.target.value)}
                              className="rounded border border-violet-400 bg-black/60 px-2 py-0.5 text-xs text-white outline-none"
                            />
                            <button
                              type="submit"
                              className="rounded bg-violet-600 px-2 py-0.5 text-[10px] font-semibold text-white"
                            >
                              保存
                            </button>
                          </form>
                        ) : (
                          <>
                            <span className="truncate text-xs font-bold text-white">
                              {p.name}
                            </span>
                            {runningProd && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-fuchsia-500/40 bg-fuchsia-500/20 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-200">
                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                一键成片中 {runningProd.progress}%
                              </span>
                            )}
                            {isCurrent && (
                              <>
                                <span className="inline-flex items-center gap-0.5 rounded bg-violet-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-violet-200">
                                  <Check className="h-2.5 w-2.5" /> 当前打开
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setRenamingName(p.name)}
                                  className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-white/15"
                                >
                                  重命名
                                </button>
                              </>
                            )}
                          </>
                        )}
                      </div>
                      <div className="mt-1 flex items-center gap-3 text-[10px] text-slate-400">
                        <span>{p.nodeCount} 节点</span>
                        <span>{p.assetCount} 角色资产</span>
                        <span>
                          更新于 {new Date(p.updatedAt).toLocaleString("zh-CN")}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {!isCurrent && (
                        <button
                          type="button"
                          onClick={async () => {
                            await loadInitialProject(false, p.id);
                            setOpen(false);
                          }}
                          className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-600"
                        >
                          打开
                        </button>
                      )}
                      {projects.length > 1 && (
                        <button
                          type="button"
                          onClick={() => void deleteProjectById(p.id)}
                          title="删除项目"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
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
