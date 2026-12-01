"""
DramaFlow Studio - Modal Serverless ComfyUI + Wan 2.2 Worker
Deploy with: modal deploy deploy/modal/wan22_worker.py
"""
import modal

app = modal.App("dramaflow-wan22-worker")
models_vol = modal.Volume.from_name("dramaflow-models", create_if_missing=True)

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
    gpu="A10G",
    image=image,
    volumes={"/models": models_vol},
    scaledown_window=300,
    timeout=600,
)
class DramaFlowComfyWorker:
    @modal.enter()
    def startup(self):
        import subprocess
        import time
        import requests

        self.proc = subprocess.Popen([
            "python3", "/root/ComfyUI/main.py",
            "--listen", "0.0.0.0", "--port", "8188",
            "--base-directory", "/models",
        ])
        for _ in range(60):
            try:
                if requests.get("http://127.0.0.1:8188/system_stats", timeout=2).ok:
                    return
            except Exception:
                time.sleep(1)

    @modal.web_server(8188, startup_timeout=120)
    def serve(self):
        pass
