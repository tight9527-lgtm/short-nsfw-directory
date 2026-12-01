"use client";

import React, { useRef, useState } from "react";
import {
  BookOpen,
  Bot,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  Send,
  Sparkles,
  Square,
  Upload,
  Wand2,
  Workflow,
} from "lucide-react";
import {
  ProductionCancelledError,
  useStudioStore,
} from "@/store/useStudioStore";
import type { AgentAction } from "@/types/workflow";
import { MultiAgentPipelinePanel } from "@/components/shared/MultiAgentPipelinePanel";
import { PIPELINE_AGENT_REGISTRY } from "@/lib/agent/pipeline/types";

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  content: string;
  actionCount?: number;
  mp4Url?: string;
}

const QUICK_PROMPTS = [
  "帮我新建一部古风修仙短剧，3个分镜，自动建好角色圣经和完整视频流水线",
  "给当前选中的分镜节点创建一个暗黑电影感分支对比",
  "新增一个反派女角色叫夜岚，绑定专属 LoRA 并加入画布",
];

function shouldRouteToNovelProduction(text: string): boolean {
  const t = text.trim();
  if (t.length >= 80) return true;
  return /(一键成片|小说改编|导入小说|改编成片|全自动成片)/.test(t);
}

export function AgentSidebar() {
  const fileRef = useRef<HTMLInputElement>(null);
  const chatAbortRef = useRef<AbortController | null>(null);

  const projectName = useStudioStore((s) => s.projectName);
  const nodes = useStudioStore((s) => s.nodes);
  const assets = useStudioStore((s) => s.assets);
  const scenes = useStudioStore((s) => s.scenes);
  const props = useStudioStore((s) => s.props);
  const worldStateLedger = useStudioStore((s) => s.worldStateLedger);
  const sceneBlocks = useStudioStore((s) => s.sceneBlocks);
  const appendSceneBlock = useStudioStore((s) => s.appendSceneBlock);
  const worldContext = useStudioStore((s) => s.worldContext);
  const selectedNodeId = useStudioStore((s) => s.selectedNodeId);
  const runtimeSettings = useStudioStore((s) => s.runtimeSettings);
  const isProducingNovel = useStudioStore((s) => s.isProducingNovel);
  const novelProductionStage = useStudioStore((s) => s.novelProductionStage);
  const activeProduction = useStudioStore((s) => s.activeProduction);
  const pipelineConfig = useStudioStore((s) => s.pipelineConfig);
  const setPipelineConfig = useStudioStore((s) => s.setPipelineConfig);
  const applyAgentActions = useStudioStore((s) => s.applyAgentActions);
  const produceProjectFromNovel = useStudioStore(
    (s) => s.produceProjectFromNovel
  );
  const cancelActiveProduction = useStudioStore(
    (s) => s.cancelActiveProduction
  );
  const openGallery = useStudioStore((s) => s.openGallery);
  const showToast = useStudioStore((s) => s.showToast);

  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [pipelineDrawerOpen, setPipelineDrawerOpen] = useState(false);
  const [continueOpen, setContinueOpen] = useState(false);
  const [continueText, setContinueText] = useState("");
  const [continuingStory, setContinuingStory] = useState(false);

  const handleContinueStoryBlock = async () => {
    const trimmed = continueText.trim();
    if (trimmed.length < 4 || continuingStory) return;
    setContinuingStory(true);
    try {
      const existingShotCount = nodes.filter((n) => n.type === "i2v").length;
      const res = await fetch("/api/agent/continue-story", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storyText: trimmed,
          worldStateLedger,
          characters: assets,
          scenes,
          props,
          worldContext,
          existingNodes: nodes,
          existingShotCount,
          sceneBlockIndex: sceneBlocks.length + 1,
          settings: runtimeSettings,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.sceneBlock) {
        throw new Error(data.error ?? "无限剧情续演失败");
      }
      appendSceneBlock(data);
      setContinueText("");
      setMessages((m) => [
        ...m,
        {
          id: `cont_${Date.now()}`,
          role: "assistant",
          content: `✅ 已追加第 ${data.sceneBlock.blockIndex} 场「${data.sceneBlock.title}」（+${data.newShots.length} 镜 · +${data.sceneBlock.estimatedDurationSec}s · 累计总时长 ${data.updatedLedger.totalAccumulatedSec}s）`,
        },
      ]);
      showToast(
        "success",
        `已续演追加 ${data.newShots.length} 镜（累计 ${data.updatedLedger.totalAccumulatedSec}s）`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "续演失败");
    } finally {
      setContinuingStory(false);
    }
  };
  const [stageHint, setStageHint] = useState<string>(
    "正在规划分镜拓扑并生成画布指令…"
  );

  const handleManualInterrupt = async () => {
    setStopping(true);
    try {
      if (chatAbortRef.current) {
        try {
          chatAbortRef.current.abort("manual_cancel");
        } catch {
          // ignore
        }
        chatAbortRef.current = null;
      }
      await cancelActiveProduction();
    } finally {
      setStopping(false);
      setBusy(false);
    }
  };
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "我是你的 AI 导演副驾驶。直接点击上方「导入小说一键成片」上传 .txt/.md 或粘贴小说正文，我就能自动完成剧本改编 → @角色/#场景/全局语境圣经 → 多集建图 → 渲染并合成成片 MP4！",
    },
  ]);

  const runNovelOneClick = async (
    novelText: string,
    title?: string,
    novelFile?: File
  ) => {
    setBusy(true);
    setStageHint("① Agent 正在解析小说体量并自主规划季数、集数与三合一圣经…");
    try {
      const res = await produceProjectFromNovel({
        title,
        novelText,
        novelFile,
        genre: "都市动作悬疑微短剧",
        directorStyleId: worldContext?.directorStyleId,
        targetEpisodeDurationSec: 60,
        aspectRatio: "9:16",
        enableLipSync: true,
        enableUpscale: false,
        autoProduceMp4: true,
        pipelineConfig,
        onStage: (stage) => setStageHint(stage),
      });

      setMessages((m) => [
        ...m,
        {
          id: `novel_${Date.now()}`,
          role: "assistant",
          content: `✅ 小说一键成片已完成！Agent 自主规划「${res.project.name}」为【${res.summary.seasonCount} 季 × 共 ${res.summary.episodeCount} 集（每集 ${res.summary.targetEpisodeDurationSec}s）】· ${res.summary.characterCount} 角色 · ${res.summary.sceneCount} 场景。${res.summary.rationale}`,
          mp4Url: res.exportedMp4Url,
        },
      ]);
    } catch (err) {
      if (err instanceof ProductionCancelledError) {
        setMessages((m) => [
          ...m,
          {
            id: `cancel_${Date.now()}`,
            role: "assistant",
            content:
              "⏹ 已手动中断一键成片任务。已完成的项目结构与渲染节点均已自动保留，你可以随时继续运行或重新调整参数。",
          },
        ]);
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("后台持续运行")) {
          showToast("info", msg);
        } else {
          showToast("error", msg);
          setMessages((m) => [
            ...m,
            { id: `e_${Date.now()}`, role: "assistant", content: `⚠️ ${msg}` },
          ]);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleNovelFile = async (file: File) => {
    const title = file.name.replace(/\.(txt|md|markdown)$/i, "");
    if (file.size > 150_000) {
      setMessages((m) => [
        ...m,
        {
          id: `u_${Date.now()}`,
          role: "user",
          content: `📖 已导入完整长篇小说《${title}》（${(file.size / 1024 / 1024).toFixed(2)} MB，自动识别 UTF-8 / GB18030），请 Agent 分章索引、自主规划季数与集数并一键合成首集成片 MP4。`,
        },
      ]);
      void runNovelOneClick("", title, file);
      return;
    }

    const buf = await file.arrayBuffer();
    const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(buf);
    const text = (
      (utf8.match(/\uFFFD/g)?.length ?? 0) > 5
        ? new TextDecoder("gb18030").decode(buf)
        : utf8
    ).trim();
    if (text.length < 10) {
      showToast("error", "文件内容过短，请导入包含剧情正文的小说文件");
      return;
    }
    setMessages((m) => [
      ...m,
      {
        id: `u_${Date.now()}`,
        role: "user",
        content: `📖 已导入小说《${title}》（${text.length} 字），请 Agent 一键完成剧本改编、角色/场景/语境建库并合成成片 MP4。`,
      },
    ]);
    void runNovelOneClick(text, title);
  };

  const sendInstruction = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setInput("");
    setMessages((m) => [
      ...m,
      { id: `u_${Date.now()}`, role: "user", content: trimmed },
    ]);

    if (shouldRouteToNovelProduction(trimmed)) {
      await runNovelOneClick(trimmed);
      return;
    }

    setBusy(true);
    setStageHint("正在规划分镜拓扑并生成画布指令…");
    const ctrl = new AbortController();
    chatAbortRef.current = ctrl;

    try {
      const summary = {
        projectName,
        selectedNodeId,
        characters: assets.map((a) => ({ alias: a.alias, role: a.role })),
        nodes: nodes.map((n) => ({
          id: n.id,
          type: n.type,
          label: n.data.label,
          status: n.data.status,
        })),
      };

      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          instruction: trimmed,
          summary,
          settings: runtimeSettings,
        }),
      });
      const data = (await res.json()) as {
        reply?: string;
        actions?: AgentAction[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error ?? "Agent 调用失败");
      }

      const actions = data.actions ?? [];
      if (actions.length > 0) {
        applyAgentActions(actions);
      }

      setMessages((m) => [
        ...m,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: data.reply ?? "已完成画布编排。",
          actionCount: actions.length,
        },
      ]);
    } catch (err) {
      if (ctrl.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
        setMessages((m) => [
          ...m,
          { id: `c_${Date.now()}`, role: "assistant", content: "⏹ 已手动中断当前导演指令。" },
        ]);
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        showToast("error", msg);
        setMessages((m) => [
          ...m,
          { id: `e_${Date.now()}`, role: "assistant", content: `⚠️ ${msg}` },
        ]);
      }
    } finally {
      if (chatAbortRef.current === ctrl) chatAbortRef.current = null;
      setBusy(false);
    }
  };

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-r border-white/10 bg-[#0d0f16]">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-violet-400" />
          <span className="text-xs font-bold text-white">AI 导演 Agent</span>
        </div>
        <span className="rounded bg-fuchsia-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-fuchsia-200">
          一键成片引擎
        </span>
      </div>

      {/* Novel One-Click Production Bar */}
      <div className="border-b border-white/10 bg-gradient-to-r from-fuchsia-500/10 via-violet-500/10 to-cyan-500/10 p-2.5">
        <input
          ref={fileRef}
          type="file"
          accept=".txt,.md,.markdown"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleNovelFile(f);
            e.target.value = "";
          }}
        />
        <div className="flex gap-1.5">
          {busy || isProducingNovel ? (
            <button
              type="button"
              disabled={stopping}
              onClick={() => void handleManualInterrupt()}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-rose-400/50 bg-rose-600/90 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-sm shadow-rose-600/30 transition hover:bg-rose-500 disabled:opacity-50"
            >
              <Square className="h-3 w-3 fill-current" />
              {stopping ? "正在中断…" : "手动中断一键成片"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-fuchsia-600 to-violet-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:brightness-110"
            >
              <Upload className="h-3.5 w-3.5" /> 导入小说一键成片
            </button>
          )}
          <button
            type="button"
            disabled={busy || isProducingNovel}
            onClick={() => openGallery("create")}
            title="打开小说改编与新建项目向导（可精细配置集数、分镜、LipSync）"
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-white/12 disabled:opacity-45"
          >
            <BookOpen className="h-3.5 w-3.5 text-fuchsia-300" /> 向导
          </button>
        </div>

        {/* Composable Multi-Agent Pipeline Quick Drawer */}
        <button
          type="button"
          onClick={() => setPipelineDrawerOpen((v) => !v)}
          className="mt-2 flex w-full items-center justify-between rounded-lg border border-violet-500/30 bg-black/35 px-2.5 py-1.5 text-[10px] font-semibold text-violet-200 hover:bg-violet-500/15"
        >
          <span className="flex items-center gap-1.5">
            <Workflow className="h-3 w-3 text-fuchsia-300" />
            多 Agent 精修流水线
          </span>
          <span className="flex items-center gap-1 font-mono text-[9px] text-fuchsia-200">
            {pipelineConfig.enabledAgents.length}/{PIPELINE_AGENT_REGISTRY.length} 工种
            {pipelineDrawerOpen ? (
              <ChevronUp className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
          </span>
        </button>

        {pipelineDrawerOpen && (
          <div className="mt-2">
            <MultiAgentPipelinePanel
              config={pipelineConfig}
              onChange={setPipelineConfig}
              compact
              title="勾选参与成片的 Agent"
            />
          </div>
        )}

        {/* Unbounded Plot-Driven Story Continuation Drawer */}
        <button
          type="button"
          onClick={() => setContinueOpen((v) => !v)}
          className="mt-2 flex w-full items-center justify-between rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/20"
        >
          <span>➕ 续演下一场（按剧情无限延展）</span>
          <span className="font-mono text-[9px] text-emerald-300">
            {sceneBlocks.length || 1} 场 · {worldStateLedger?.totalAccumulatedSec ?? 0}s
          </span>
        </button>

        {continueOpen && (
          <div className="mt-2 space-y-2 rounded-xl border border-emerald-500/25 bg-black/45 p-2.5 text-[10px]">
            {worldStateLedger && (
              <div className="space-y-1 rounded-lg bg-white/[0.03] p-2 text-[9px] text-slate-300">
                <div className="text-emerald-300 font-semibold">
                  当前状态账本：#{worldStateLedger.currentSceneAlias} ·{" "}
                  {Object.keys(worldStateLedger.propStates).length} 道具锁定
                </div>
                <div className="truncate text-slate-400">
                  上镜定格：{worldStateLedger.lastShotEndPose}
                </div>
              </div>
            )}
            <textarea
              rows={3}
              value={continueText}
              onChange={(e) => setContinueText(e.target.value)}
              placeholder="输入下一场剧情/对白/新道具动作（支持 @角色 #场景 $道具），系统将继承状态账本无上限往下续演…"
              className="w-full rounded-lg border border-white/10 bg-black/50 p-2 text-[11px] text-white outline-none focus:border-emerald-400"
            />
            <button
              type="button"
              disabled={continuingStory || continueText.trim().length < 4}
              onClick={() => void handleContinueStoryBlock()}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-45"
            >
              {continuingStory ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {continuingStory ? "正在基于状态账本续演…" : "追加新场次到画布与时间线"}
            </button>
          </div>
        )}
      </div>

      {/* Chat Messages */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`rounded-xl p-3 text-xs leading-relaxed ${
              msg.role === "user"
                ? "ml-6 border border-violet-500/30 bg-violet-600/25 text-violet-100"
                : "mr-2 border border-white/8 bg-white/[0.04] text-slate-200"
            }`}
          >
            <div>{msg.content}</div>
            {msg.actionCount && msg.actionCount > 0 ? (
              <div className="mt-2 inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                <Wand2 className="h-3 w-3" /> 已执行 {msg.actionCount} 项画布操作
              </div>
            ) : null}
            {msg.mp4Url && (
              <a
                href={msg.mp4Url}
                download
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/35"
              >
                <Download className="h-3 w-3" /> 下载成片 MP4
              </a>
            )}
          </div>
        ))}
        {(busy || isProducingNovel || activeProduction?.status === "running") && (
          <div className="space-y-2 rounded-xl border border-fuchsia-500/35 bg-fuchsia-500/10 p-3 text-xs text-fuchsia-100">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-fuchsia-200">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-fuchsia-300" />
                <span>
                  {activeProduction
                    ? `一键成片 · ${activeProduction.projectName}`
                    : "Agent 执行中"}
                </span>
              </div>
              {activeProduction && (
                <span className="rounded bg-fuchsia-500/25 px-1.5 py-0.5 font-mono text-[10px] font-bold text-fuchsia-100">
                  {activeProduction.progress}%
                </span>
              )}
            </div>

            {activeProduction && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/40">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 via-violet-400 to-cyan-400 transition-all duration-500"
                  style={{ width: `${Math.max(5, activeProduction.progress)}%` }}
                />
              </div>
            )}

            <div className="text-[11px] leading-relaxed text-fuchsia-100/95">
              {activeProduction?.stageMessage || novelProductionStage || stageHint}
            </div>

            {activeProduction?.agentTraces &&
              activeProduction.agentTraces.length > 0 && (
                <MultiAgentPipelinePanel
                  config={activeProduction.pipelineConfig ?? pipelineConfig}
                  traces={activeProduction.agentTraces}
                  auditReport={activeProduction.auditReport}
                  compact
                  readOnly
                  title="多 Agent 精修进度"
                />
              )}

            {activeProduction && activeProduction.stageLogs.length > 1 && (
              <div className="space-y-0.5 rounded-lg bg-black/30 p-2 text-[10px] text-slate-300">
                {activeProduction.stageLogs.slice(-3).map((entry, i) => (
                  <div key={i} className="truncate">
                    • {entry.message}
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 border-t border-fuchsia-500/20 pt-2">
              <span className="text-[10px] text-emerald-300/90">
                刷新 / 切项目后台持续，切回自动恢复
              </span>
              <button
                type="button"
                disabled={stopping}
                onClick={() => void handleManualInterrupt()}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-rose-400/50 bg-rose-600/90 px-2.5 py-1 text-[10px] font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                {stopping ? "中断中…" : "手动中断"}
              </button>
            </div>
          </div>
        )}

        {!isProducingNovel &&
          activeProduction?.status === "completed" &&
          activeProduction.exportedMp4Url && (
            <div className="space-y-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs text-emerald-100">
              <div className="font-semibold text-emerald-200">
                ✅ 一键成片已完成 · {activeProduction.projectName}
              </div>
              <div className="text-[11px] text-emerald-100/85">
                {activeProduction.stageMessage}
              </div>
              <a
                href={activeProduction.exportedMp4Url}
                download
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/25 px-2.5 py-1 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/40"
              >
                <Download className="h-3 w-3" /> 下载成片 MP4
              </a>
            </div>
          )}
      </div>

      {/* Quick Prompts */}
      <div className="space-y-1.5 border-t border-white/8 p-3">
        <div className="flex items-center gap-1 text-[10px] font-semibold text-slate-400">
          <Sparkles className="h-3 w-3 text-violet-400" /> 快捷导演指令
        </div>
        {QUICK_PROMPTS.map((qp) => (
          <button
            key={qp}
            type="button"
            disabled={busy}
            onClick={() => void sendInstruction(qp)}
            className="block w-full truncate rounded-lg border border-white/8 bg-white/[0.03] px-2.5 py-1.5 text-left text-[11px] text-slate-300 hover:border-violet-400/40 hover:bg-violet-500/10"
            title={qp}
          >
            {qp}
          </button>
        ))}
      </div>

      {/* Input Box */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendInstruction(input);
        }}
        className="border-t border-white/10 p-3"
      >
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="粘贴小说正文一键成片，或输入画布修改指令…"
            className="flex-1 rounded-lg border border-white/12 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-violet-500"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-600 text-white hover:bg-violet-500 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </aside>
  );
}
