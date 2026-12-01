#!/usr/bin/env bash
# ==============================================================================
# DramaFlow Studio — LightCC (光算云 https://lightcc.cloud/) 一键部署启动脚本
# ==============================================================================
set -euo pipefail

DATA_DIR="${LIGHTCC_DATA_DIR:-/data/dramaflow_models}"
COMFY_DIR="${DATA_DIR}/ComfyUI"
export HF_ENDPOINT="${HF_ENDPOINT:-https://hf-mirror.com}"
export PIP_DISABLE_PIP_VERSION_CHECK=1

echo "[1/6] 检查 LightCC GPU 与 CUDA 环境..."
nvidia-smi || { echo "未检测到 NVIDIA GPU，请在光算云控制台选择 GPU 实例"; exit 1; }
python3 -c "import torch; print('PyTorch:', torch.__version__, 'CUDA:', torch.cuda.is_available())"

echo "[2/6] 初始化持久化数据盘模型目录 (${DATA_DIR})..."
mkdir -p "${DATA_DIR}/models"/{checkpoints,diffusion_models,text_encoders,vae,loras,clip_vision,upscale_models}

echo "[3/6] 安装或更新 ComfyUI 与短剧必需插件..."
if [ ! -d "${COMFY_DIR}" ]; then
  git clone --depth 1 https://github.com/comfyanonymous/ComfyUI.git "${COMFY_DIR}"
fi
cd "${COMFY_DIR}"
pip install -i https://pypi.tuna.tsinghua.edu.cn/simple -r requirements.txt

mkdir -p custom_nodes
install_node() {
  local name="$1"
  local repo="$2"
  if [ ! -d "custom_nodes/${name}" ]; then
    git clone --depth 1 "${repo}" "custom_nodes/${name}"
    if [ -f "custom_nodes/${name}/requirements.txt" ]; then
      pip install -i https://pypi.tuna.tsinghua.edu.cn/simple -r "custom_nodes/${name}/requirements.txt" || true
    fi
  fi
}

install_node "ComfyUI-Manager" "https://github.com/ltdrdata/ComfyUI-Manager.git"
install_node "ComfyUI-VideoHelperSuite" "https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite.git"
install_node "ComfyUI-GGUF" "https://github.com/city96/ComfyUI-GGUF.git"

echo "[4/6] 写入 LightCC 数据盘模型映射 extra_model_paths.yaml..."
cat > "${COMFY_DIR}/extra_model_paths.yaml" <<YAML
lightcc_persistent:
  base_path: ${DATA_DIR}/models/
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

echo "[5/6] 启动 ComfyUI API 服务 (0.0.0.0:8188)..."
exec python3 "${COMFY_DIR}/main.py" \
  --listen 0.0.0.0 \
  --port 8188 \
  --enable-cors-header "*" \
  --extra-model-paths-config "${COMFY_DIR}/extra_model_paths.yaml"
