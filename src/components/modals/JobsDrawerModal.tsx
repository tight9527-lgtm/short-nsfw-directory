"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Bot,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Film,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Square,
  X,
  XCircle,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import type {
  OneClickProductionRecord,
  WorkflowJobRecord,
} from "@/types/workflow";
import type { HarnessRunRecord } from "@/types/harness";

export function JobsDrawerModal() {
  const open = useStudioStore((s) => s.jobsDrawerOpen);
  const setOpen = useStudioStore((s) => s.setJobsDrawerOpen);
  const setHarnessModalOpen = useStudioStore((s) => s.setHarnessModalOpen);
  const projectId = useStudioStore((s) => s.projectId);
  const activeJobId = useStudioStore((s) => s.activeJobId);
  const reconnectJob = useStudioStore((s) => s.reconnectJob);
  const loadInitialProject = useStudioStore((s) => s.loadInitialProject);
  const cancelActiveProduction = useStudioStore((s) => s.cancelActiveProduction);
  const showToast = useStudioStore((s) => s.showToast);

  const [productions, setProductions] = useState<OneClickProductionRecord[]>([]);
  const [jobs, setJobs] = useState<WorkflowJobRecord[]>([]);
  const [harnessRuns, setHarnessRuns] = useState<HarnessRunRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [cancelingId, setCancelingId] = useState<string | null>(null);

  const fetchAllTasks = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const [prodsRes, jobsRes, runsRes] = await Promise.all([
        fetch("/api/agent/one-click", { cache: "no-store" }),
        fetch(`/api/workflow/jobs?projectId=${encodeURIComponent(projectId)}`, {
          cache: "no-store",
        }),
        fetch(`/api/harness/runs?projectId=${encodeURIComponent(projectId)}`, {
          cache: "no-store",
        }),
      ]);
      if (prodsRes.ok) {
        const data = (await prodsRes.json()) as {
          productions?: OneClickProductionRecord[];
        };
        setProductions(data.productions ?? []);
      }
      if (jobsRes.ok) {
        const data = (await jobsRes.json()) as { jobs?: WorkflowJobRecord[] };
        setJobs(data.jobs ?? []);
      }
      if (runsRes.ok) {
        const data = (await runsRes.json()) as { runs?: HarnessRunRecord[] };
        setHarnessRuns(data.runs ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  const handleCancelProduction = async (productionId: string) => {
    setCancelingId(productionId);
    try {
      await fetch(`/api/agent/one-click/${encodeURIComponent(productionId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel" }),
      });
      showToast("info", "已发送一键成片任务中断指令（已完成节点与项目已保留）");
      await fetchAllTasks();
    } catch {
      showToast("error", "中断一键成片任务失败");
    } finally {
      setCancelingId(null);
    }
  };

  const handleCancelJob = async (jobId: string, isAttached: boolean) => {
    setCancelingId(jobId);
    try {
      if (isAttached) {
        await cancelActiveProduction();
      } else {
        await fetch(`/api/workflow/jobs/${encodeURIComponent(jobId)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "cancel" }),
        });
        showToast("info", `已中断后台任务 ${jobId}`);
      }
      await fetchAllTasks();
    } catch {
      showToast("error", "中断后台任务失败");
    } finally {
      setCancelingId(null);
    }
  };

  useEffect(() => {
    if (!open) return;
    void fetchAllTasks();
    const timer = setInterval(() => {
      void fetchAllTasks();
    }, 2500);
    return () => clearInterval(timer);
  }, [open, fetchAllTasks]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#11131a] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/20 text-sky-300">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                后台持久化任务监控（刷新不丢状态 · 重进项目自动续接）
              </h2>
              <p className="text-[11px] text-slate-400">
                一键导入成片、工作流 DAG 与 Harness 自治任务统一落盘监控，支持跨项目跳转与随时中断
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void fetchAllTasks()}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
              title="立即刷新任务状态"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {/* Durable One-Click Novel-to-Film Productions (Cross-Project) */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-fuchsia-300">
              <Film className="h-3.5 w-3.5" /> 一键导入成片任务（{productions.length}）
            </div>
            {productions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 py-4 text-center text-[11px] text-slate-500">
                暂无一键导入成片任务，在「新建项目」或「AI 导演」上传小说即可在此全程监控
              </div>
            ) : (
              productions.slice(0, 8).map((prod) => {
                const isRunningProd = prod.status === "running";
                const isCurrentProject = Boolean(
                  prod.projectId && prod.projectId === projectId
                );
                return (
                  <div
                    key={prod.productionId}
                    className={`space-y-2 rounded-xl border p-3.5 ${
                      isRunningProd
                        ? "border-fuchsia-500/45 bg-fuchsia-500/[0.08]"
                        : "border-white/10 bg-white/[0.03]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {isRunningProd ? (
                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-fuchsia-400" />
                          ) : prod.status === "completed" ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                          )}
                          <span className="truncate font-bold text-slate-100">
                            {prod.projectName}
                          </span>
                          <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                            {prod.progress}% · {prod.stage}
                          </span>
                          {isCurrentProject && (
                            <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[9px] font-semibold text-emerald-300">
                              当前项目
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[10px] text-slate-300">
                          {prod.stageMessage}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-400">
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {new Date(prod.updatedAt || prod.createdAt).toLocaleString("zh-CN")}
                          </span>
                          {prod.genre && <span>题材：{prod.genre}</span>}
                          {prod.summary && (
                            <span>
                              {prod.summary.characterCount} 角色 · {prod.summary.totalShots} 镜
                            </span>
                          )}
                          {prod.directorStyleId && (
                            <span className="text-fuchsia-300">
                              风格：{prod.directorStyleId}
                            </span>
                          )}
                          {prod.auditReport && (
                            <span className="font-mono text-emerald-300">
                              终审 {prod.auditReport.score}/100
                            </span>
                          )}
                        </div>
                        {prod.agentTraces && prod.agentTraces.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            {prod.agentTraces.map((tr) => (
                              <span
                                key={tr.agentId}
                                title={`${tr.name}：${tr.summary ?? tr.status}`}
                                className={`rounded px-1.5 py-0.5 text-[9px] font-medium ${
                                  tr.status === "running"
                                    ? "animate-pulse bg-fuchsia-500/30 text-fuchsia-100"
                                    : tr.status === "completed"
                                      ? "bg-emerald-500/20 text-emerald-200"
                                      : tr.status === "skipped"
                                        ? "bg-white/5 text-slate-500 line-through"
                                        : "bg-white/8 text-slate-400"
                                }`}
                              >
                                {tr.name.replace(" Agent", "")}
                              </span>
                            ))}
                          </div>
                        )}
                        {prod.error && (
                          <div className="text-[10px] text-rose-300">{prod.error}</div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {prod.exportedMp4Url && (
                          <a
                            href={prod.exportedMp4Url}
                            download
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/30"
                          >
                            <Download className="h-3 w-3" /> 下载 MP4
                          </a>
                        )}
                        {prod.projectId && !isCurrentProject && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              void loadInitialProject(false, prod.projectId);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/30"
                          >
                            <ExternalLink className="h-3 w-3" /> 切至该项目
                          </button>
                        )}
                        {isRunningProd && (
                          <button
                            type="button"
                            disabled={cancelingId === prod.productionId}
                            onClick={() => void handleCancelProduction(prod.productionId)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/45 bg-rose-600/85 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-500 disabled:opacity-40"
                          >
                            {cancelingId === prod.productionId ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Square className="h-2.5 w-2.5 fill-current" />
                            )}
                            中断
                          </button>
                        )}
                      </div>
                    </div>

                    {isRunningProd && (
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 to-cyan-400 transition-all duration-300"
                          style={{ width: `${Math.max(6, prod.progress)}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Active & Recent Harness Autonomous Runs */}
          {harnessRuns.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
                <Bot className="h-3.5 w-3.5" /> Harness 自治生产任务（{harnessRuns.length}）
              </div>
              {harnessRuns.slice(0, 5).map((run) => {
                const isLive =
                  run.status === "running" ||
                  run.status === "waiting_gate" ||
                  run.status === "paused_budget";
                return (
                  <div
                    key={run.runId}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                      isLive
                        ? "border-amber-500/40 bg-amber-500/[0.07]"
                        : "border-white/10 bg-white/[0.02]"
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        {run.status === "running" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                        ) : run.status === "waiting_gate" ||
                          run.status === "paused_budget" ? (
                          <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                        ) : run.status === "completed" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 text-rose-400" />
                        )}
                        <span className="truncate font-mono font-bold text-slate-100">
                          {run.runId}
                        </span>
                        <span className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-slate-300">
                          {run.deliverables.length}/{run.episodeIds.length} 集 ·{" "}
                          {run.status}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        更新于 {new Date(run.updatedAt).toLocaleString("zh-CN")} · 累计花费 ¥
                        {run.spentCny.toFixed(2)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        setHarnessModalOpen(true);
                      }}
                      className="shrink-0 rounded-lg border border-amber-500/35 bg-amber-500/15 px-3 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30"
                    >
                      {isLive ? "进入实时监控" : "查看详情"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* DAG Workflow Background Jobs */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-sky-300">
              <Activity className="h-3.5 w-3.5" /> 工作流 DAG 后台任务（{jobs.length}）
            </div>
            {jobs.length === 0 ? (
              <div className="py-10 text-center text-slate-500">
                暂无持久化后台任务记录，点击「运行全图」后将自动落盘并实时监控
              </div>
            ) : (
              jobs.map((job) => {
                const isAttached = activeJobId === job.jobId && job.status === "running";
                const doneCount = job.completedNodes ?? job.stats?.executed ?? 0;
                const pct =
                  job.status === "completed"
                    ? 100
                    : job.totalNodes > 0
                      ? Math.min(
                          98,
                          Math.round((doneCount / Math.max(1, job.totalNodes)) * 100)
                        )
                      : job.currentProgress ?? 10;
                return (
                  <div
                    key={job.jobId}
                    className={`space-y-2 rounded-xl border p-3.5 ${
                      job.status === "running"
                        ? "border-violet-500/45 bg-violet-500/[0.08]"
                        : "border-white/10 bg-white/[0.03]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {job.status === "running" ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />
                          ) : job.status === "completed" ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-rose-400" />
                          )}
                          <span className="font-mono font-bold text-slate-100">
                            {job.jobId}
                          </span>
                          <span className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-slate-300">
                            {job.episodeId.toUpperCase()} · {job.mode.toUpperCase()}
                          </span>
                          {isAttached && (
                            <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[9px] font-semibold text-emerald-300">
                              实时监控中
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-400">
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {new Date(job.createdAt).toLocaleString("zh-CN")}
                          </span>
                          {job.status === "running" && (
                            <span className="text-violet-200">
                              {job.activeNodeLabel
                                ? `正在执行：${job.activeNodeLabel}`
                                : "执行中…"}
                              {job.stepInfo ? ` (${job.stepInfo})` : ""} · {doneCount}/
                              {job.totalNodes} 节点
                            </span>
                          )}
                          {job.stats && (
                            <span>
                              新算 {job.stats.executed} / 缓存 {job.stats.cached} / 失败{" "}
                              {job.stats.failed}（{(job.stats.durationMs / 1000).toFixed(1)}s）
                            </span>
                          )}
                        </div>
                        {job.error && (
                          <div className="text-[10px] text-rose-300">{job.error}</div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {job.status === "running" && (
                          <button
                            type="button"
                            disabled={cancelingId === job.jobId}
                            onClick={() => void handleCancelJob(job.jobId, isAttached)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/45 bg-rose-600/85 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-500 disabled:opacity-40"
                          >
                            {cancelingId === job.jobId ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Square className="h-2.5 w-2.5 fill-current" />
                            )}
                            中断
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            void reconnectJob(job.jobId);
                          }}
                          className="shrink-0 rounded-lg border border-sky-500/30 bg-sky-500/15 px-3 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/30"
                        >
                          {job.status === "running"
                            ? isAttached
                              ? "查看画布"
                              : "接管实时监控"
                            : "回放结果到画布"}
                        </button>
                      </div>
                    </div>

                    {job.status === "running" && (
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all duration-300"
                          style={{ width: `${Math.max(8, pct)}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
