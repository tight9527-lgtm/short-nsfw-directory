export interface DeployConfig {
  gpuTier: "RTX4090_24GB" | "RTX5090_32GB" | "A100_80GB";
  quantization: "fp8" | "gguf_q5";
  idleTimeoutSec: number;
  volumeName: string;
  enableLightningLora: boolean;
  /** LightCC (光算云 https://lightcc.cloud/) specific options */
  lightccDataDir: string;
  lightccUseCnMirror: boolean;
  lightccVramMode: "highvram" | "normalvram" | "lowvram";
  lightccSshHost: string;
  lightccSshPort: number;
  lightccExposeCors: boolean;
}

export const DEFAULT_DEPLOY_CONFIG: DeployConfig = {
  gpuTier: "RTX4090_24GB",
  quantization: "fp8",
  idleTimeoutSec: 300,
  volumeName: "dramaflow-models",
  enableLightningLora: true,
  lightccDataDir: "/data/dramaflow_models",
  lightccUseCnMirror: true,
  lightccVramMode: "normalvram",
  lightccSshHost: "connect.lightcc.cloud",
  lightccSshPort: 22022,
  lightccExposeCors: true,
};

export function generateLightCCBootstrapSh(cfg: DeployConfig): string {
  const wanModel =
    cfg.quantization === "fp8"
      ? "wan2.2_i2v_14B_fp8.safetensors"
      : "wan2.2_i2v_14B_Q5_K_M.gguf";
  const pipMirror = cfg.lightccUseCnMirror
    ? "-i https://pypi.tuna.tsinghua.edu.cn/simple"
    : "";
  const hfEndpoint = cfg.lightccUseCnMirror
    ? "https://hf-mirror.com"
    : "https://huggingface.co";
  const corsFlag = cfg.lightccExposeCors ? '--enable-cors-header "*"' : "";
  const vramFlag =
    cfg.lightccVramMode === "lowvram"
      ? "--lowvram"
      : cfg.lightccVramMode === "highvram"
        ? "--highvram"
        : "";

  return `#!/usr/bin/env bash
# ==============================================================================
# DramaFlow Studio — LightCC (光算云 https://lightcc.cloud/) 一键部署启动脚本
# 目标显卡: ${cfg.gpuTier} | 量化: ${cfg.quantization.toUpperCase()} | 显存模式: ${cfg.lightccVramMode}
# 数据盘持久化目录: ${cfg.lightccDataDir}
# ==============================================================================
set -euo pipefail

DATA_DIR="${cfg.lightccDataDir}"
COMFY_DIR="\${DATA_DIR}/ComfyUI"
export HF_ENDPOINT="${hfEndpoint}"
export PIP_DISABLE_PIP_VERSION_CHECK=1

echo "[1/6] 检查 LightCC GPU 与 CUDA 环境..."
nvidia-smi || { echo "未检测到 NVIDIA GPU，请在光算云控制台选择 GPU 实例"; exit 1; }
python3 -c "import torch; print('PyTorch:', torch.__version__, 'CUDA:', torch.cuda.is_available())"

echo "[2/6] 初始化持久化数据盘模型目录 (\${DATA_DIR})..."
mkdir -p "\${DATA_DIR}/models"/{checkpoints,diffusion_models,text_encoders,vae,loras,clip_vision,upscale_models}

echo "[3/6] 安装或更新 ComfyUI 与短剧必需插件..."
if [ ! -d "\${COMFY_DIR}" ]; then
  git clone --depth 1 https://github.com/comfyanonymous/ComfyUI.git "\${COMFY_DIR}"
fi
cd "\${COMFY_DIR}"
pip install ${pipMirror} -r requirements.txt

mkdir -p custom_nodes
install_node() {
  local name="$1"
  local repo="$2"
  if [ ! -d "custom_nodes/\${name}" ]; then
    git clone --depth 1 "\${repo}" "custom_nodes/\${name}"
    if [ -f "custom_nodes/\${name}/requirements.txt" ]; then
      pip install ${pipMirror} -r "custom_nodes/\${name}/requirements.txt" || true
    fi
  fi
}

install_node "ComfyUI-Manager" "https://github.com/ltdrdata/ComfyUI-Manager.git"
install_node "ComfyUI-VideoHelperSuite" "https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite.git"
install_node "ComfyUI-GGUF" "https://github.com/city96/ComfyUI-GGUF.git"

echo "[4/6] 写入 LightCC 数据盘模型映射 extra_model_paths.yaml..."
cat > "\${COMFY_DIR}/extra_model_paths.yaml" <<'YAML'
lightcc_persistent:
  base_path: ${cfg.lightccDataDir}/models/
  is_default: true
  checkpoints: checkpoints/
  diffusion_models: diffusion_models/
  unet: diffusion_models/
  text_encoders: text_encoders/
  clip: text_encoders/
  vae: vae/
  loras: loras/
  upscale_models: upscale_models/
YAML

echo "[5/6] 校验核心权重清单（请将权重上传至 LightCC 网盘或通过 hf-mirror 拉取）..."
echo "  - 关键帧模型: \${DATA_DIR}/models/checkpoints/flux1-dev-fp8.safetensors"
echo "  - 视频模型:   \${DATA_DIR}/models/diffusion_models/${wanModel}"
echo "  - 文本编码器: \${DATA_DIR}/models/text_encoders/umt5_xxl_fp8_e4m3fn.safetensors"
${
  cfg.enableLightningLora
    ? 'echo "  - 加速 LoRA:  ${DATA_DIR}/models/loras/wan22_lightning_4step.safetensors (4步降本5x)"'
    : 'echo "  - 采样模式:   20步标准精渲"'
}

echo "[6/6] 启动 ComfyUI API 服务（监听 0.0.0.0:8188，支持 DramaFlow Live 直连）..."
exec python3 "\${COMFY_DIR}/main.py" \\
  --listen 0.0.0.0 \\
  --port 8188 \\
  ${corsFlag} \\
  ${vramFlag} \\
  --extra-model-paths-config "\${COMFY_DIR}/extra_model_paths.yaml"
`;
}

