"use client";

import React, { useMemo, useState } from "react";
import {
  Check,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  Plug,
  Server,
  X,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import {
  DEFAULT_DEPLOY_CONFIG,
  generateLightCCBootstrapSh,
  generateLightCCDockerfile,
  generateLightCCModelPathsYaml,
  generateLightCCTunnelScript,
  generateModalWorkerPy,
  generateRunPodDockerfile,
  generateRunPodHandler,
  type DeployConfig,
} from "@/lib/deploy/generators";

type ProviderId = "lightcc" | "runpod" | "modal";
type LightCCFileTab = "bootstrap" | "model_paths" | "tunnel" | "dockerfile";

export function DeployModal() {
  const open = useStudioStore((s) => s.deployModalOpen);
  const setOpen = useStudioStore((s) => s.setDeployModalOpen);
  const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen);
  const runtimeSettings = useStudioStore((s) => s.runtimeSettings);
  const updateRuntimeSettings = useStudioStore((s) => s.updateRuntimeSettings);
  const showToast = useStudioStore((s) => s.showToast);

  const [provider, setProvider] = useState<ProviderId>("lightcc");
  const [lightccFile, setLightccFile] = useState<LightCCFileTab>("bootstrap");
  const [runpodFile, setRunpodFile] = useState<"dockerfile" | "handler">("dockerfile");
  const [copied, setCopied] = useState(false);
  const [cfg, setCfg] = useState<DeployConfig>(DEFAULT_DEPLOY_CONFIG);

  const codePreview = useMemo(() => {
    if (provider === "lightcc") {
      switch (lightccFile) {
        case "bootstrap":
          return generateLightCCBootstrapSh(cfg);
        case "model_paths":
          return generateLightCCModelPathsYaml(cfg);
        case "tunnel":
          return generateLightCCTunnelScript(cfg);
        case "dockerfile":
          return generateLightCCDockerfile(cfg);
      }
    }
    if (provider === "modal") return generateModalWorkerPy(cfg);
    return runpodFile === "dockerfile"
      ? generateRunPodDockerfile(cfg)
      : generateRunPodHandler(cfg);
  }, [provider, lightccFile, runpodFile, cfg]);

  const fileName =
    provider === "lightcc"
      ? lightccFile === "bootstrap"
        ? "bootstrap_lightcc.sh"
        : lightccFile === "model_paths"
          ? "extra_model_paths.yaml"
          : lightccFile === "tunnel"
            ? "tunnel_lightcc.sh"
            : "Dockerfile"
      : provider === "modal"
        ? "wan22_worker.py"
        : runpodFile === "dockerfile"
          ? "Dockerfile"
          : "handler.py";

  if (!open) return null;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(codePreview);
    setCopied(true);
    showToast("success", `已复制 ${fileName} 到剪贴板`);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([codePreview], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleApplyLightCCToSettings = () => {
    updateRuntimeSettings({
      ...runtimeSettings,
      mode: "live",
      comfyui: {
        ...runtimeSettings.comfyui,
        enabled: true,
        serverUrl: "http://127.0.0.1:8188",
      },
    });
    setOpen(false);
    setSettingsOpen(true);
    showToast(
      "info",
      "已预填 LightCC 隧道端点 (http://127.0.0.1:8188)，也可替换为光算云控制台公网地址"
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#11131a] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-300">
              <CloudUpload className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                云算力一键部署脚手架（LightCC 光算云 / RunPod / Modal）
              </h2>
              <p className="text-[11px] text-slate-400">
                动态生成带持久化数据盘挂载、国内加速源与 Wan 2.2 Lightning 4步加速的生产级 ComfyUI 算力配置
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
          {/* Provider Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex rounded-xl border border-white/10 bg-black/40 p-1">
              <button
                type="button"
                onClick={() => setProvider("lightcc")}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  provider === "lightcc"
                    ? "bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                LightCC 光算云 (推荐国内)
              </button>
              <button
                type="button"
                onClick={() => setProvider("runpod")}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  provider === "runpod"
                    ? "bg-violet-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                RunPod Serverless
              </button>
              <button
                type="button"
                onClick={() => setProvider("modal")}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  provider === "modal"
                    ? "bg-cyan-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Modal Serverless
              </button>
            </div>

            {provider === "lightcc" && (
              <div className="flex items-center gap-2">
                <a
                  href="https://lightcc.cloud/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
                >
                  打开 lightcc.cloud 控制台
                  <ExternalLink className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  onClick={handleApplyLightCCToSettings}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/85 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
                >
                  <Plug className="h-3 w-3" /> 一键回填至 Live 设置
                </button>
              </div>
            )}
          </div>

          {/* Core GPU & Quantization Parameters */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">GPU 规格</label>
              <select
                value={cfg.gpuTier}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    gpuTier: e.target.value as DeployConfig["gpuTier"],
                  })
                }
                className="w-full rounded-lg border border-white/12 bg-black/60 px-2.5 py-1.5 text-xs text-white"
              >
                <option value="RTX4090_24GB">RTX 4090 (24GB · ¥2.2/h)</option>
                <option value="RTX5090_32GB">RTX 5090 / L40S (32-48GB)</option>
                <option value="A100_80GB">A100 (80GB · 并发精渲)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[10px] text-slate-400">Wan 2.2 量化格式</label>
              <select
                value={cfg.quantization}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    quantization: e.target.value as DeployConfig["quantization"],
                  })
                }
                className="w-full rounded-lg border border-white/12 bg-black/60 px-2.5 py-1.5 text-xs text-white"
              >
                <option value="fp8">FP8 (e4m3fn 推荐)</option>
                <option value="gguf_q5">GGUF Q5_K_M (省显存)</option>
              </select>
            </div>

            {provider === "lightcc" ? (
              <>
                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">
                    光算云数据盘持久化路径
                  </label>
                  <input
                    value={cfg.lightccDataDir}
                    onChange={(e) =>
                      setCfg({ ...cfg, lightccDataDir: e.target.value })
                    }
                    className="w-full rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 font-mono text-[11px] text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">显存优化模式</label>
                  <select
                    value={cfg.lightccVramMode}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        lightccVramMode: e.target
                          .value as DeployConfig["lightccVramMode"],
                      })
                    }
                    className="w-full rounded-lg border border-white/12 bg-black/60 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="normalvram">标准显存 (24GB 4090)</option>
                    <option value="lowvram">省显存 --lowvram (12-16GB)</option>
                    <option value="highvram">驻留显存 --highvram (A100)</option>
                  </select>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">
                    Network Volume 名称
                  </label>
                  <input
                    value={cfg.volumeName}
                    onChange={(e) =>
                      setCfg({ ...cfg, volumeName: e.target.value })
                    }
                    className="w-full rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 font-mono text-[11px] text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">
                    闲置缩容温池 ({cfg.idleTimeoutSec}s)
                  </label>
                  <input
                    type="range"
                    min={60}
                    max={900}
                    step={60}
                    value={cfg.idleTimeoutSec}
                    onChange={(e) =>
                      setCfg({ ...cfg, idleTimeoutSec: Number(e.target.value) })
                    }
                    className="mt-2 w-full accent-cyan-400"
                  />
                </div>
              </>
            )}
          </div>

          {/* LightCC-specific extra row (CN Mirror + SSH Tunnel Host/Port) */}
          {provider === "lightcc" && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 md:grid-cols-3">
              <label className="flex items-center gap-2 text-[11px] text-amber-100">
                <input
                  type="checkbox"
                  checked={cfg.lightccUseCnMirror}
                  onChange={(e) =>
                    setCfg({ ...cfg, lightccUseCnMirror: e.target.checked })
                  }
                />
                开启国内加速源（hf-mirror + 清华 pip）
              </label>
              <div>
                <label className="mb-0.5 block text-[10px] text-amber-200/70">
                  光算云 SSH 主机（生成隧道脚本用）
                </label>
                <input
                  value={cfg.lightccSshHost}
                  onChange={(e) =>
                    setCfg({ ...cfg, lightccSshHost: e.target.value })
                  }
                  className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1 font-mono text-[11px] text-white"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[10px] text-amber-200/70">
                  SSH 端口
                </label>
                <input
                  type="number"
                  value={cfg.lightccSshPort}
                  onChange={(e) =>
                    setCfg({
                      ...cfg,
                      lightccSshPort: Number(e.target.value) || 22,
                    })
                  }
                  className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1 font-mono text-[11px] text-white"
                />
              </div>
            </div>
          )}

          {/* Code Preview Box */}
          <div className="overflow-hidden rounded-xl border border-white/12 bg-[#090b10]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-3 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Server className="h-3.5 w-3.5 text-cyan-400" />
                {provider === "lightcc" ? (
                  <>
                    {(
                      [
                        ["bootstrap", "bootstrap_lightcc.sh"],
                        ["model_paths", "extra_model_paths.yaml"],
                        ["tunnel", "SSH 隧道连接脚本"],
                        ["dockerfile", "私有镜像 Dockerfile"],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setLightccFile(id)}
                        className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                          lightccFile === id
                            ? "bg-amber-500/25 text-amber-200"
                            : "text-slate-400 hover:text-white"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </>
                ) : provider === "runpod" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setRunpodFile("dockerfile")}
                      className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                        runpodFile === "dockerfile"
                          ? "bg-violet-500/30 text-violet-200"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      deploy/runpod/Dockerfile
                    </button>
                    <button
                      type="button"
                      onClick={() => setRunpodFile("handler")}
                      className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                        runpodFile === "handler"
                          ? "bg-violet-500/30 text-violet-200"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      deploy/runpod/handler.py
                    </button>
                  </>
                ) : (
                  <span className="font-mono text-[11px] text-cyan-200">
                    deploy/modal/wan22_worker.py
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1 rounded-md bg-white/8 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-white/15"
                >
                  {copied ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  复制代码
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1 rounded-md bg-cyan-600/80 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-cyan-500"
                >
                  <Download className="h-3 w-3" /> 下载文件
                </button>
              </div>
            </div>

            <pre className="max-h-72 overflow-auto p-3.5 font-mono text-[11px] leading-relaxed text-slate-200">
              {codePreview}
            </pre>
          </div>

          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-[11px] leading-relaxed text-emerald-200/90">
            <strong>接入步骤：</strong>
            {provider === "lightcc"
              ? "① 登录 https://lightcc.cloud/ 算力中心创建 GPU 实例（预置 ComfyUI 或 PyTorch 2.6+CUDA 12.4 镜像）；② 上传并运行 bootstrap_lightcc.sh 自动配置数据盘与插件；③ 通过光算云公网端口或 SSH 隧道将 8188 端口连入 DramaFlow「设置 → ComfyUI 地址」并切至 Live 引擎即可按秒弹性出片。"
              : provider === "modal"
                ? "在本地执行 modal deploy deploy/modal/wan22_worker.py 后，将生成的 HTTPS Endpoint 复制到右上角「设置 → ComfyUI 地址」并切换至 Live 引擎即可按秒弹性跑 Wan 2.2。"
                : "构建并推送镜像至 Docker Hub，在 RunPod Serverless 挂载 Network Volume（存放 Wan 2.2 / Flux / LoRA 权重），即可获得零冷启动拉权重的按需弹性视频集群。"}
          </div>
        </div>
      </div>
    </div>
  );
}
