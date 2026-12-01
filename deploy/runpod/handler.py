"""
DramaFlow Studio - RunPod Serverless Handler for ComfyUI (Wan 2.2 + Flux)
"""
import time
import subprocess
import requests
import runpod

COMFY_URL = "http://127.0.0.1:8188"


def boot_comfy():
    subprocess.Popen([
        "python3", "/workspace/ComfyUI/main.py",
        "--listen", "127.0.0.1", "--port", "8188",
        "--extra-model-paths-config", "/runpod-volume/extra_model_paths.yaml",
    ])
    for _ in range(60):
        try:
            if requests.get(f"{COMFY_URL}/system_stats", timeout=2).ok:
                return
        except Exception:
            time.sleep(1)
    raise RuntimeError("ComfyUI failed to boot inside container")


def handler(job):
    workflow = job["input"]["workflow"]
    res = requests.post(f"{COMFY_URL}/prompt", json={"prompt": workflow}, timeout=30)
    res.raise_for_status()
    prompt_id = res.json()["prompt_id"]

    for _ in range(180):
        hist = requests.get(f"{COMFY_URL}/history/{prompt_id}", timeout=10).json()
        if prompt_id in hist and hist[prompt_id].get("outputs"):
            return {
                "status": "succeeded",
                "prompt_id": prompt_id,
                "outputs": hist[prompt_id]["outputs"],
            }
        time.sleep(1.5)
    return {"status": "timeout", "prompt_id": prompt_id}


if __name__ == "__main__":
    boot_comfy()
    runpod.serverless.start({"handler": handler})
