"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Code2,
  Cpu,
  Loader2,
  Mic,
  Plug,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import type { RuntimeSettings } from "@/types/workflow";
import {
  FLUX_T2I_COMFY_TEMPLATE,
  LATENTSYNC_LIPSYNC_COMFY_TEMPLATE,
  LTX2_I2V_COMFY_TEMPLATE,
  RIFE_UPSCALE_COMFY_TEMPLATE,
  SDXL_T2I_COMFY_TEMPLATE,
  WAN22_I2V_COMFY_TEMPLATE,
} from "@/lib/engine/adapters/comfyui-templates";
import type { ComfyCapabilityReport } from "@/lib/engine/adapters/comfyui";

const CATEGORY_LABELS: Record<string, string> = {
  t2i: "T2I 关键帧",
  i2v: "I2V 视频",
  tts: "神经配音",
  lipsync: "对口型",
  upscale: "超分补帧",
  nodes: "核心节点",
};

export function SettingsModal() {
  const open = useStudioStore((s) => s.settingsOpen);
  const setOpen = useStudioStore((s) => s.setSettingsOpen);
  const settings = useStudioStore((s) => s.runtimeSettings);
  const updateSettings = useStudioStore((s) => s.updateRuntimeSettings);
  const showToast = useStudioStore((s) => s.showToast);

  const [draft, setDraft] = useState<RuntimeSettings>(settings);
  const [probeMsg, setProbeMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"providers" | "templates">("providers");
  const [comfyAudit, setComfyAudit] = useState<ComfyCapabilityReport | null>(null);
  const [auditingComfy, setAuditingComfy] = useState(false);

  const runComfyInventoryAudit = useCallback(async (url: string) => {
    const target = (url || "http://127.0.0.1:8188").trim();
    if (!target) return null;
    setAuditingComfy(true);
    try {
      const res = await fetch(
        `/api/comfyui/inventory?serverUrl=${encodeURIComponent(target)}`,
        { cache: "no-store" }
      );
      const data = (await res.json()) as ComfyCapabilityReport;
      setComfyAudit(data);
      return data;
    } catch {
      setComfyAudit(null);
      return null;
    } finally {
      setAuditingComfy(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setProbeMsg(null);
      void runComfyInventoryAudit(settings.comfyui.serverUrl);
    }
  }, [open, settings, runComfyInventoryAudit]);

  if (!open) return null;

  const testConnection = async (target: "comfyui" | "llm" | "webhook") => {
    setProbeMsg("正在检测连通性…");
    if (target === "comfyui") {
      const report = await runComfyInventoryAudit(draft.comfyui.serverUrl);
      if (report?.online) {
        setProbeMsg(
          `✅ ComfyUI ${report.comfyVersion ?? ""} 已连通 (${report.latencyMs}ms) · ${report.gpuName ?? "GPU"} · 项目依赖模型 ${report.readyCount}/${report.totalCount} 就绪`
        );
      } else {
        setProbeMsg(`❌ ${report?.error ?? "ComfyUI 探测失败"}`);
      }
      return;
    }

    try {
      const res = await fetch("/api/settings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target,
          url:
            target === "webhook"
              ? draft.resilience?.webhookUrl ?? ""
              : draft.llm.baseUrl,
          apiKey: target === "llm" ? draft.llm.apiKey : undefined,
        }),
      });
      const data = (await res.json()) as { ok: boolean; message: string };
      setProbeMsg(`${data.ok ? "✅" : "❌"} ${data.message}`);
    } catch {
      setProbeMsg("❌ 探测请求失败");
    }
  };

  const handleOneClickConnectLiveComfy = async () => {
    const tunnelUrl = draft.comfyui.serverUrl.trim() || "http://127.0.0.1:8188";
    const nextDraft: RuntimeSettings = {
      ...draft,
      mode: "live",
      comfyui: {
        ...draft.comfyui,
        serverUrl: tunnelUrl,
        enabled: true,
      },
      tts: {
        ...draft.tts,
        enabled: true,
        provider: "comfy-qwen3-tts",
      },
    };
    setDraft(nextDraft);
    const report = await runComfyInventoryAudit(tunnelUrl);
    if (report?.online) {
      updateSettings(nextDraft);
      setProbeMsg(
        `✅ 已启用 Live ComfyUI + Qwen3-TTS 神经情绪配音 (${report.gpuName ?? "RTX GPU"} · ${report.readyCount}/${report.totalCount} 项模型就绪)`
      );
      showToast(
        "success",
        `已连接 ComfyUI 并启用 Live 引擎 + Qwen3-TTS 情感配音（${report.readyCount}/${report.totalCount} 就绪）`
      );
    } else {
      setProbeMsg(
        `❌ 无法连接 ${tunnelUrl}：请先运行 scripts/start_tunnel_comfyui.ps1 启动隧道`
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#11131a] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2">
            <Plug className="h-4 w-4 text-violet-400" />
            <h2 className="text-sm font-bold text-white">
              执行引擎、ComfyUI 全模型校验与自定义模板
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="flex gap-2 border-b border-white/8 bg-white/[0.02] px-5 py-2">
          <button
            type="button"
            onClick={() => setActiveTab("providers")}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              activeTab === "providers"
                ? "bg-violet-600 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            双模引擎与 ComfyUI 模型就绪矩阵
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("templates")}
            className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              activeTab === "templates"
                ? "bg-cyan-600 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Code2 className="h-3.5 w-3.5" /> 自定义 ComfyUI JSON 模板（全 4 管线）
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {activeTab === "providers" ? (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setDraft({ ...draft, mode: "sandbox" })}
                  className={`rounded-xl border p-3 text-left transition ${
                    draft.mode === "sandbox"
                      ? "border-violet-500 bg-violet-500/15"
                      : "border-white/10 bg-white/[0.02] hover:border-white/25"
                  }`}
                >
                  <div className="font-bold text-white">Sandbox 高仿真沙盒</div>
                  <div className="mt-1 text-[11px] text-slate-400">
                    零密钥开箱即用，本机 FFmpeg 合成真实可播 MP4、尾帧抽取与 WAV 音轨
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setDraft({ ...draft, mode: "live" })}
                  className={`rounded-xl border p-3 text-left transition ${
                    draft.mode === "live"
                      ? "border-emerald-500 bg-emerald-500/15"
                      : "border-white/10 bg-white/[0.02] hover:border-white/25"
                  }`}
                >
                  <div className="font-bold text-white">Live 真实模型引擎</div>
                  <div className="mt-1 text-[11px] text-slate-400">
                    直连 ComfyUI（Flux / SDXL / Wan2.2 / LTX-2 / LatentSync / RIFE+4x）、LLM 与 TTS
                  </div>
                </button>
              </div>

              {/* ComfyUI + 13-Point Project Model Matrix */}
              <div className="space-y-3 rounded-xl border border-cyan-500/30 bg-cyan-500/[0.04] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 font-semibold text-cyan-100">
                    <input
                      type="checkbox"
                      checked={draft.comfyui.enabled}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          comfyui: { ...draft.comfyui, enabled: e.target.checked },
                        })
                      }
                    />
                    <Cpu className="h-3.5 w-3.5 text-cyan-400" />
                    启用 ComfyUI 全管线桥接（T2I + I2V + LipSync + Upscale）
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={auditingComfy}
                      onClick={() => void testConnection("comfyui")}
                      className="inline-flex items-center gap-1 rounded bg-white/10 px-2 py-1 text-[10px] text-slate-200 hover:bg-white/20 disabled:opacity-50"
                    >
                      {auditingComfy ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3 w-3" />
                      )}
                      校验 14 项模型
                    </button>
                    <button
                      type="button"
                      disabled={auditingComfy}
                      onClick={() => void handleOneClickConnectLiveComfy()}
                      className="inline-flex items-center gap-1 rounded bg-emerald-600/80 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3" />
                      一键连隧道并启用 Live
                    </button>
                  </div>
                </div>

                <input
                  value={draft.comfyui.serverUrl}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      comfyui: { ...draft.comfyui, serverUrl: e.target.value },
                    })
                  }
                  placeholder="ComfyUI 地址，如 http://127.0.0.1:8188（LightCC RTX 5090 隧道）"
                  className="w-full rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 font-mono text-[11px] text-white"
                />

                {/* Live 13-Point Readiness Matrix */}
                {comfyAudit && (
                  <div className="space-y-2 rounded-lg border border-white/10 bg-black/45 p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            comfyAudit.online
                              ? comfyAudit.allReady
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-amber-500/20 text-amber-300"
                              : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          {comfyAudit.online
                            ? comfyAudit.allReady
                              ? `全部就绪 ${comfyAudit.readyCount}/${comfyAudit.totalCount}`
                              : `部分就绪 ${comfyAudit.readyCount}/${comfyAudit.totalCount}`
                            : "服务离线"}
                        </span>
                        {comfyAudit.online && (
                          <span className="font-mono text-[10px] text-slate-300">
                            {comfyAudit.comfyVersion ? `ComfyUI v${comfyAudit.comfyVersion}` : ""}
                            {comfyAudit.gpuName ? ` · ${comfyAudit.gpuName}` : ""}
                            {comfyAudit.vramTotalGb
                              ? ` (${comfyAudit.vramFreeGb ?? "?"}/${comfyAudit.vramTotalGb} GB VRAM)`
                              : ""}
                          </span>
                        )}
                      </div>
                      {comfyAudit.online && (
                        <span className="font-mono text-[10px] text-cyan-300/90">
                          CKPT {comfyAudit.inventory.ckpts.length} · UNET{" "}
                          {comfyAudit.inventory.unets.length} · LoRA{" "}
                          {comfyAudit.inventory.loras.length}
                        </span>
                      )}
                    </div>

                    {comfyAudit.online && comfyAudit.checks.length > 0 ? (
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        {comfyAudit.checks.map((chk) => (
                          <div
                            key={chk.id}
                            title={`${chk.requiredFor}\n目标：${chk.expectedValue ?? chk.nodeType}\n命中：${chk.matchedValue ?? "未安装"}`}
                            className={`flex items-start gap-1.5 rounded-md border px-2 py-1.5 text-[10px] ${
                              chk.installed
                                ? "border-emerald-500/25 bg-emerald-500/[0.07] text-emerald-100"
                                : "border-rose-500/30 bg-rose-500/[0.08] text-rose-200"
                            }`}
                          >
                            {chk.installed ? (
                              <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" />
                            ) : (
                              <XCircle className="mt-0.5 h-3 w-3 shrink-0 text-rose-400" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1">
                                <span className="truncate font-semibold">
                                  {chk.label}
                                </span>
                              </div>
                              <div className="truncate font-mono text-[9px] text-slate-400">
                                {CATEGORY_LABELS[chk.category] ?? chk.category} ·{" "}
                                {chk.matchedValue
                                  ? chk.matchedValue.split("/").pop()
                                  : "缺失"}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[10px] text-rose-300">
                        {comfyAudit.error ?? "ComfyUI 服务不可达"}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* LLM */}
              <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    OpenAI 兼容 LLM（剧本拆解 & Agent）
                  </span>
                  <button
                    type="button"
                    onClick={() => void testConnection("llm")}
                    className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-white/20"
                  >
                    测试连接
                  </button>
                </div>
                <input
                  value={draft.llm.baseUrl}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      llm: { ...draft.llm, baseUrl: e.target.value },
                    })
                  }
                  placeholder="Base URL，如 https://api.deepseek.com/v1"
                  className="w-full rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 font-mono text-[11px] text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="password"
                    value={draft.llm.apiKey}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        llm: { ...draft.llm, apiKey: e.target.value },
                      })
                    }
                    placeholder="API Key（仅存本地浏览器）"
                    className="w-full rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 font-mono text-[11px] text-white"
                  />
                  <input
                    value={draft.llm.model}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        llm: { ...draft.llm, model: e.target.value },
                      })
                    }
                    placeholder="Model 名称，如 deepseek-chat"
                    className="w-full rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 font-mono text-[11px] text-white"
                  />
                </div>
              </div>

              {/* Cloud Commercial Video API (Ark Seedance / Kling) */}
              <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                <label className="flex items-center gap-2 font-semibold text-slate-200">
                  <input
                    type="checkbox"
                    checked={draft.cloudVideo.enabled}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        cloudVideo: {
                          ...draft.cloudVideo,
                          enabled: e.target.checked,
                        },
                      })
                    }
                  />
                  启用商业云视频 API（火山方舟 Seedance / 可灵 Kling / 聚合网关）
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={draft.cloudVideo.provider}
                    onChange={(e) => {
                      const p = e.target.value as RuntimeSettings["cloudVideo"]["provider"];
                      setDraft({
                        ...draft,
                        cloudVideo: {
                          ...draft.cloudVideo,
                          provider: p,
                          baseUrl:
                            p === "ark-seedance"
                              ? "https://ark.cn-beijing.volces.com/api/v3"
                              : p === "kling"
                                ? "https://api.klingai.com"
                                : draft.cloudVideo.baseUrl,
                          model:
                            p === "ark-seedance"
                              ? "doubao-seedance-1-0-pro-250528"
                              : p === "kling"
                                ? "kling-v2-master"
                                : "video-gen-v1",
                        },
                      });
                    }}
                    className="rounded-lg border border-white/10 bg-black/60 px-2 py-1.5 text-[11px] text-white"
                  >
                    <option value="ark-seedance">火山方舟 Seedance</option>
                    <option value="kling">快手可灵 Kling</option>
                    <option value="generic">通用视频聚合网关</option>
                  </select>
                  <input
                    value={draft.cloudVideo.baseUrl}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        cloudVideo: { ...draft.cloudVideo, baseUrl: e.target.value },
                      })
                    }
                    placeholder="API Base URL"
                    className="col-span-2 rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 font-mono text-[11px] text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="password"
                    value={draft.cloudVideo.apiKey}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        cloudVideo: { ...draft.cloudVideo, apiKey: e.target.value },
                      })
                    }
                    placeholder="API Key / ARK_API_KEY"
                    className="rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 font-mono text-[11px] text-white"
                  />
                  <input
                    value={draft.cloudVideo.model}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        cloudVideo: { ...draft.cloudVideo, model: e.target.value },
                      })
                    }
                    placeholder="Model ID / Endpoint ID"
                    className="rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 font-mono text-[11px] text-white"
                  />
                </div>
              </div>

              {/* Live TTS */}
              <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                <label className="flex items-center gap-2 font-semibold text-slate-200">
                  <input
                    type="checkbox"
                    checked={draft.tts.enabled}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        tts: { ...draft.tts, enabled: e.target.checked },
                      })
                    }
                  />
                  <Mic className="h-3.5 w-3.5 text-cyan-400" />
                  启用高阶神经配音引擎（默认已内置本机中文真实人声配音，无需密钥）
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={draft.tts.provider}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        tts: {
                          ...draft.tts,
                          provider: e.target.value as RuntimeSettings["tts"]["provider"],
                        },
                      })
                    }
                    className="rounded-lg border border-white/10 bg-black/60 px-2 py-1.5 text-[11px] text-white"
                  >
                    <option value="local-speech">本机真实中文配音（默认免费）</option>
                    <option value="comfy-qwen3-tts">ComfyUI Qwen3-TTS 1.7B（RTX GPU）</option>
                    <option value="openai-tts">OpenAI TTS 兼容</option>
                    <option value="cosyvoice">CosyVoice 自托管</option>
                    <option value="fish-speech">Fish Speech 自托管</option>
                  </select>
                  <input
                    value={draft.tts.baseUrl}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        tts: { ...draft.tts, baseUrl: e.target.value },
                      })
                    }
                    placeholder={
                      draft.tts.provider === "comfy-qwen3-tts"
                        ? "自动复用上方 ComfyUI 地址（无需另填）"
                        : draft.tts.provider === "local-speech"
                          ? "本机离线真实人声（无需 Base URL）"
                          : "TTS Base URL"
                    }
                    className="col-span-2 rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 font-mono text-[11px] text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="password"
                    value={draft.tts.apiKey}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        tts: { ...draft.tts, apiKey: e.target.value },
                      })
                    }
                    placeholder="TTS API Key（本机 / ComfyUI 无需填写）"
                    className="rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 font-mono text-[11px] text-white"
                  />
                  <input
                    value={draft.tts.voice}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        tts: { ...draft.tts, voice: e.target.value },
                      })
                    }
                    placeholder="默认音色（Qwen3: Uncle_fu / Vivian / Serena / Eric）"
                    className="rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 font-mono text-[11px] text-white"
                  />
                </div>
              </div>

              {/* Resilience & Webhook */}
              <div className="space-y-2 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-200">
                    算力韧性（单卡 GPU 限流 + 主备降级）与 Webhook 门禁告警
                  </span>
                  <button
                    type="button"
                    onClick={() => void testConnection("webhook")}
                    className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-emerald-200 hover:bg-white/20"
                  >
                    测试 Webhook
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">
                      ComfyUI 单卡最大并发任务数（防 OOM）
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={4}
                      value={draft.resilience?.comfyMaxConcurrency ?? 1}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          resilience: {
                            comfyMaxConcurrency: Math.max(
                              1,
                              Math.min(4, Number(e.target.value) || 1)
                            ),
                            enableFallbackChain:
                              draft.resilience?.enableFallbackChain ?? true,
                            webhookUrl: draft.resilience?.webhookUrl ?? "",
                          },
                        })
                      }
                      className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 font-mono text-[11px] text-white"
                    />
                  </div>
                  <label className="mt-4 flex items-center gap-2 text-[11px] text-slate-200">
                    <input
                      type="checkbox"
                      checked={draft.resilience?.enableFallbackChain ?? true}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          resilience: {
                            comfyMaxConcurrency:
                              draft.resilience?.comfyMaxConcurrency ?? 1,
                            enableFallbackChain: e.target.checked,
                            webhookUrl: draft.resilience?.webhookUrl ?? "",
                          },
                        })
                      }
                    />
                    主引擎失败自动降级（ComfyUI → 云视频 → Sandbox）
                  </label>
                </div>
                <input
                  value={draft.resilience?.webhookUrl ?? ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      resilience: {
                        comfyMaxConcurrency:
                          draft.resilience?.comfyMaxConcurrency ?? 1,
                        enableFallbackChain:
                          draft.resilience?.enableFallbackChain ?? true,
                        webhookUrl: e.target.value,
                      },
                    })
                  }
                  placeholder="飞书 / 钉钉 / Slack / 自定义 Webhook URL（HITL 门禁与预算熔断自动推送）"
                  className="w-full rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 font-mono text-[11px] text-white"
                />
              </div>

              {probeMsg && (
                <div className="rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-[11px] text-slate-200">
                  {probeMsg}
                </div>
              )}

              <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-2.5 text-[10px] text-amber-200/90">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  服务端已内置强制合规护栏（严禁未成年人及非自愿真人换脸内容），双模通道均默认执行纯虚拟角色安全校验。
                </span>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/5 p-2.5 text-[11px] text-cyan-200">
                可在此覆盖内置的 4 类 ComfyUI `workflow_api.json` 模板。支持占位符：
                <code className="mx-1 text-amber-300">{`{{PROMPT}}`}</code>
                <code className="mx-1 text-amber-300">{`{{SEED}}`}</code>
                <code className="mx-1 text-amber-300">{`{{LORA_NAME}}`}</code>
                <code className="mx-1 text-amber-300">{`{{INPUT_IMAGE}}`}</code>
                <code className="mx-1 text-amber-300">{`{{INPUT_VIDEO}}`}</code>
                <code className="mx-1 text-amber-300">{`{{INPUT_AUDIO}}`}</code>
                <code className="mx-1 text-amber-300">{`{{FRAMES}}`}</code>
                （留空则自动使用内置已对齐 RTX 5090 实装模型的默认模板）。
              </div>

              {/* T2I Template */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    1. 自定义 T2I (Flux.1 Dev / SDXL RealVisXL) Workflow JSON
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          comfyui: {
                            ...draft.comfyui,
                            customT2iTemplate: JSON.stringify(
                              FLUX_T2I_COMFY_TEMPLATE,
                              null,
                              2
                            ),
                          },
                        })
                      }
                      className="text-[10px] text-cyan-400 hover:underline"
                    >
                      载入 Flux.1 Dev
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          comfyui: {
                            ...draft.comfyui,
                            customT2iTemplate: JSON.stringify(
                              SDXL_T2I_COMFY_TEMPLATE,
                              null,
                              2
                            ),
                          },
                        })
                      }
                      className="text-[10px] text-emerald-400 hover:underline"
                    >
                      载入 SDXL RealVisXL
                    </button>
                  </div>
                </div>
                <textarea
                  rows={5}
                  value={draft.comfyui.customT2iTemplate ?? ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      comfyui: {
                        ...draft.comfyui,
                        customT2iTemplate: e.target.value,
                      },
                    })
                  }
                  placeholder="留空则按节点所选模型自动路由 Flux.1 Dev 或 SDXL RealVisXL 模板…"
                  className="w-full rounded-lg border border-white/12 bg-black/60 p-2.5 font-mono text-[10px] text-cyan-100"
                />
              </div>

              {/* I2V Template */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    2. 自定义 I2V (Wan 2.2 14B / LTX-2 19B) Workflow JSON
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          comfyui: {
                            ...draft.comfyui,
                            customI2vTemplate: JSON.stringify(
                              WAN22_I2V_COMFY_TEMPLATE,
                              null,
                              2
                            ),
                          },
                        })
                      }
                      className="text-[10px] text-cyan-400 hover:underline"
                    >
                      载入 Wan 2.2 14B
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          comfyui: {
                            ...draft.comfyui,
                            customI2vTemplate: JSON.stringify(
                              LTX2_I2V_COMFY_TEMPLATE,
                              null,
                              2
                            ),
                          },
                        })
                      }
                      className="text-[10px] text-emerald-400 hover:underline"
                    >
                      载入 LTX-2 19B
                    </button>
                  </div>
                </div>
                <textarea
                  rows={5}
                  value={draft.comfyui.customI2vTemplate ?? ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      comfyui: {
                        ...draft.comfyui,
                        customI2vTemplate: e.target.value,
                      },
                    })
                  }
                  placeholder="留空则按节点所选模型自动路由 Wan 2.2 14B 或 LTX-2 19B 模板…"
                  className="w-full rounded-lg border border-white/12 bg-black/60 p-2.5 font-mono text-[10px] text-cyan-100"
                />
              </div>

              {/* LipSync Template */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    3. 自定义 LipSync (LatentSync 1.5) Workflow JSON
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        comfyui: {
                          ...draft.comfyui,
                          customLipsyncTemplate: JSON.stringify(
                            LATENTSYNC_LIPSYNC_COMFY_TEMPLATE,
                            null,
                            2
                          ),
                        },
                      })
                    }
                    className="text-[10px] text-cyan-400 hover:underline"
                  >
                    载入 LatentSync 默认模板
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={draft.comfyui.customLipsyncTemplate ?? ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      comfyui: {
                        ...draft.comfyui,
                        customLipsyncTemplate: e.target.value,
                      },
                    })
                  }
                  placeholder="留空则使用内置 LatentSyncNode + LoadAudio + VHS_LoadVideo 模板…"
                  className="w-full rounded-lg border border-white/12 bg-black/60 p-2.5 font-mono text-[10px] text-cyan-100"
                />
              </div>

              {/* Upscale Template */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    4. 自定义 Upscale (4x-UltraSharp + RIFE v4.7) Workflow JSON
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        comfyui: {
                          ...draft.comfyui,
                          customUpscaleTemplate: JSON.stringify(
                            RIFE_UPSCALE_COMFY_TEMPLATE,
                            null,
                            2
                          ),
                        },
                      })
                    }
                    className="text-[10px] text-cyan-400 hover:underline"
                  >
                    载入 4x-UltraSharp + RIFE 默认模板
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={draft.comfyui.customUpscaleTemplate ?? ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      comfyui: {
                        ...draft.comfyui,
                        customUpscaleTemplate: e.target.value,
                      },
                    })
                  }
                  placeholder="留空则使用内置 4x-UltraSharp + RIFE VFI (rife47.pth) 模板…"
                  className="w-full rounded-lg border border-white/12 bg-black/60 p-2.5 font-mono text-[10px] text-cyan-100"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-white/10 px-5 py-3">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg px-3 py-1.5 text-xs text-slate-400 hover:text-white"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => {
              updateSettings(draft);
              setOpen(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <CheckCircle2 className="h-3.5 w-3.5" /> 保存配置
          </button>
        </div>
      </div>
    </div>
  );
}
