"use client";

import React, { useEffect, useMemo, useState } from "react";
import { BarChart3, Clock, Cpu, DollarSign, HardDrive, Trash2, X, Zap } from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import { computeWorkflowCostReport } from "@/lib/engine/cost";

export function CostDashboardModal() {
  const open = useStudioStore((s) => s.costModalOpen);
  const setOpen = useStudioStore((s) => s.setCostModalOpen);
  const nodes = useStudioStore((s) => s.nodes);
  const runtimeSettings = useStudioStore((s) => s.runtimeSettings);
  const showToast = useStudioStore((s) => s.showToast);

  const [diskInfo, setDiskInfo] = useState<{
    cacheEntries: number;
    mediaFiles: number;
    totalSizeMb: number;
  } | null>(null);
  const [clearing, setClearing] = useState(false);

  const report = useMemo(() => computeWorkflowCostReport(nodes), [nodes]);

  const refreshDisk = async () => {
    try {
      const res = await fetch("/api/cache");
      if (res.ok) {
        setDiskInfo(await res.json());
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (open) {
      void refreshDisk();
    }
  }, [open]);

  if (!open) return null;

  const maxMs = Math.max(
    1,
    ...report.nodeTimings.map((t) => t.executionMs)
  );
  const totalSavedPct =
    report.runpodDirtyUsd + report.runpodCachedSavedUsd > 0
      ? Math.round(
          (report.runpodCachedSavedUsd /
            (report.runpodDirtyUsd + report.runpodCachedSavedUsd)) *
            100
        )
      : 0;

  const handleClearCache = async () => {
    setClearing(true);
    try {
      const res = await fetch("/api/cache", { method: "DELETE" });
      if (res.ok) {
        showToast("success", "已清空本地 SHA-256 节点缓存索引");
        await refreshDisk();
      }
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#11131a] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300">
              <BarChart3 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                单集算力成本精算（LightCC 光算云 / RunPod）& 节点耗时火焰图
              </h2>
              <p className="text-[11px] text-slate-400">
                实时对比 LightCC 按秒计费（¥2.2/h）、RunPod 4090（$0.44/h）与商业视频 API 成本及缓存省钱率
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

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {/* Top KPI Grid */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
              <div className="flex items-center gap-1 text-[10px] text-amber-300">
                <DollarSign className="h-3 w-3" />
                LightCC 光算云 (4090)
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-amber-200">
                ¥{report.lightccDirtyCny.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-400">
                全20步约 ¥{report.lightccIfAll20StepCny.toFixed(2)}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="flex items-center gap-1 text-[10px] text-slate-400">
                <DollarSign className="h-3 w-3 text-emerald-400" />
                RunPod 4090 待算
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-emerald-300">
                {runtimeSettings.mode === "sandbox"
                  ? "$0.00"
                  : `$${report.runpodDirtyUsd.toFixed(3)}`}
              </div>
              <div className="text-[10px] text-slate-500">
                {runtimeSettings.mode === "sandbox"
                  ? `Live 预估 $${report.runpodDirtyUsd.toFixed(3)}`
                  : `约 ${report.estimatedGpuSeconds}s GPU 时长`}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="flex items-center gap-1 text-[10px] text-slate-400">
                <Zap className="h-3 w-3 text-cyan-400" />
                SHA-256 缓存节省
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-cyan-300">
                {totalSavedPct}%
              </div>
              <div className="text-[10px] text-slate-500">
                已复用 {report.cachedNodes}/{report.totalNodes} 节点
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="flex items-center gap-1 text-[10px] text-slate-400">
                <Clock className="h-3 w-3 text-rose-400" />
                商业云 API 基准
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-rose-300">
                ${report.commercialApiDirtyUsd.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-500">
                Lightning {report.lightningCount}/{report.videoShotsTotal} 镜
              </div>
            </div>
          </div>

          {/* Local Cache Storage Bar */}
          {diskInfo && (
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5">
              <div className="flex items-center gap-2 text-[11px] text-slate-300">
                <HardDrive className="h-4 w-4 text-violet-400" />
                <span>
                  本地缓存索引 <strong>{diskInfo.cacheEntries}</strong> 条 · 生成媒体文件{" "}
                  <strong>{diskInfo.mediaFiles}</strong> 个 · 占用{" "}
                  <strong className="font-mono">{diskInfo.totalSizeMb} MB</strong>
                </span>
              </div>
              <button
                type="button"
                disabled={clearing || diskInfo.cacheEntries === 0}
                onClick={() => void handleClearCache()}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-40"
              >
                <Trash2 className="h-3 w-3" />
                {clearing ? "清理中…" : "清空缓存索引"}
              </button>
            </div>
          )}

          {/* Node Execution Latency Flame Bars */}
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-bold text-slate-200">
                <Cpu className="h-3.5 w-3.5 text-violet-400" />
                最近一次 DAG 节点真实耗时分布
              </span>
              <span className="text-[10px] text-slate-400">
                缓存命中节点耗时 0ms
              </span>
            </div>
            {report.nodeTimings.length === 0 ? (
              <div className="py-6 text-center text-slate-500">
                请先点击顶部「运行全图」以采集真实节点耗时指标
              </div>
            ) : (
              <div className="space-y-2">
                {report.nodeTimings.map((item) => {
                  const pct =
                    item.executionMs === 0
                      ? 2
                      : Math.max(4, Math.round((item.executionMs / maxMs) * 100));
                  return (
                    <div key={item.nodeId} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="truncate text-slate-200">
                          {item.label}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {item.status === "cached"
                            ? "0ms ⚡ 缓存"
                            : `${item.executionMs}ms`}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800/80">
                        <div
                          className={`h-full rounded-full ${
                            item.status === "cached"
                              ? "bg-emerald-400"
                              : item.type === "i2v"
                                ? "bg-gradient-to-r from-rose-500 to-fuchsia-500"
                                : "bg-gradient-to-r from-violet-500 to-cyan-400"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
