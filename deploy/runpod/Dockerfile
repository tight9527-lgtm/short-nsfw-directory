# DramaFlow Studio - RunPod Serverless ComfyUI Worker (Default RTX 4090 / FP8)
FROM runpod/pytorch:2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04

WORKDIR /workspace
RUN apt-get update && apt-get install -y git ffmpeg libgl1 && rm -rf /var/lib/apt/lists/*

RUN git clone https://github.com/comfyanonymous/ComfyUI.git /workspace/ComfyUI \
 && pip install --no-cache-dir -r /workspace/ComfyUI/requirements.txt runpod requests websocket-client \
 && git clone https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite.git /workspace/ComfyUI/custom_nodes/ComfyUI-VideoHelperSuite \
 && git clone https://github.com/city96/ComfyUI-GGUF.git /workspace/ComfyUI/custom_nodes/ComfyUI-GGUF

ENV COMFY_MODELS_DIR=/runpod-volume/models
ENV ENABLE_LIGHTNING_LORA=1

COPY handler.py /workspace/handler.py
CMD ["python3", "-u", "/workspace/handler.py"]
