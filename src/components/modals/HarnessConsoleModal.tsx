"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart2,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  GitBranch,
  History,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wrench,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import {
  COLOR_GRADE_PRESETS,
  type ColorGradePresetId,
} from "@/lib/export/colorGrading";
import type {
  CheckpointDiff,
  EpisodeEvalReport,
  HarnessDryRunReport,
  HarnessGateType,
  HarnessRunComparison,
  HarnessRunRecord,
  HarnessTraceEvent,
  ModelTier,
  ProjectCheckpointSummary,
} from "@/types/harness";

const GATE_LABELS: Array<{
  id: HarnessGateType;
  label: string;
  desc: string;
}> = [
  {
    id: "bible_script",
    label: "① 剧本与圣经确认",
    desc: "渲染耗算力前暂停确认剧本、@角色/#场景/语境",
  },
  {
    id: "keyframe_lock",
    label: "② 首轮渲染锁版",
    desc: "首轮 DAG + Eval 后暂停，支持导演批注打回重修",
  },
  {
    id: "final_master",
    label: "③ 终版母带审批",
    desc: "导出 FFmpeg 成片 MP4 前做最终放行确认",
  },
];

export function HarnessConsoleModal() {
  const open = useStudioStore((s) => s.harnessModalOpen);
  const setOpen = useStudioStore((s) => s.setHarnessModalOpen);
  const projectId = useStudioStore((s) => s.projectId);
  const projectName = useStudioStore((s) => s.projectName);
  const episodes = useStudioStore((s) => s.episodes);
  const activeEpisodeId = useStudioStore((s) => s.activeEpisodeId);
  const seasonPlan = useStudioStore((s) => s.seasonPlan);
  const runtimeSettings = useStudioStore((s) => s.runtimeSettings);
  const saveProjectToServer = useStudioStore((s) => s.saveProjectToServer);
  const syncProjectFromServer = useStudioStore((s) => s.syncProjectFromServer);
  const setLastExportedMp4Url = useStudioStore((s) => s.setLastExportedMp4Url);
  const setTimelineOpen = useStudioStore((s) => s.setTimelineOpen);
  const setActiveHarnessRun = useStudioStore((s) => s.setActiveHarnessRun);
  const showToast = useStudioStore((s) => s.showToast);

  const [tab, setTab] = useState<"run" | "eval" | "checkpoints" | "cli_mcp">(
    "run"
  );

  // Recipe controls
  const [episodeScope, setEpisodeScope] = useState<string>("all");
  const [tier, setTier] = useState<ModelTier>("draft");
  const [colorGrade, setColorGrade] =
    useState<ColorGradePresetId>("director_auto");
  const [passScore, setPassScore] = useState(82);
  const [maxIterations, setMaxIterations] = useState(3);
  const [maxCostCny, setMaxCostCny] = useState(3.0);
  const [gates, setGates] = useState<HarnessGateType[]>([]);
  const [autoExportMp4, setAutoExportMp4] = useState(true);
  const [continueOnEpisodeError, setContinueOnEpisodeError] = useState(true);
  const [antiRegressionRollback, setAntiRegressionRollback] = useState(true);
  const [autoEscalateToHero, setAutoEscalateToHero] = useState(true);

  // Active run, dry-run, compare & trace
  const [activeRun, setActiveRun] = useState<HarnessRunRecord | null>(null);
  const [pastRuns, setPastRuns] = useState<HarnessRunRecord[]>([]);
  const [traceEvents, setTraceEvents] = useState<HarnessTraceEvent[]>([]);
  const [startingRun, setStartingRun] = useState(false);
  const [dryRunning, setDryRunning] = useState(false);
  const [dryRunReport, setDryRunReport] = useState<HarnessDryRunReport | null>(
    null
  );
  const [resumingRun, setResumingRun] = useState(false);
  const [compareA, setCompareA] = useState("");
  const [compareB, setCompareB] = useState("");
  const [compareResult, setCompareResult] =
    useState<HarnessRunComparison | null>(null);
  const [comparing, setComparing] = useState(false);
  const [directorNote, setDirectorNote] = useState("");
  const [resolvingGate, setResolvingGate] = useState(false);

  // Eval tab
  const [evalReport, setEvalReport] = useState<EpisodeEvalReport | null>(null);
  const [runningEval, setRunningEval] = useState(false);

  // Checkpoints tab
  const [checkpoints, setCheckpoints] = useState<ProjectCheckpointSummary[]>([]);
  const [ckptTag, setCkptTag] = useState("");
  const [diffA, setDiffA] = useState("");
  const [diffB, setDiffB] = useState("");
  const [diffResult, setDiffResult] = useState<CheckpointDiff | null>(null);
  const [busyCkpt, setBusyCkpt] = useState(false);

  // Copy & bundle feedback
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [exportingBundle, setExportingBundle] = useState(false);

  const handleExportSeasonBundle = async () => {
    setExportingBundle(true);
    try {
      const res = await fetch("/api/export/season-bundle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          deliverables: activeRun?.deliverables ?? [],
        }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error ?? "打包全季分发包失败");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${projectName}_season_bundle.zip`;
      a.click();
      URL.revokeObjectURL(url);
      const count = res.headers.get("X-Packaged-Files") ?? "";
      showToast(
        "success",
        `已导出全季投放分发包 .zip${count ? `（含 ${count} 个视频/封面/投放 CSV 文件）` : ""}`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "打包失败");
    } finally {
      setExportingBundle(false);
    }
  };

  const subscribeRunStream = useCallback(
    async (runId: string, signal?: AbortSignal) => {
      try {
        const res = await fetch(
          `/api/harness/runs/${encodeURIComponent(runId)}?stream=1`,
          { signal, cache: "no-store" }
        );
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          for (const frame of frames) {
            const line = frame.trim();
            if (!line.startsWith("data:")) continue;
            const payload = JSON.parse(line.slice(5).trim()) as {
              type: "state" | "trace";
              record: HarnessRunRecord;
              trace?: HarnessTraceEvent;
            };
            setActiveRun(payload.record);
            if (
              payload.record.status === "running" ||
              payload.record.status === "waiting_gate" ||
              payload.record.status === "paused_budget"
            ) {
              setActiveHarnessRun(payload.record);
            } else {
              setActiveHarnessRun(null);
            }
            if (payload.record.latestEval) {
              setEvalReport(payload.record.latestEval);
            }
            if (payload.trace) {
              setTraceEvents((prev) =>
                prev.some(
                  (t) =>
                    t.timestamp === payload.trace!.timestamp &&
                    t.message === payload.trace!.message
                )
                  ? prev
                  : [...prev.slice(-79), payload.trace!]
              );
            }
            if (payload.record.status === "completed") {
              await syncProjectFromServer();
              const firstMp4 = payload.record.deliverables.find(
                (d) => d.mp4Url
              )?.mp4Url;
              if (firstMp4) {
                setLastExportedMp4Url(firstMp4);
              }
            }
          }
        }
      } catch {
        // stream closed or aborted
      }
    },
    [setActiveHarnessRun, setLastExportedMp4Url, syncProjectFromServer]
  );

  const fetchRunsAndCheckpoints = useCallback(async (signal?: AbortSignal) => {
    if (!projectId) return;
    try {
      const [runsRes, ckptRes] = await Promise.all([
        fetch(`/api/harness/runs?projectId=${encodeURIComponent(projectId)}`, {
          cache: "no-store",
          signal,
        }),
        fetch(
          `/api/harness/checkpoints?projectId=${encodeURIComponent(projectId)}`,
          { cache: "no-store", signal }
        ),
      ]);
      const runsData = (await runsRes.json()) as { runs?: HarnessRunRecord[] };
      const ckptData = (await ckptRes.json()) as {
        checkpoints?: ProjectCheckpointSummary[];
      };
      const runs = runsData.runs ?? [];
      setPastRuns(runs);
      if (runs.length >= 2) {
        setCompareA((prev) => prev || runs[1].runId);
        setCompareB((prev) => prev || runs[0].runId);
      }

      // Prefer any currently running or gate-paused run so re-entering a project resumes live monitoring!
      const liveRun = runs.find(
        (r) =>
          r.status === "running" ||
          r.status === "waiting_gate" ||
          r.status === "paused_budget"
      );
      const selected = liveRun ?? runs[0] ?? null;
      if (selected) {
        setActiveRun(selected);
        if (selected.latestEval) {
          setEvalReport(selected.latestEval);
        }
      } else {
        setActiveRun(null);
      }

      if (liveRun && !signal?.aborted) {
        setActiveHarnessRun(liveRun);
        void subscribeRunStream(liveRun.runId, signal);
      }

      const list = ckptData.checkpoints ?? [];
      setCheckpoints(list);
      if (list.length >= 2) {
        setDiffA((prev) => prev || list[1].checkpointId);
        setDiffB((prev) => prev || list[0].checkpointId);
      }
    } catch {
      // ignore
    }
  }, [projectId, setActiveHarnessRun, subscribeRunStream]);

  useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    void fetchRunsAndCheckpoints(ac.signal);
    return () => ac.abort();
  }, [open, fetchRunsAndCheckpoints]);

  if (!open) return null;

  const toggleGate = (gate: HarnessGateType) => {
    setGates((prev) =>
      prev.includes(gate) ? prev.filter((g) => g !== gate) : [...prev, gate]
    );
  };

  const buildRunRequestPayload = (dryRun = false) => {
    const isSeasonScope = episodeScope.startsWith("season:");
    return {
      projectId,
      seasonId: isSeasonScope ? episodeScope.slice(7) : undefined,
      episodeIds: isSeasonScope
        ? undefined
        : episodeScope === "all"
          ? "all"
          : [activeEpisodeId],
      dryRun,
      recipe: {
        tier,
        colorGrade,
        passScore,
        gates,
        autoExportMp4,
        continueOnEpisodeError,
        antiRegressionRollback,
        autoEscalateToHero,
        budget: {
          maxCostCny,
          maxCostUsd: Number((maxCostCny * 0.25).toFixed(2)),
          maxIterations,
          maxRetriesPerShot: 3,
        },
      },
      settings: runtimeSettings,
    };
  };

  const handleDryRun = async () => {
    setDryRunning(true);
    try {
      await saveProjectToServer();
      const res = await fetch("/api/harness/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildRunRequestPayload(true)),
      });
      const data = (await res.json()) as {
        dryRun?: HarnessDryRunReport;
        error?: string;
      };
      if (!res.ok || !data.dryRun) {
        throw new Error(data.error ?? "Dry-Run 预检失败");
      }
      setDryRunReport(data.dryRun);
      showToast(
        data.dryRun.withinBudget ? "success" : "info",
        `预检完成：${data.dryRun.totalEpisodes} 集 · 预估 ¥${data.dryRun.estimatedCostCny.toFixed(3)} · ${data.dryRun.warnings.length} 条风险提示`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "预检失败");
    } finally {
      setDryRunning(false);
    }
  };

  const handleStartHarness = async () => {
    setStartingRun(true);
    setTraceEvents([]);
    setDryRunReport(null);
    try {
      await saveProjectToServer();
      const res = await fetch("/api/harness/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildRunRequestPayload(false)),
      });
      const data = (await res.json()) as {
        runId?: string;
        record?: HarnessRunRecord;
        error?: string;
      };
      if (!res.ok || !data.runId || !data.record) {
        throw new Error(data.error ?? "启动 Harness 失败");
      }
      setActiveRun(data.record);
      showToast("success", `已启动 Short-Drama Harness v0.30 自治闭环 (${data.runId})`);
      void subscribeRunStream(data.runId);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "启动失败");
    } finally {
      setStartingRun(false);
    }
  };

  const handleResumeRun = async (runId: string) => {
    setResumingRun(true);
    try {
      const res = await fetch(
        `/api/harness/runs/${encodeURIComponent(runId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "resume", settings: runtimeSettings }),
        }
      );
      const data = (await res.json()) as {
        record?: HarnessRunRecord;
        error?: string;
      };
      if (!res.ok || !data.record) {
        throw new Error(data.error ?? "断点续跑失败");
      }
      setActiveRun(data.record);
      showToast("success", `已从断点恢复执行 ${runId}`);
      void subscribeRunStream(runId);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "断点续跑失败");
    } finally {
      setResumingRun(false);
    }
  };

  const handleCompareRuns = async () => {
    if (!compareA || !compareB || compareA === compareB) {
      showToast("error", "请选择两次不同的运行记录进行 A/B 对比");
      return;
    }
    setComparing(true);
    try {
      const res = await fetch(
        `/api/harness/runs?compareA=${encodeURIComponent(compareA)}&compareB=${encodeURIComponent(compareB)}`
      );
      const data = (await res.json()) as {
        comparison?: HarnessRunComparison;
        error?: string;
      };
      if (!res.ok || !data.comparison) {
        throw new Error(data.error ?? "对比失败");
      }
      setCompareResult(data.comparison);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "对比失败");
    } finally {
      setComparing(false);
    }
  };

  const handleGateAction = async (
    action: "approve_gate" | "reject_gate" | "increase_budget" | "cancel"
  ) => {
    if (!activeRun) return;
    setResolvingGate(true);
    try {
      const res = await fetch(
        `/api/harness/runs/${encodeURIComponent(activeRun.runId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            note: directorNote.trim() || undefined,
            extraBudgetCny: action === "increase_budget" ? 5.0 : undefined,
          }),
        }
      );
      const data = (await res.json()) as {
        record?: HarnessRunRecord;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "审批请求失败");
      if (data.record) setActiveRun(data.record);
      setDirectorNote("");
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "操作失败");
    } finally {
      setResolvingGate(false);
    }
  };

  const handleRunEval = async () => {
    setRunningEval(true);
    try {
      await saveProjectToServer();
      const res = await fetch("/api/harness/eval", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          episodeId: activeEpisodeId,
          passScore,
          settings: runtimeSettings,
        }),
      });
      const data = (await res.json()) as {
        report?: EpisodeEvalReport;
        error?: string;
      };
      if (!res.ok || !data.report) {
        throw new Error(data.error ?? "评测失败");
      }
      setEvalReport(data.report);
      showToast(
        data.report.passed ? "success" : "info",
        data.report.summary
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "评测失败");
    } finally {
      setRunningEval(false);
    }
  };

  const handleCreateCheckpoint = async () => {
    setBusyCkpt(true);
    try {
      await saveProjectToServer();
      const res = await fetch("/api/harness/checkpoints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          projectId,
          tag: ckptTag.trim() || `manual_${checkpoints.length + 1}`,
          note: "控制台手动保存版本快照",
        }),
      });
      const data = (await res.json()) as {
        checkpoints?: ProjectCheckpointSummary[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "创建快照失败");
      setCheckpoints(data.checkpoints ?? []);
      setCkptTag("");
      showToast("success", "已创建可回滚版本快照");
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "创建失败");
    } finally {
      setBusyCkpt(false);
    }
  };

  const handleDiffCheckpoints = async () => {
    if (!diffA || !diffB || diffA === diffB) {
      showToast("error", "请选择两个不同的快照进行对比");
      return;
    }
    setBusyCkpt(true);
    try {
      const res = await fetch(
        `/api/harness/checkpoints?projectId=${encodeURIComponent(projectId)}&diffA=${encodeURIComponent(diffA)}&diffB=${encodeURIComponent(diffB)}`
      );
      const data = (await res.json()) as { diff?: CheckpointDiff; error?: string };
      if (!res.ok || !data.diff) throw new Error(data.error ?? "对比失败");
      setDiffResult(data.diff);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "对比失败");
    } finally {
      setBusyCkpt(false);
    }
  };

  const handleRestoreCheckpoint = async (checkpointId: string) => {
    setBusyCkpt(true);
    try {
      const res = await fetch("/api/harness/checkpoints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "restore",
          projectId,
          checkpointId,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "回滚失败");
      await syncProjectFromServer();
      showToast("success", `已将画布回滚至快照 ${checkpointId}`);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "回滚失败");
    } finally {
      setBusyCkpt(false);
    }
  };

  const copyText = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        "dramaflow-harness": {
          command: "node",
          args: ["scripts/dramaflow-mcp.mjs"],
          env: {
            DRAMAFLOW_URL:
              typeof window !== "undefined"
                ? window.location.origin
                : "http://127.0.0.1:3000",
          },
        },
      },
    },
    null,
    2
  );

  const cliSnippet = `# 1) 零算力 Dry-Run 预检（预算/风险/待算节点评估）
pnpm harness dry-run --project ${projectId} --episodes all --tier ${tier} --budget-cny ${maxCostCny}

# 2) 无头启动 v0.30 自治闭环（导演调色 + 防退化回滚 + 单集容错 + 成片 MP4）
pnpm harness run --project ${projectId} --episodes all --tier ${tier} --color-grade ${colorGrade} --pass-score ${passScore} --budget-cny ${maxCostCny} --max-iter ${maxIterations}

# 3) 进程中断后断点续跑 / 两次运行 A/B 对比
pnpm harness resume --run <runId>
pnpm harness compare --a <runIdA> --b <runIdB>`;

  const recipeDownloadPayload = {
    id: `recipe_${projectId}`,
    name: `${projectName} · 短剧 Harness 配方`,
    tier,
    passScore,
    gates,
    autoExportMp4,
    budget: {
      maxCostCny,
      maxCostUsd: Number((maxCostCny * 0.25).toFixed(2)),
      maxIterations,
      maxRetriesPerShot: 3,
    },
  };

  const budgetPct = activeRun
    ? Math.min(
        100,
        Math.round(
          (activeRun.spentCny / Math.max(0.01, activeRun.recipe.budget.maxCostCny)) *
            100
        )
      )
    : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-emerald-500/25 bg-[#101219] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500/30 to-cyan-500/30 text-emerald-300">
              <Wrench className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-white">
                  DramaFlow Short-Drama Harness v0.30 控制台
                </h2>
                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                  Dry-Run → Lock → Eval → Anti-Regression → Resume
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                当前项目：{projectName} · 共 {episodes.length} 集（支持全季自治闭环、硬预算熔断、HITL 门禁、快照回滚与外部 MCP 接入）
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-white/10 bg-white/[0.02] px-5 py-2">
          <button
            type="button"
            onClick={() => setTab("run")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === "run"
                ? "bg-emerald-600 text-white"
                : "text-slate-400 hover:bg-white/8 hover:text-white"
            }`}
          >
            <Activity className="h-3.5 w-3.5" /> 自治闭环 & HITL 门禁
          </button>
          <button
            type="button"
            onClick={() => setTab("eval")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === "eval"
                ? "bg-cyan-600 text-white"
                : "text-slate-400 hover:bg-white/8 hover:text-white"
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" /> 短剧 Eval 评测台
          </button>
          <button
            type="button"
            onClick={() => setTab("checkpoints")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === "checkpoints"
                ? "bg-violet-600 text-white"
                : "text-slate-400 hover:bg-white/8 hover:text-white"
            }`}
          >
            <GitBranch className="h-3.5 w-3.5" /> 版本快照 & Trace ({checkpoints.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("cli_mcp")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === "cli_mcp"
                ? "bg-fuchsia-600 text-white"
                : "text-slate-400 hover:bg-white/8 hover:text-white"
            }`}
          >
            <Terminal className="h-3.5 w-3.5" /> CLI & MCP Server
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === "run" && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Left Config Panel */}
              <div className="space-y-3.5 rounded-xl border border-white/10 bg-white/[0.02] p-4 lg:col-span-5">
                <div className="text-xs font-bold text-white">
                  1. 自治运行配方（Recipe & Guardrails）
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">
                      执行范围
                    </label>
                    <select
                      value={episodeScope}
                      onChange={(e) => setEpisodeScope(e.target.value)}
                      className="w-full rounded-lg border border-white/12 bg-black/60 px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="all">
                        全剧全部（
                        {seasonPlan
                          ? `${seasonPlan.totalSeasons} 季 · ${seasonPlan.totalEpisodes} 集`
                          : `${episodes.length} 集`}
                        + 跨集记忆）
                      </option>
                      {seasonPlan &&
                        seasonPlan.seasons.length > 1 &&
                        seasonPlan.seasons.map((se) => (
                          <option key={se.id} value={`season:${se.id}`}>
                            仅跑 {se.code} · {se.title.slice(0, 12)} (
                            {se.episodeIds.length} 集)
                          </option>
                        ))}
                      <option value="current">仅当前打开分集</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">
                      算力路由档位
                    </label>
                    <select
                      value={tier}
                      onChange={(e) => setTier(e.target.value as ModelTier)}
                      className="w-full rounded-lg border border-white/12 bg-black/60 px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="draft">Draft 极速试错 (4步 Lightning)</option>
                      <option value="hero">Hero 精修出片 (24步高清)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">
                      Eval 达标分
                    </label>
                    <input
                      type="number"
                      min={60}
                      max={98}
                      value={passScore}
                      onChange={(e) => setPassScore(Number(e.target.value) || 82)}
                      className="w-full rounded-lg border border-white/12 bg-black/50 px-2 py-1.5 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">
                      最大自愈轮次
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={maxIterations}
                      onChange={(e) =>
                        setMaxIterations(Number(e.target.value) || 3)
                      }
                      className="w-full rounded-lg border border-white/12 bg-black/50 px-2 py-1.5 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">
                      预算熔断 (¥)
                    </label>
                    <input
                      type="number"
                      step={0.5}
                      min={0.05}
                      value={maxCostCny}
                      onChange={(e) =>
                        setMaxCostCny(Number(e.target.value) || 3.0)
                      }
                      className="w-full rounded-lg border border-white/12 bg-black/50 px-2 py-1.5 font-mono text-xs text-emerald-300"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold text-slate-400">
                    HITL 人工审批门禁（勾选即在该节点自动暂停等待导演放行）
                  </div>
                  {GATE_LABELS.map((g) => (
                    <label
                      key={g.id}
                      className="flex cursor-pointer items-start gap-2 rounded-lg border border-white/8 bg-black/30 px-2.5 py-2 text-[11px] hover:border-white/20"
                    >
                      <input
                        type="checkbox"
                        checked={gates.includes(g.id)}
                        onChange={() => toggleGate(g.id)}
                        className="mt-0.5"
                      />
                      <div>
                        <div className="font-semibold text-slate-200">
                          {g.label}
                        </div>
                        <div className="text-[10px] text-slate-400">{g.desc}</div>
                      </div>
                    </label>
                  ))}
                </div>

                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">
                    母带电影调色（23 导演风格联动）
                  </label>
                  <select
                    value={colorGrade}
                    onChange={(e) =>
                      setColorGrade(e.target.value as ColorGradePresetId)
                    }
                    className="w-full rounded-lg border border-white/12 bg-black/60 px-2.5 py-1.5 text-xs text-white"
                  >
                    {COLOR_GRADE_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 rounded-lg border border-white/8 bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-slate-200">
                    <input
                      type="checkbox"
                      checked={autoExportMp4}
                      onChange={(e) => setAutoExportMp4(e.target.checked)}
                    />
                    达标后自动 FFmpeg 合成硬字幕 + 导演调色 + BGM 成片
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 text-[10px] text-slate-300">
                    <label
                      title="多轮自愈若分数倒退，导出前自动回滚至历史最高分快照"
                      className="flex cursor-pointer items-center gap-1 rounded-lg border border-white/8 bg-black/30 px-2 py-1.5"
                    >
                      <input
                        type="checkbox"
                        checked={antiRegressionRollback}
                        onChange={(e) =>
                          setAntiRegressionRollback(e.target.checked)
                        }
                      />
                      <span>防退化回滚</span>
                    </label>
                    <label
                      title="第 2 轮起若镜头仍未达标，自动由 Draft 4步升档至 Hero 精修"
                      className="flex cursor-pointer items-center gap-1 rounded-lg border border-white/8 bg-black/30 px-2 py-1.5"
                    >
                      <input
                        type="checkbox"
                        checked={autoEscalateToHero}
                        onChange={(e) =>
                          setAutoEscalateToHero(e.target.checked)
                        }
                      />
                      <span>Hero 升档</span>
                    </label>
                    <label
                      title="全季跑批时单集异常隔离记账，不阻塞后续集产片"
                      className="flex cursor-pointer items-center gap-1 rounded-lg border border-white/8 bg-black/30 px-2 py-1.5"
                    >
                      <input
                        type="checkbox"
                        checked={continueOnEpisodeError}
                        onChange={(e) =>
                          setContinueOnEpisodeError(e.target.checked)
                        }
                      />
                      <span>单集容错</span>
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={dryRunning}
                    onClick={() => void handleDryRun()}
                    className="flex items-center justify-center gap-1 rounded-xl border border-cyan-500/40 bg-cyan-500/15 py-2.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-45"
                  >
                    {dryRunning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Zap className="h-3.5 w-3.5" />
                    )}
                    Dry-Run 预检
                  </button>
                  <button
                    type="button"
                    disabled={
                      startingRun ||
                      activeRun?.status === "running" ||
                      activeRun?.status === "waiting_gate" ||
                      activeRun?.status === "paused_budget"
                    }
                    onClick={() => void handleStartHarness()}
                    className="col-span-2 flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 py-2.5 text-xs font-bold text-white shadow-lg shadow-emerald-600/20 hover:brightness-110 disabled:opacity-45"
                  >
                    {startingRun || activeRun?.status === "running" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                    启动 Harness 自治闭环
                  </button>
                </div>

                {dryRunReport && (
                  <div
                    className={`space-y-1.5 rounded-xl border p-3 text-[11px] ${
                      dryRunReport.withinBudget
                        ? "border-cyan-500/35 bg-cyan-500/5"
                        : "border-amber-500/40 bg-amber-500/10"
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold text-white">
                      <span className="inline-flex items-center gap-1">
                        <ShieldCheck className="h-3.5 w-3.5 text-cyan-300" />
                        Dry-Run 零算力预检报告
                      </span>
                      <span className="font-mono text-[10px] text-cyan-200">
                        {dryRunReport.aspectRatio} · {dryRunReport.directorStyleName}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px] text-slate-300">
                      <div>
                        范围：{dryRunReport.totalEpisodes} 集 (待展开{" "}
                        {dryRunReport.plannedEpisodes})
                      </div>
                      <div>
                        待算/缓存：{dryRunReport.estimatedDirtyNodes}/
                        {dryRunReport.estimatedCachedNodes}
                      </div>
                      <div
                        className={
                          dryRunReport.withinBudget
                            ? "text-emerald-300"
                            : "text-amber-300"
                        }
                      >
                        预估：¥{dryRunReport.estimatedCostCny.toFixed(3)}
                      </div>
                    </div>
                    {dryRunReport.warnings.length > 0 ? (
                      <div className="space-y-0.5 text-[10px] text-amber-200">
                        {dryRunReport.warnings.slice(0, 4).map((w, i) => (
                          <div key={i} className="flex items-start gap-1">
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                            <span>{w}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[10px] text-emerald-300">
                        ✓ 预算充裕、圣经锚点齐备，可安全启动无人值守闭环。
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Right Live Execution & Gate Monitor */}
              <div className="space-y-3.5 rounded-xl border border-white/10 bg-white/[0.02] p-4 lg:col-span-7">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-white">
                    2. 实时闭环状态 & 门禁审批台
                  </div>
                  {activeRun && (
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                        activeRun.status === "completed"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : activeRun.status === "waiting_gate" ||
                              activeRun.status === "paused_budget"
                            ? "bg-amber-500/25 text-amber-200 animate-pulse"
                            : activeRun.status === "failed"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-cyan-500/20 text-cyan-200"
                      }`}
                    >
                      {activeRun.status.toUpperCase()} · {activeRun.runId}
                    </span>
                  )}
                </div>

                {activeRun ? (
                  <>
                    {/* Budget Meter */}
                    <div className="space-y-1.5 rounded-lg border border-white/8 bg-black/40 p-3">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-300">
                          预算护栏消耗（LightCC 4090）
                        </span>
                        <span className="font-mono font-semibold text-emerald-300">
                          ¥{activeRun.spentCny.toFixed(3)} / ¥
                          {activeRun.recipe.budget.maxCostCny.toFixed(2)}（
                          {budgetPct}%）
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          style={{ width: `${budgetPct}%` }}
                          className={`h-full transition-all ${
                            budgetPct >= 85 ? "bg-amber-400" : "bg-emerald-500"
                          }`}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                        <span>
                          进度：第 {activeRun.currentEpisodeIndex + 1}/
                          {activeRun.episodeIds.length} 集 · 第{" "}
                          {activeRun.currentIteration}/
                          {activeRun.recipe.budget.maxIterations} 轮
                          {(activeRun.resumedCount ?? 0) > 0
                            ? ` · 已断点续跑 ${activeRun.resumedCount} 次`
                            : ""}
                        </span>
                        <div className="flex items-center gap-2">
                          <span>已创建快照 {activeRun.checkpointIds.length} 个</span>
                          {activeRun.status !== "completed" && (
                            <button
                              type="button"
                              disabled={resumingRun}
                              onClick={() => void handleResumeRun(activeRun.runId)}
                              title="支持进程重启后从已完成分集与持久化快照断点续跑"
                              className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 font-semibold text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-40"
                            >
                              <RefreshCw
                                className={`h-2.5 w-2.5 ${resumingRun ? "animate-spin" : ""}`}
                              />
                              断点续跑
                            </button>
                          )}
                        </div>
                      </div>
                      {activeRun.telemetry && (
                        <div className="mt-1.5 grid grid-cols-4 gap-1.5 border-t border-white/8 pt-2 font-mono text-[10px]">
                          <div className="rounded bg-white/[0.03] px-2 py-1 text-slate-300">
                            <span className="text-slate-500">执行/缓存 </span>
                            {activeRun.telemetry.nodesExecuted}/
                            {activeRun.telemetry.nodesCached}
                          </div>
                          <div className="rounded bg-white/[0.03] px-2 py-1 text-emerald-300">
                            <span className="text-slate-500">缓存率 </span>
                            {activeRun.telemetry.cacheHitRatePct}% (省¥
                            {activeRun.telemetry.estimatedSavedCny.toFixed(2)})
                          </div>
                          <div className="rounded bg-white/[0.03] px-2 py-1 text-cyan-300">
                            <span className="text-slate-500">总耗时 </span>
                            {(activeRun.telemetry.totalExecutionMs / 1000).toFixed(1)}s
                          </div>
                          <div className="rounded bg-white/[0.03] px-2 py-1 text-amber-300">
                            <span className="text-slate-500">回滚/升档 </span>
                            {activeRun.telemetry.rollbacksTriggered}/
                            {activeRun.telemetry.heroEscalationsTriggered}
                          </div>
                        </div>
                      )}
                    </div>

                    {activeRun.failedEpisodes &&
                      activeRun.failedEpisodes.length > 0 && (
                        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-[11px] text-rose-200">
                          <div className="font-bold">
                            单集容错隔离清单（{activeRun.failedEpisodes.length} 集失败，其余分集已继续产片）
                          </div>
                          {activeRun.failedEpisodes.map((fe) => (
                            <div key={fe.episodeId} className="mt-1 font-mono text-[10px]">
                              • {fe.episodeCode}：{fe.error}
                            </div>
                          ))}
                        </div>
                      )}

                    {/* HITL Gate Approval Card */}
                    {activeRun.status === "waiting_gate" &&
                      activeRun.pendingGate && (
                        <div className="space-y-2.5 rounded-xl border border-amber-400/50 bg-amber-500/10 p-3.5">
                          <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
                            <ShieldAlert className="h-4 w-4 text-amber-300" />
                            HITL 门禁挂起：{activeRun.pendingGate.title}
                          </div>
                          <p className="text-[11px] text-amber-100/90">
                            {activeRun.pendingGate.description}
                          </p>
                          <input
                            value={directorNote}
                            onChange={(e) => setDirectorNote(e.target.value)}
                            placeholder="可选：填写导演修改批注（打回时 Agent 将自动注入 Prompt 并换 Seed 重抽）"
                            className="w-full rounded-lg border border-amber-400/30 bg-black/50 px-3 py-1.5 text-xs text-white outline-none"
                          />
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={resolvingGate}
                              onClick={() => void handleGateAction("approve_gate")}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                            >
                              <Check className="h-3.5 w-3.5" /> 审批通过继续
                            </button>
                            <button
                              type="button"
                              disabled={resolvingGate}
                              onClick={() => void handleGateAction("reject_gate")}
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
                            >
                              <RotateCcw className="h-3.5 w-3.5" /> 打回让 Agent 重修
                            </button>
                            <button
                              type="button"
                              disabled={resolvingGate}
                              onClick={() => void handleGateAction("cancel")}
                              className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10"
                            >
                              终止任务
                            </button>
                          </div>
                        </div>
                      )}

                    {/* Budget Guard Pause Card */}
                    {activeRun.status === "paused_budget" && (
                      <div className="space-y-2.5 rounded-xl border border-rose-400/50 bg-rose-500/10 p-3.5">
                        <div className="flex items-center gap-2 text-xs font-bold text-rose-200">
                          <ShieldAlert className="h-4 w-4 text-rose-300" />
                          触发硬预算熔断（Budget Guard）
                        </div>
                        <p className="text-[11px] text-rose-100/90">
                          {activeRun.budgetPauseReason}
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={resolvingGate}
                            onClick={() => void handleGateAction("increase_budget")}
                            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                          >
                            +¥5.0 追加预算继续
                          </button>
                          <button
                            type="button"
                            disabled={resolvingGate}
                            onClick={() => void handleGateAction("cancel")}
                            className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10"
                          >
                            终止并保留已生成成果
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Deliverables */}
                    {activeRun.deliverables.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-emerald-300">
                            已交付成片（{activeRun.deliverables.length} 集）
                          </span>
                          <button
                            type="button"
                            disabled={exportingBundle}
                            onClick={() => void handleExportSeasonBundle()}
                            className="inline-flex items-center gap-1 rounded-md border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
                          >
                            {exportingBundle ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Download className="h-3 w-3" />
                            )}
                            打包全季投放分发包 (.zip)
                          </button>
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {activeRun.deliverables.map((del) => (
                            <div
                              key={del.episodeId}
                              className="flex items-center justify-between rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-xs"
                            >
                              <div>
                                <div className="font-bold text-white">
                                  {del.episodeCode} · Eval {del.evalScore}分
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {del.iterationsUsed} 轮收敛
                                  {del.totalDurationSec
                                    ? ` · ${del.totalDurationSec}s`
                                    : ""}
                                </div>
                              </div>
                              {del.mp4Url && (
                                <div className="flex items-center gap-1.5">
                                  <a
                                    href={del.mp4Url}
                                    download
                                    className="inline-flex items-center gap-1 rounded-md bg-emerald-600/30 px-2 py-1 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-600/50"
                                  >
                                    <Download className="h-3 w-3" /> MP4
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLastExportedMp4Url(del.mp4Url!);
                                      setTimelineOpen(true);
                                      setOpen(false);
                                    }}
                                    className="rounded-md bg-white/10 px-2 py-1 text-[10px] text-slate-200 hover:bg-white/20"
                                  >
                                    看时间线
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Live Trace Log */}
                    <div>
                      <div className="mb-1 flex items-center justify-between text-[10px] text-slate-400">
                        <span>全链路执行 Trace</span>
                        <a
                          href={`/api/harness/runs/${encodeURIComponent(activeRun.runId)}?rawTrace=1`}
                          download
                          className="text-cyan-300 hover:underline"
                        >
                          下载 .jsonl
                        </a>
                      </div>
                      <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-white/10 bg-black/60 p-2.5 font-mono text-[10px]">
                        {traceEvents.length === 0 ? (
                          <div className="text-slate-500">
                            等待事件流推送…（也可点击左侧「启动」开始新一轮闭环）
                          </div>
                        ) : (
                          traceEvents.map((ev, i) => (
                            <div
                              key={i}
                              className={
                                ev.level === "error"
                                  ? "text-rose-300"
                                  : ev.level === "warn"
                                    ? "text-amber-300"
                                    : ev.level === "success"
                                      ? "text-emerald-300"
                                      : "text-slate-300"
                              }
                            >
                              <span className="text-slate-500">
                                [{ev.stage}]
                              </span>{" "}
                              {ev.message}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-white/10 text-center text-xs text-slate-500">
                    配置左侧配方、硬预算上限与可选 HITL 审批门禁，点击「启动
                    Short-Drama Harness 自治闭环」即可全自动循环产出达标成片。
                  </div>
                )}

                {pastRuns.length > 0 && (
                  <div className="border-t border-white/8 pt-2.5">
                    <div className="mb-1.5 text-[10px] font-semibold text-slate-400">
                      历史 Harness 运行（点击查看）
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {pastRuns.slice(0, 6).map((r) => (
                        <button
                          key={r.runId}
                          type="button"
                          onClick={async () => {
                            setActiveRun(r);
                            const tr = await fetch(
                              `/api/harness/runs/${encodeURIComponent(r.runId)}?trace=1`
                            );
                            const td = (await tr.json()) as {
                              events?: HarnessTraceEvent[];
                            };
                            setTraceEvents(td.events ?? []);
                          }}
                          className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 font-mono text-[10px] text-slate-300 hover:border-emerald-400/40"
                        >
                          {r.runId.slice(-8)} · {r.status} · ¥
                          {r.spentCny.toFixed(2)}
                        </button>
                      ))}
                    </div>
                    {pastRuns.length >= 2 && (
                      <div className="mt-2.5 space-y-2 rounded-lg border border-white/10 bg-black/40 p-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                          <span className="inline-flex items-center gap-1 font-semibold text-cyan-200">
                            <BarChart2 className="h-3 w-3" /> 历史运行 A/B 基准对比
                          </span>
                          <div className="flex items-center gap-1.5">
                            <select
                              value={compareA}
                              onChange={(e) => setCompareA(e.target.value)}
                              className="rounded border border-white/12 bg-black/60 px-1.5 py-0.5 font-mono text-[10px] text-white"
                            >
                              {pastRuns.map((r) => (
                                <option key={r.runId} value={r.runId}>
                                  {r.runId.slice(-8)} ({r.recipe.tier})
                                </option>
                              ))}
                            </select>
                            <span className="text-slate-500">vs</span>
                            <select
                              value={compareB}
                              onChange={(e) => setCompareB(e.target.value)}
                              className="rounded border border-white/12 bg-black/60 px-1.5 py-0.5 font-mono text-[10px] text-white"
                            >
                              {pastRuns.map((r) => (
                                <option key={r.runId} value={r.runId}>
                                  {r.runId.slice(-8)} ({r.recipe.tier})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={comparing}
                              onClick={() => void handleCompareRuns()}
                              className="rounded bg-cyan-600 px-2 py-0.5 font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
                            >
                              {comparing ? "对比中…" : "对比"}
                            </button>
                          </div>
                        </div>
                        {compareResult && (
                          <div className="grid grid-cols-3 gap-1.5 rounded bg-white/[0.03] p-2 font-mono text-[10px]">
                            <div className="text-emerald-300">
                              评分差：
                              {compareResult.scoreDelta >= 0 ? "+" : ""}
                              {compareResult.scoreDelta} 分
                            </div>
                            <div className="text-amber-300">
                              费用差：
                              {compareResult.costDeltaCny >= 0 ? "+" : ""}¥
                              {compareResult.costDeltaCny.toFixed(3)}
                            </div>
                            <div className="text-cyan-300">
                              胜出：{compareResult.winnerRunId.slice(-8)}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "eval" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <div>
                  <div className="text-xs font-bold text-white">
                    Short-Drama Eval Suite（本地 FFprobe/FFmpeg 硬检 + 三合一圣经一致性 + 叙事节奏）
                  </div>
                  <div className="text-[11px] text-slate-400">
                    对当前打开的分集逐镜检测流完整性、音画同步差、黑帧占比、`@角色/#场景/语境` 锚点覆盖与短剧节奏，并自动生成修复补丁。
                  </div>
                </div>
                <button
                  type="button"
                  disabled={runningEval}
                  onClick={() => void handleRunEval()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
                >
                  {runningEval ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ClipboardCheck className="h-3.5 w-3.5" />
                  )}
                  立即评测当前分集
                </button>
              </div>

              {evalReport ? (
                <>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                      <div className="text-[10px] text-slate-400">综合总分</div>
                      <div className="mt-1 flex items-center gap-2 text-xl font-bold text-white">
                        {evalReport.overallScore}
                        {evalReport.passed ? (
                          <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                        ) : (
                          <XCircle className="h-5 w-5 text-amber-400" />
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        及格线 {evalReport.passScore} · {evalReport.passedShots}/
                        {evalReport.shotCount} 镜通过
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                      <div className="text-[10px] text-slate-400">
                        技术硬检 (FFprobe)
                      </div>
                      <div className="mt-1 text-xl font-bold text-cyan-300">
                        {evalReport.technicalScore}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        分辨率 / 音画同步 / 黑帧检
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                      <div className="text-[10px] text-slate-400">
                        圣经一致性 (Tri-Bible)
                      </div>
                      <div className="mt-1 text-xl font-bold text-amber-300">
                        {evalReport.consistencyScore}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        @角色 / #场景 / 语境 / VLM
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                      <div className="text-[10px] text-slate-400">
                        微短剧节奏钩子
                      </div>
                      <div className="mt-1 text-xl font-bold text-fuchsia-300">
                        {evalReport.pacingScore}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        时长分布 / 开场钩子 / 字幕
                      </div>
                    </div>
                  </div>

                  {/* Per-Shot Table */}
                  <div className="space-y-2">
                    {evalReport.shots.map((sh) => (
                      <div
                        key={sh.nodeId}
                        className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                sh.passed
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-amber-500/20 text-amber-300"
                              }`}
                            >
                              S{sh.shotIndex} · {sh.overallScore}分
                            </span>
                            <span className="font-semibold text-white">
                              {sh.title}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2 font-mono text-[10px] text-slate-400">
                            {sh.metrics?.ffprobeVerified && (
                              <span>
                                {sh.metrics.width}×{sh.metrics.height}@
                                {sh.metrics.fps}fps · {sh.metrics.videoDurationSec}s
                                {typeof sh.metrics.freezeFrameRatio === "number"
                                  ? ` · 冻帧${Math.round(sh.metrics.freezeFrameRatio * 100)}%`
                                  : ""}
                                {typeof sh.metrics.meanVolumeDb === "number"
                                  ? ` · ${sh.metrics.meanVolumeDb}dB`
                                  : ""}
                              </span>
                            )}
                            <span>
                              角色: {sh.matchedCharacterAliases.join(",") || "无"}
                            </span>
                            <span>
                              场景: {sh.matchedSceneAliases.join(",") || "无"}
                            </span>
                          </div>
                        </div>
                        <div className="mt-1.5 text-[11px] text-slate-300">
                          {sh.notes}
                        </div>
                      </div>
                    ))}
                  </div>

                  {evalReport.actionablePatches.length > 0 && (
                    <div className="space-y-1.5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                      <div className="text-[11px] font-bold text-amber-200">
                        自动生成的修复补丁（自治闭环可直接执行）
                      </div>
                      {evalReport.actionablePatches.map((p, i) => (
                        <div key={i} className="text-[11px] text-amber-100/90">
                          • [{p.action}] <b>{p.nodeLabel}</b>：{p.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-xl border border-dashed border-white/10 py-14 text-center text-xs text-slate-500">
                  点击右上角「立即评测当前分集」运行短剧自动化质量评测。
                </div>
              )}
            </div>
          )}

          {tab === "checkpoints" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                <div className="flex flex-1 items-center gap-2">
                  <input
                    value={ckptTag}
                    onChange={(e) => setCkptTag(e.target.value)}
                    placeholder="输入版本标签（如 v1-director-cut）"
                    className="w-60 rounded-lg border border-white/12 bg-black/50 px-3 py-1.5 text-xs text-white outline-none"
                  />
                  <button
                    type="button"
                    disabled={busyCkpt}
                    onClick={() => void handleCreateCheckpoint()}
                    className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
                  >
                    <History className="h-3.5 w-3.5" /> 创建快照
                  </button>
                </div>

                {checkpoints.length >= 2 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <select
                      value={diffA}
                      onChange={(e) => setDiffA(e.target.value)}
                      className="rounded-lg border border-white/12 bg-black/60 px-2 py-1 text-[11px] text-white"
                    >
                      {checkpoints.map((c) => (
                        <option key={c.checkpointId} value={c.checkpointId}>
                          {c.tag}
                        </option>
                      ))}
                    </select>
                    <span className="text-slate-400">→</span>
                    <select
                      value={diffB}
                      onChange={(e) => setDiffB(e.target.value)}
                      className="rounded-lg border border-white/12 bg-black/60 px-2 py-1 text-[11px] text-white"
                    >
                      {checkpoints.map((c) => (
                        <option key={c.checkpointId} value={c.checkpointId}>
                          {c.tag}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={busyCkpt}
                      onClick={() => void handleDiffCheckpoints()}
                      className="rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25"
                    >
                      对比 Diff
                    </button>
                  </div>
                )}
              </div>

              {diffResult && (
                <div className="space-y-2 rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3.5 text-xs">
                  <div className="font-bold text-cyan-200">
                    版本差异：{diffResult.fromTag} → {diffResult.toTag}（
                    {diffResult.changes.length} 处参数变更）
                  </div>
                  {diffResult.changes.length === 0 ? (
                    <div className="text-[11px] text-slate-400">
                      两版快照的节点参数与全局语境完全一致。
                    </div>
                  ) : (
                    <div className="max-h-40 space-y-1.5 overflow-y-auto">
                      {diffResult.changes.map((c, i) => (
                        <div
                          key={i}
                          className="rounded bg-black/50 p-2 font-mono text-[10px]"
                        >
                          <span className="text-violet-300">
                            {c.label}.{c.field}
                          </span>
                          <div className="text-rose-300">- {c.before}</div>
                          <div className="text-emerald-300">+ {c.after}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2">
                {checkpoints.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/10 py-10 text-center text-xs text-slate-500">
                    暂无快照。点击上方「创建快照」，或在自治闭环启动时自动生成。
                  </div>
                ) : (
                  checkpoints.map((c) => (
                    <div
                      key={c.checkpointId}
                      className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-violet-300">
                            {c.tag}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {c.nodeCount} 节点 · {c.assetCount} 角色
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {c.note || "自动快照"} ·{" "}
                          {new Date(c.createdAt).toLocaleString("zh-CN")}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyCkpt}
                        onClick={() => void handleRestoreCheckpoint(c.checkpointId)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-violet-600"
                      >
                        <RotateCcw className="h-3 w-3" /> 回滚到此版本
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "cli_mcp" && (
            <div className="space-y-4">
              <div className="space-y-2 rounded-xl border border-fuchsia-500/30 bg-fuchsia-500/5 p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-fuchsia-200">
                      Stdio MCP Server 配置（零依赖 JSON-RPC 2.0 · 8 个短剧生产工具）
                    </div>
                    <div className="text-[11px] text-slate-400">
                      复制到 Claude Code / Codex / OpenClaw / Antigravity 的 MCP
                      配置即可让外部 Agent 直接驱动 DramaFlow Harness。
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText("mcp", mcpConfigJson)}
                    className="inline-flex items-center gap-1 rounded-lg bg-fuchsia-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-fuchsia-500"
                  >
                    {copiedKey === "mcp" ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedKey === "mcp" ? "已复制" : "复制 MCP JSON"}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-lg border border-white/10 bg-black/70 p-3 font-mono text-[11px] text-fuchsia-200">
                  {mcpConfigJson}
                </pre>
              </div>

              <div className="space-y-2 rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-cyan-200">
                      远程 HTTP JSON-RPC 2.0 MCP 端点（/api/mcp · 支持团队/云端 Agent 共享挂载）
                    </div>
                    <div className="text-[11px] text-slate-400">
                      内置全部 9 个短剧工具；在服务端设置环境变量{" "}
                      <code className="text-amber-300">DRAMAFLOW_MCP_TOKEN</code>{" "}
                      即可开启 Bearer Token 鉴权。
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        "http_mcp",
                        `curl -X POST ${
                          typeof window !== "undefined"
                            ? window.location.origin
                            : "http://127.0.0.1:3000"
                        }/api/mcp -H "Content-Type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-cyan-500"
                  >
                    {copiedKey === "http_mcp" ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedKey === "http_mcp" ? "已复制" : "复制 curl 测试"}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-lg border border-white/10 bg-black/70 p-3 font-mono text-[11px] text-cyan-200">{`POST ${
                  typeof window !== "undefined"
                    ? window.location.origin
                    : "http://127.0.0.1:3000"
                }/api/mcp
Content-Type: application/json
Authorization: Bearer <可选 DRAMAFLOW_MCP_TOKEN>

{"jsonrpc":"2.0","id":1,"method":"tools/list"}`}</pre>
              </div>

              <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-white">
                    Headless CLI 命令（终端批跑 / CI 夜跑）
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob(
                          [JSON.stringify(recipeDownloadPayload, null, 2)],
                          { type: "application/json" }
                        );
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `${projectId}.recipe.json`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
                    >
                      <Download className="h-3.5 w-3.5" /> 下载 recipe.json
                    </button>
                    <button
                      type="button"
                      onClick={() => copyText("cli", cliSnippet)}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11px] text-white hover:bg-white/12"
                    >
                      {copiedKey === "cli" ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedKey === "cli" ? "已复制" : "复制命令"}
                    </button>
                  </div>
                </div>
                <pre className="overflow-x-auto rounded-lg border border-white/10 bg-black/70 p-3 font-mono text-[11px] text-cyan-200">
                  {cliSnippet}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