export function generateLightCCModelPathsYaml(cfg: DeployConfig): string {
  return `# DramaFlow Studio — LightCC (光算云) 持久化数据盘模型路径配置
# 将本文件保存至 ComfyUI/extra_model_paths.yaml
# 释放或重建光算云实例时，数据盘 ${cfg.lightccDataDir} 内的模型权重不会丢失
lightcc_persistent:
  base_path: ${cfg.lightccDataDir}/models/
  is_default: true
  checkpoints: checkpoints/
  diffusion_models: diffusion_models/
  unet: diffusion_models/
  text_encoders: text_encoders/
  clip: text_encoders/
  vae: vae/
  loras: loras/
  controlnet: controlnet/
  upscale_models: upscale_models/
`;
}

export function generateLightCCTunnelScript(cfg: DeployConfig): string {
  return `# ==============================================================================
# DramaFlow Studio <-> LightCC (光算云 https://lightcc.cloud/) SSH 隧道脚本
# 用途：将光算云 GPU 实例上的 ComfyUI (8188) 与可选 CosyVoice TTS (50000)
#       安全映射至本地 127.0.0.1，DramaFlow 直接填 http://127.0.0.1:8188 即可连通！
# ==============================================================================

# 1) macOS / Linux / Git Bash / Windows OpenSSH 通用命令：
ssh -CNg \\
  -L 8188:127.0.0.1:8188 \\
  -L 50000:127.0.0.1:50000 \\
  root@${cfg.lightccSshHost} -p ${cfg.lightccSshPort}

# 2) 建立隧道后，在另一终端验证 ComfyUI 连通性：
curl -s http://127.0.0.1:8188/system_stats | head -c 300

# 3) 若使用光算云控制台自带「自定义服务端口 / 公网访问链接」或「工作流托管 API」：
#    无需 SSH 隧道，直接将控制台分配的 HTTPS 地址粘贴到 DramaFlow「设置 -> ComfyUI 地址」即可！
`;
}

