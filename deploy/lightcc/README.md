# LightCC（光算云 https://lightcc.cloud/）部署指南

本目录提供面向 **LightCC 光算云** 的开箱即用 AI 短剧 GPU 算力部署脚手架，支持 **ComfyUI + Flux T2I + Wan 2.2 14B (FP8/GGUF) + Lightning 4步加速**。

## 方式一：在光算云 GPU 实例一键初始化（推荐）

1. 登录 [LightCC 光算云控制台](https://lightcc.cloud/)，前往 **算力中心 / 镜像市场**，选择预置 **ComfyUI 镜像** 或 **PyTorch 2.6 + CUDA 12.4 基础镜像**（推荐 RTX 4090 24GB 或 A100 80GB）。
2. 将 `bootstrap_lightcc.sh` 上传至实例并执行（默认启用国内清华 pip 源与 `hf-mirror.com` 加速，并将模型持久化至数据盘 `/data/dramaflow_models`）：
   ```bash
   chmod +x bootstrap_lightcc.sh
   ./bootstrap_lightcc.sh
   ```
3. 将模型权重通过光算云网盘或 `lightccUploader` 上传至数据盘对应目录：
   - 关键帧：`models/checkpoints/flux1-dev-fp8.safetensors`
   - 视频底座：`models/diffusion_models/wan2.2_i2v_14B_fp8.safetensors`
   - 文本编码器：`models/text_encoders/umt5_xxl_fp8_e4m3fn.safetensors`
   - 4步加速 LoRA：`models/loras/wan22_lightning_4step.safetensors`

## 方式二：连接 DramaFlow Studio（二选一）

- **直连公网/托管地址**：在光算云控制台复制实例公网映射 URL（端口 `8188`），打开 DramaFlow Studio 右上角 **「设置 → ComfyUI 地址」** 填入并开启 **Live 引擎**。
- **SSH 隧道安全映射**：
  ```bash
  ssh -CNg -L 8188:127.0.0.1:8188 -L 50000:127.0.0.1:50000 root@<你的光算云主机> -p <SSH端口>
  ```
  建立隧道后，在 DramaFlow 设置中保留 `http://127.0.0.1:8188` 并点击 **「探测服务」** 即可连通。
