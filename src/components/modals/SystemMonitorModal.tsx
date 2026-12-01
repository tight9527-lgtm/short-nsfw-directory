"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Cpu,
  Flame,
  Gauge,
  HardDrive,
  Loader2,
  MemoryStick,
  RefreshCw,
  Server,
  Settings,
  Trash2,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import type { SystemTelemetrySnapshot } from "@/lib/monitor/systemTelemetry";

function Sparkline({
  values,
  color,
  max = 100,
}: {
  values: number[];
  color: string;
  max?: number;
}) {
  const safe = values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0];
  const width = 180;
  const height = 36;
  const pts = safe
    .map((v, idx) => {
      const x = (idx / Math.max(1, safe.length - 1)) * width;
      const clamped = Math.max(0, Math.min(max, v));
      const y = height - (clamped / max) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-9 w-full overflow-visible"
      preserveAspectRatio="none"
    >
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

function formatUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}天 ${h}时 ${m}分`;
  if (h > 0) return `${h}时 ${m}分`;
  return `${m}分钟`;
}

function barColor(pct: number): string {
  if (pct >= 88) return "from-rose-500 to-red-500";
  if (pct >= 70) return "from-amber-400 to-orange-500";
  return "from-emerald-400 to-cyan-400";
}

export function SystemMonitorModal() {
  const open = useStudioStore((s) => s.monitorModalOpen);
  const setOpen = useStudioStore((s) => s.setMonitorModalOpen);
  const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen);
  const runtimeSettings = useStudioStore((s) => s.runtimeSettings);
  const showToast = useStudioStore((s) => s.showToast);

  const [snapshot, setSnapshot] = useState<SystemTelemetrySnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [freeingVram, setFreeingVram] = useState(false);
  const [intervalMs, setIntervalMs] = useState<number>(2000);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [ramHistory, setRamHistory] = useState<number[]>([]);
  const [gpuHistory, setGpuHistory] = useState<number[]>([]);
  const [vramHistory, setVramHistory] = useState<number[]>([]);

  const comfyUrl = runtimeSettings.comfyui.serverUrl || "http://127.0.0.1:8188";
  const comfyEnabled = runtimeSettings.comfyui.enabled;

  const fetchSnapshot = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        comfyUrl,
        comfyEnabled: String(comfyEnabled),
      });
      const res = await fetch(`/api/monitor/system?${qs.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as SystemTelemetrySnapshot;
      setSnapshot(data);
      setCpuHistory((prev) => [...prev.slice(-29), data.host.cpu.usagePercent]);
      setRamHistory((prev) => [...prev.slice(-29), data.host.memory.usedPercent]);
      const primaryGpu = data.host.gpus[0];
      if (primaryGpu) {
        if (primaryGpu.utilizationPercent !== null) {
          setGpuHistory((prev) => [
            ...prev.slice(-29),
            primaryGpu.utilizationPercent!,
          ]);
        }
        setVramHistory((prev) => [
          ...prev.slice(-29),
          primaryGpu.vramUsedPercent,
        ]);
      }
    } catch {
      // ignore transient poll failure
    } finally {
      setLoading(false);
    }
  }, [comfyUrl, comfyEnabled]);

  useEffect(() => {
    if (!open) return;
    void fetchSnapshot();
    if (intervalMs <= 0) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchSnapshot();
      }
    }, intervalMs);
    return () => clearInterval(timer);
  }, [open, intervalMs, fetchSnapshot]);

  const handleFreeVram = async () => {
    setFreeingVram(true);
    try {
      const res = await fetch("/api/monitor/system", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "free_comfy_vram",
          comfyUrl,
          comfyEnabled,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        snapshot?: SystemTelemetrySnapshot;
      };
      if (data.snapshot) setSnapshot(data.snapshot);
      showToast(
        data.ok ? "success" : "error",
        data.message || (data.ok ? "显存已释放" : "释放失败")
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "调用 ComfyUI /free 失败"
      );
    } finally {
      setFreeingVram(false);
    }
  };

  if (!open) return null;

  const comfy = snapshot?.comfyui;
  const host = snapshot?.host;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0f121a] shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-500/25 to-emerald-500/25 text-cyan-300">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                ComfyUI 服务与硬件资源实时监控
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  {intervalMs > 0 ? `${intervalMs / 1000}s 实时采集中` : "已暂停"}
                </span>
              </h2>
              <p className="font-mono text-[10px] text-slate-400">
                {host
                  ? `主机 ${host.hostname} · ${host.platform} (${host.arch}) · 已运行 ${formatUptime(host.uptimeSec)}`
                  : "正在采集本机 CPU / 内存 / GPU 与 ComfyUI 实时遥测…"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={intervalMs}
              onChange={(e) => setIntervalMs(Number(e.target.value))}
              className="rounded-lg border border-white/12 bg-black/60 px-2 py-1 text-[11px] text-slate-200 outline-none"
            >
              <option value={2000}>每 2 秒刷新</option>
              <option value={5000}>每 5 秒刷新</option>
              <option value={0}>暂停自动刷新</option>
            </select>
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchSnapshot()}
              className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/10 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${loading ? "animate-spin" : ""}`}
              />
              立即刷新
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

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* 1. ComfyUI Service Status Card */}
          <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                    comfy?.status === "online"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-rose-500/15 text-rose-300"
                  }`}
                >
                  {comfy?.status === "online" ? (
                    <Wifi className="h-4 w-4" />
                  ) : (
                    <WifiOff className="h-4 w-4" />
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <span>ComfyUI 推理服务状态</span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        comfy?.status === "online"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : comfy?.status === "unconfigured"
                            ? "bg-slate-600/40 text-slate-300"
                            : "bg-rose-500/20 text-rose-300"
                      }`}
                    >
                      {comfy?.status === "online"
                        ? `● 在线 (${comfy.latencyMs ?? 0}ms)`
                        : comfy?.status === "unconfigured"
                          ? "○ 未配置"
                          : "● 离线 / 未启动"}
                    </span>
                    <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      {runtimeSettings.mode.toUpperCase()} 模式
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                    Endpoint: {comfy?.serverUrl || comfyUrl}
                    {comfy?.comfyVersion ? ` · ComfyUI ${comfy.comfyVersion}` : ""}
                    {comfy?.pytorchVersion ? ` · PyTorch ${comfy.pytorchVersion}` : ""}
                    {comfy?.pythonVersion ? ` · Python ${comfy.pythonVersion}` : ""}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={freeingVram || comfy?.status !== "online"}
                  onClick={() => void handleFreeVram()}
                  title="向 ComfyUI 发送 POST /free 卸载缓存模型并回收显存"
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                >
                  {freeingVram ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Trash2 className="h-3 w-3" />
                  )}
                  释放 ComfyUI 显存
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setSettingsOpen(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.05] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-white/10"
                >
                  <Settings className="h-3 w-3" /> 引擎配置
                </button>
              </div>
            </div>

            {comfy?.status === "online" ? (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-white/8 bg-black/40 p-2.5">
                  <div className="text-[10px] text-slate-400">任务队列深度</div>
                  <div className="mt-1 flex items-baseline gap-2 font-mono">
                    <span className="text-lg font-bold text-cyan-300">
                      {comfy.queue.running}
                    </span>
                    <span className="text-[10px] text-slate-400">运行中</span>
                    <span className="text-lg font-bold text-amber-300">
                      {comfy.queue.pending}
                    </span>
                    <span className="text-[10px] text-slate-400">排队中</span>
                  </div>
                </div>
                <div className="rounded-lg border border-white/8 bg-black/40 p-2.5">
                  <div className="text-[10px] text-slate-400">网络 RTT 延迟</div>
                  <div className="mt-1 font-mono text-lg font-bold text-emerald-300">
                    {comfy.latencyMs ?? 0} ms
                  </div>
                </div>
                <div className="rounded-lg border border-white/8 bg-black/40 p-2.5">
                  <div className="text-[10px] text-slate-400">ComfyUI 推理设备</div>
                  <div className="mt-1 truncate font-mono text-[11px] font-semibold text-white">
                    {comfy.devices[0]
                      ? `${comfy.devices[0].name} (${comfy.devices[0].vramUsedMb}/${comfy.devices[0].vramTotalMb} MB)`
                      : "已在线"}
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-3 rounded-lg border border-rose-500/25 bg-rose-500/8 px-3 py-2 text-[11px] text-rose-200">
                <span className="font-semibold">探测说明：</span>
                {comfy?.error ?? "等待探测 ComfyUI /system_stats…"}（当前在
                Sandbox 模式下无需 ComfyUI 即可跑通完整短剧流程；启动本地
                ComfyUI 默认端口 `8188` 或在「引擎配置」填入 RunPod/云端地址后将自动切绿并显示队列与显存。）
              </div>
            )}
          </div>

          {/* 2. Host GPU Telemetry Cards (nvidia-smi / ComfyUI) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                <Gauge className="h-4 w-4 text-fuchsia-400" />
                GPU 算力与显存监控
                {host?.gpus[0]?.source && (
                  <span className="rounded bg-fuchsia-500/15 px-1.5 py-0.5 font-mono text-[9px] text-fuchsia-300">
                    数据源: {host.gpus[0].source}
                  </span>
                )}
              </h3>
            </div>

            {host && host.gpus.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {host.gpus.map((gpu) => (
                  <div
                    key={gpu.index}
                    className="space-y-3 rounded-xl border border-fuchsia-500/25 bg-gradient-to-br from-fuchsia-500/[0.06] to-violet-500/[0.03] p-4 md:col-span-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-fuchsia-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-fuchsia-200">
                          GPU #{gpu.index}
                        </span>
                        <span className="text-xs font-bold text-white">
                          {gpu.name}
                        </span>
                        {gpu.driverVersion && (
                          <span className="font-mono text-[10px] text-slate-400">
                            Driver {gpu.driverVersion}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 font-mono text-[11px]">
                        {gpu.temperatureC !== null && (
                          <span className="inline-flex items-center gap-1 text-amber-300">
                            <Flame className="h-3.5 w-3.5" />
                            {gpu.temperatureC}°C
                          </span>
                        )}
                        {gpu.powerDrawW !== null && (
                          <span className="inline-flex items-center gap-1 text-cyan-300">
                            <Zap className="h-3.5 w-3.5" />
                            {gpu.powerDrawW}W
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {/* GPU Core Utilization */}
                      <div className="rounded-lg border border-white/8 bg-black/45 p-3">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">GPU 核心利用率</span>
                          <span className="font-mono text-sm font-bold text-fuchsia-300">
                            {gpu.utilizationPercent !== null
                              ? `${gpu.utilizationPercent}%`
                              : "N/A"}
                          </span>
                        </div>
                        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className={`h-full rounded-full bg-gradient-to-r transition-all duration-300 ${barColor(gpu.utilizationPercent ?? 0)}`}
                            style={{
                              width: `${Math.min(100, gpu.utilizationPercent ?? 0)}%`,
                            }}
                          />
                        </div>
                        {gpuHistory.length > 0 && (
                          <div className="mt-2">
                            <Sparkline values={gpuHistory} color="#E879F9" />
                          </div>
                        )}
                      </div>

                      {/* GPU VRAM Usage */}
                      <div className="rounded-lg border border-white/8 bg-black/45 p-3">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">显存占用 (VRAM)</span>
                          <span className="font-mono text-sm font-bold text-cyan-300">
                            {gpu.vramUsedMb} / {gpu.vramTotalMb} MB (
                            {gpu.vramUsedPercent}%)
                          </span>
                        </div>
                        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className={`h-full rounded-full bg-gradient-to-r transition-all duration-300 ${barColor(gpu.vramUsedPercent)}`}
                            style={{
                              width: `${Math.min(100, gpu.vramUsedPercent)}%`,
                            }}
                          />
                        </div>
                        {vramHistory.length > 0 && (
                          <div className="mt-2">
                            <Sparkline values={vramHistory} color="#22D3EE" />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4 text-xs text-slate-400">
                {host?.gpuError || "暂未检测到本机 GPU（接入在线 ComfyUI 后将自动展示远端 CUDA 显卡显存）"}
              </div>
            )}
          </div>

          {/* 3. Host CPU & System Memory Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* CPU Card */}
            <div className="space-y-3 rounded-xl border border-cyan-500/25 bg-white/[0.03] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-cyan-400" />
                  <span className="text-xs font-bold text-white">
                    CPU 处理器负载
                  </span>
                </div>
                <span className="font-mono text-base font-bold text-cyan-300">
                  {host ? `${host.cpu.usagePercent}%` : "—"}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full bg-gradient-to-r transition-all duration-300 ${barColor(host?.cpu.usagePercent ?? 0)}`}
                  style={{
                    width: `${Math.min(100, host?.cpu.usagePercent ?? 0)}%`,
                  }}
                />
              </div>
              <Sparkline values={cpuHistory} color="#38BDF8" />
              <div className="space-y-1 font-mono text-[10px] text-slate-400">
                <div className="truncate" title={host?.cpu.model}>
                  型号: {host?.cpu.model ?? "—"}
                </div>
                <div>逻辑核心数: {host?.cpu.cores ?? "—"} 核</div>
              </div>
            </div>

            {/* RAM Card */}
            <div className="space-y-3 rounded-xl border border-emerald-500/25 bg-white/[0.03] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MemoryStick className="h-4 w-4 text-emerald-400" />
                  <span className="text-xs font-bold text-white">
                    系统内存与进程占用
                  </span>
                </div>
                <span className="font-mono text-base font-bold text-emerald-300">
                  {host ? `${host.memory.usedPercent}%` : "—"}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full bg-gradient-to-r transition-all duration-300 ${barColor(host?.memory.usedPercent ?? 0)}`}
                  style={{
                    width: `${Math.min(100, host?.memory.usedPercent ?? 0)}%`,
                  }}
                />
              </div>
              <Sparkline values={ramHistory} color="#34D399" />
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px] text-slate-400">
                <div>
                  系统已用:{" "}
                  <span className="text-slate-200">
                    {host
                      ? `${host.memory.usedGb} / ${host.memory.totalGb} GB`
                      : "—"}
                  </span>
                </div>
                <div>
                  系统可用:{" "}
                  <span className="text-emerald-300">
                    {host ? `${host.memory.freeGb} GB` : "—"}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <Server className="h-3 w-3 text-violet-400" />
                  Node RSS: {host ? `${host.memory.nodeRssMb} MB` : "—"}
                </div>
                <div className="flex items-center gap-1">
                  <HardDrive className="h-3 w-3 text-sky-400" />
                  Heap: {host ? `${host.memory.nodeHeapUsedMb} MB` : "—"}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