export function generateLightCCDockerfile(cfg: DeployConfig): string {
  const pipIndex = cfg.lightccUseCnMirror
    ? "https://pypi.tuna.tsinghua.edu.cn/simple"
    : "https://pypi.org/simple";
  const hfEndpoint = cfg.lightccUseCnMirror
    ? "https://hf-mirror.com"
    : "https://huggingface.co";

  return `# DramaFlow Studio — LightCC (光算云) 自定义私有镜像 Dockerfile
# 适用于在 https://lightcc.cloud/ 镜像市场构建/上传专属 AI 短剧算力镜像
# Target GPU: ${cfg.gpuTier} | Quantization: ${cfg.quantization.toUpperCase()}
FROM pytorch/pytorch:2.6.0-cuda12.4-cudnn9-runtime

ENV DEBIAN_FRONTEND=noninteractive \\
    HF_ENDPOINT=${hfEndpoint} \\
    PIP_INDEX_URL=${pipIndex} \\
    LIGHTCC_DATA_DIR=${cfg.lightccDataDir}

WORKDIR /opt/dramaflow

RUN apt-get update && apt-get install -y --no-install-recommends \\
    git ffmpeg libgl1 libglib2.0-0 curl ca-certificates \\
 && rm -rf /var/lib/apt/lists/*

RUN git clone --depth 1 https://github.com/comfyanonymous/ComfyUI.git /opt/ComfyUI \\
 && pip install --no-cache-dir -r /opt/ComfyUI/requirements.txt \\
 && git clone --depth 1 https://github.com/ltdrdata/ComfyUI-Manager.git /opt/ComfyUI/custom_nodes/ComfyUI-Manager \\
 && git clone --depth 1 https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite.git /opt/ComfyUI/custom_nodes/ComfyUI-VideoHelperSuite \\
 && git clone --depth 1 https://github.com/city96/ComfyUI-GGUF.git /opt/ComfyUI/custom_nodes/ComfyUI-GGUF

COPY extra_model_paths.yaml /opt/ComfyUI/extra_model_paths.yaml
COPY bootstrap_lightcc.sh /opt/dramaflow/bootstrap_lightcc.sh
RUN chmod +x /opt/dramaflow/bootstrap_lightcc.sh

EXPOSE 8188
CMD ["python3", "/opt/ComfyUI/main.py", "--listen", "0.0.0.0", "--port", "8188", "--enable-cors-header", "*", "--extra-model-paths-config", "/opt/ComfyUI/extra_model_paths.yaml"]
`;
}

export function generateRunPodDockerfile(cfg: DeployConfig): string {
  const quantNote =
    cfg.quantization === "fp8"
      ? "wan2.2_i2v_14B_fp8.safetensors"
      : "wan2.2_i2v_14B_Q5_K_M.gguf";

  return `# DramaFlow Studio - RunPod Serverless ComfyUI Worker
# Target GPU: ${cfg.gpuTier} | Quantization: ${cfg.quantization.toUpperCase()}
FROM runpod/pytorch:2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04

WORKDIR /workspace
RUN apt-get update && apt-get install -y git ffmpeg libgl1 && rm -rf /var/lib/apt/lists/*

# Install ComfyUI + VideoHelperSuite + GGUF support
RUN git clone https://github.com/comfyanonymous/ComfyUI.git /workspace/ComfyUI \\
 && pip install --no-cache-dir -r /workspace/ComfyUI/requirements.txt runpod requests websocket-client \\
 && git clone https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite.git /workspace/ComfyUI/custom_nodes/ComfyUI-VideoHelperSuite \\
 && git clone https://github.com/city96/ComfyUI-GGUF.git /workspace/ComfyUI/custom_nodes/ComfyUI-GGUF

# Mount persistent Network Volume (${cfg.volumeName}) at /runpod-volume/models
# Expected weight: /runpod-volume/models/diffusion_models/${quantNote}
ENV COMFY_MODELS_DIR=/runpod-volume/models
ENV ENABLE_LIGHTNING_LORA=${cfg.enableLightningLora ? "1" : "0"}

COPY handler.py /workspace/handler.py
CMD ["python3", "-u", "/workspace/handler.py"]
`;
}

