# DramaFlow Studio — LightCC (光算云 https://lightcc.cloud/) 私有定制镜像 Dockerfile
FROM pytorch/pytorch:2.6.0-cuda12.4-cudnn9-runtime

ENV DEBIAN_FRONTEND=noninteractive \
    HF_ENDPOINT=https://hf-mirror.com \
    PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple \
    LIGHTCC_DATA_DIR=/data/dramaflow_models

WORKDIR /opt/dramaflow

RUN apt-get update && apt-get install -y --no-install-recommends \
    git ffmpeg libgl1 libglib2.0-0 curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

RUN git clone --depth 1 https://github.com/comfyanonymous/ComfyUI.git /opt/ComfyUI \
 && pip install --no-cache-dir -r /opt/ComfyUI/requirements.txt \
 && git clone --depth 1 https://github.com/ltdrdata/ComfyUI-Manager.git /opt/ComfyUI/custom_nodes/ComfyUI-Manager \
 && git clone --depth 1 https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite.git /opt/ComfyUI/custom_nodes/ComfyUI-VideoHelperSuite \
 && git clone --depth 1 https://github.com/city96/ComfyUI-GGUF.git /opt/ComfyUI/custom_nodes/ComfyUI-GGUF

COPY extra_model_paths.yaml /opt/ComfyUI/extra_model_paths.yaml
COPY bootstrap_lightcc.sh /opt/dramaflow/bootstrap_lightcc.sh
RUN chmod +x /opt/dramaflow/bootstrap_lightcc.sh

EXPOSE 8188
CMD ["python3", "/opt/ComfyUI/main.py", "--listen", "0.0.0.0", "--port", "8188", "--enable-cors-header", "*", "--extra-model-paths-config", "/opt/ComfyUI/extra_model_paths.yaml"]