export function generateRunPodHandler(cfg: DeployConfig): string {
  return `"""
DramaFlow Studio - RunPod Serverless Handler for ComfyUI (${cfg.gpuTier})
Idle Timeout Recommendation: ${cfg.idleTimeoutSec}s (keeps Wan 2.2 warm between shots)
"""
import os
import time
import subprocess
import requests
import runpod

COMFY_URL = "http://127.0.0.1:8188"

def boot_comfy():
    subprocess.Popen([
        "python3", "/workspace/ComfyUI/main.py",
        "--listen", "127.0.0.1", "--port", "8188",
        "--extra-model-paths-config", "/runpod-volume/extra_model_paths.yaml"
    ])
    for _ in range(60):
        try:
            if requests.get(f"{COMFY_URL}/system_stats", timeout=2).ok:
                return
        except Exception:
            time.sleep(1)
    raise RuntimeError("ComfyUI failed to boot inside container")

def handler(job):
    payload = job["input"]
    workflow = payload["workflow"]
    res = requests.post(f"{COMFY_URL}/prompt", json={"prompt": workflow}, timeout=30)
    res.raise_for_status()
    prompt_id = res.json()["prompt_id"]

    for _ in range(180):
        hist = requests.get(f"{COMFY_URL}/history/{prompt_id}", timeout=10).json()
        if prompt_id in hist and hist[prompt_id].get("outputs"):
            return {"status": "succeeded", "prompt_id": prompt_id, "outputs": hist[prompt_id]["outputs"]}
        time.sleep(1.5)
    return {"status": "timeout", "prompt_id": prompt_id}

if __name__ == "__main__":
    boot_comfy()
    runpod.serverless.start({"handler": handler})
`;
}

export function generateModalWorkerPy(cfg: DeployConfig): string {
  const modalGpu =
    cfg.gpuTier === "A100_80GB"
      ? "A100-80GB"
      : cfg.gpuTier === "RTX5090_32GB"
        ? "L40S"
        : "A10G";

  return `"""
DramaFlow Studio - Modal Serverless ComfyUI + Wan 2.2 Worker
Deploy with: modal deploy deploy/modal/wan22_worker.py
"""
import modal

app = modal.App("dramaflow-wan22-worker")
models_vol = modal.Volume.from_name("${cfg.volumeName}", create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("git", "ffmpeg", "libgl1")
    .pip_install("torch", "torchvision", "fastapi", "uvicorn", "requests")
    .run_commands(
        "git clone https://github.com/comfyanonymous/ComfyUI.git /root/ComfyUI",
        "pip install -r /root/ComfyUI/requirements.txt",
        "git clone https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite.git /root/ComfyUI/custom_nodes/VHS",
    )
)

@app.cls(
    gpu="${modalGpu}",
    image=image,
    volumes={"/models": models_vol},
    scaledown_window=${cfg.idleTimeoutSec},
    timeout=600,
)
class DramaFlowComfyWorker:
    @modal.enter()
    def startup(self):
        import subprocess, time, requests
        self.proc = subprocess.Popen([
            "python3", "/root/ComfyUI/main.py",
            "--listen", "0.0.0.0", "--port", "8188",
            "--base-directory", "/models"
        ])
        for _ in range(60):
            try:
                if requests.get("http://127.0.0.1:8188/system_stats", timeout=2).ok:
                    return
            except Exception:
                time.sleep(1)

    @modal.web_server(8188, startup_timeout=120)
    def serve(self):
        # Exposes standard ComfyUI HTTP API directly to DramaFlow Settings -> ComfyUI URL
        pass
`;
}
