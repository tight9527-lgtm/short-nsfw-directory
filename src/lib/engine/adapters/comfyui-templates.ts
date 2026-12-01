export interface ComfyTemplateVars {
  PROMPT: string;
  NEGATIVE_PROMPT: string;
  SEED: number;
  STEPS: number;
  CFG?: number;
  GUIDANCE?: number;
  WIDTH: number;
  HEIGHT: number;
  LORA_NAME: string;
  LORA_STRENGTH: number;
  INPUT_IMAGE?: string;
  END_IMAGE?: string;
  INPUT_VIDEO?: string;
  INPUT_AUDIO?: string;
  AUDIO_ENCODER?: string;
  FRAMES?: number;
  FPS?: number;
  TARGET_FPS?: number;
  SCALE_FACTOR?: number;
  SYNC_STRENGTH?: number;
  TEXT?: string;
  SPEAKER?: string;
  INSTRUCT?: string;
  LANGUAGE?: string;
  FACE_REF_IMAGE?: string;
  FACE_LOCK_WEIGHT?: number;
  DENOISE_STRENGTH?: number;
}

export interface ComfyModelRequirement {
  id: string;
  category: "t2i" | "i2v" | "tts" | "lipsync" | "upscale" | "nodes";
  label: string;
  nodeType: string;
  inputKey?: string;
  expectedValue?: string;
  fallbackPatterns?: string[];
  requiredFor: string;
}

/**
 * Full 13-point project dependency checklist matching DramaFlow's ComfyUI adapters
 * and the LightCC RTX 5090 deployment spec.
 */
export const COMFY_PROJECT_REQUIREMENTS: ComfyModelRequirement[] = [
  {
    id: "ckpt_flux_dev",
    category: "t2i",
    label: "Flux.1 Dev FP8 底模",
    nodeType: "CheckpointLoaderSimple",
    inputKey: "ckpt_name",
    expectedValue: "flux1-dev-fp8.safetensors",
    fallbackPatterns: ["flux1-dev", "flux"],
    requiredFor: "T2I 高清关键帧 (flux-dev)",
  },
  {
    id: "ckpt_sdxl_realvis",
    category: "t2i",
    label: "SDXL RealVisXL v5 写实闪电底模",
    nodeType: "CheckpointLoaderSimple",
    inputKey: "ckpt_name",
    expectedValue: "SDXL/realvisxlV50_v50LightningBakedvae.safetensors",
    fallbackPatterns: ["realvisxl", "juggernautxl", "sdxl"],
    requiredFor: "T2I 极速写实关键帧 (sdxl-illustrious)",
  },
  {
    id: "unet_wan22_i2v",
    category: "i2v",
    label: "Wan 2.2 14B I2V UNET",
    nodeType: "UNETLoader",
    inputKey: "unet_name",
    expectedValue: "wan2.2_i2v_14B_fp8.safetensors",
    fallbackPatterns: ["wan2.2_i2v", "wan2_2_i2v", "wan.*i2v"],
    requiredFor: "I2V 动态分镜主引擎 (comfy-wan22-14b)",
  },
  {
    id: "clip_umt5_xxl",
    category: "i2v",
    label: "UMT5-XXL FP8 文本编码器",
    nodeType: "CLIPLoader",
    inputKey: "clip_name",
    expectedValue: "umt5_xxl_fp8_e4m3fn.safetensors",
    fallbackPatterns: ["umt5_xxl", "umt5-xxl"],
    requiredFor: "Wan 2.2 提示词语义编码",
  },
  {
    id: "vae_wan21",
    category: "i2v",
    label: "Wan 2.1 / 2.2 视频 VAE",
    nodeType: "VAELoader",
    inputKey: "vae_name",
    expectedValue: "wan_2.1_vae.safetensors",
    fallbackPatterns: ["wan_2.1_vae", "wan2.2_vae"],
    requiredFor: "Wan 2.2 潜空间视频解码",
  },
  {
    id: "lora_wan22_lightning",
    category: "i2v",
    label: "Wan 2.2 4步 Lightning 加速 LoRA",
    nodeType: "LoraLoaderModelOnly",
    inputKey: "lora_name",
    expectedValue: "wan22_lightning_4step.safetensors",
    fallbackPatterns: ["wan22_lightning", "lightx2v_4steps"],
    requiredFor: "I2V 4步极速出片（降本 5x）",
  },
  {
    id: "ckpt_ltx2_distilled",
    category: "i2v",
    label: "LTX-2 19B Distilled FP8 底模",
    nodeType: "CheckpointLoaderSimple",
    inputKey: "ckpt_name",
    expectedValue: "ltx-2-19b-distilled-fp8.safetensors",
    fallbackPatterns: ["ltx-2-19b-distilled", "ltx-2"],
    requiredFor: "I2V LTX-2 备选视频引擎 (comfy-ltx2)",
  },
  {
    id: "node_wan_i2v",
    category: "nodes",
    label: "WanImageToVideo 原生节点",
    nodeType: "WanImageToVideo",
    requiredFor: "Wan 2.2 首帧图生视频条件编码",
  },
  {
    id: "node_latentsync",
    category: "lipsync",
    label: "LatentSyncNode 精准对口型节点",
    nodeType: "LatentSyncNode",
    requiredFor: "LipSync 音画口型同步 (comfy-latentsync)",
  },
  {
    id: "upscale_4x_ultrasharp",
    category: "upscale",
    label: "4x-UltraSharp 超分权重",
    nodeType: "UpscaleModelLoader",
    inputKey: "model_name",
    expectedValue: "4x-UltraSharp.pth",
    fallbackPatterns: ["4x-ultrasharp", "ultrasharp", "realesrgan"],
    requiredFor: "Upscale 1080p/2K 电影超分",
  },
  {
    id: "rife_vfi_47",
    category: "upscale",
    label: "RIFE VFI 补帧模型 (rife47.pth)",
    nodeType: "RIFE VFI",
    inputKey: "ckpt_name",
    expectedValue: "rife47.pth",
    fallbackPatterns: ["rife47", "rife49", "rife"],
    requiredFor: "Upscale 60fps 丝滑插帧",
  },
  {
    id: "node_vhs_video",
    category: "nodes",
    label: "VHS VideoHelperSuite (LoadVideo / VideoCombine)",
    nodeType: "VHS_VideoCombine",
    inputKey: "format",
    expectedValue: "video/h264-mp4",
    fallbackPatterns: ["h264-mp4", "mp4"],
    requiredFor: "全管线 MP4 视频读取与 H.264 封装",
  },
  {
    id: "node_load_audio",
    category: "nodes",
    label: "LoadAudio 原生音频加载节点",
    nodeType: "LoadAudio",
    requiredFor: "LipSync 远端音频上传与解码",
  },
  {
    id: "node_qwen3_tts",
    category: "tts",
    label: "Qwen3-TTS 1.7B 多角色情绪配音节点",
    nodeType: "FB_Qwen3TTSCustomVoice",
    requiredFor: "TTS 神经中文配音与情绪演技 (comfy-qwen3-tts)",
  },
];

/**
 * Built-in ComfyUI API Workflow Template for Flux.1 Dev FP8 T2I with optional LoRA locking.
 * Note: `reconcileComfyWorkflowWithInventory` automatically bypasses node "2" when LORA_NAME is "none" or uninstalled.
 */
export const FLUX_T2I_COMFY_TEMPLATE: Record<string, unknown> = {
  "1": {
    class_type: "CheckpointLoaderSimple",
    inputs: { ckpt_name: "flux1-dev-fp8.safetensors" },
  },
  "2": {
    class_type: "LoraLoader",
    inputs: {
      lora_name: "{{LORA_NAME}}",
      strength_model: "{{LORA_STRENGTH}}",
      strength_clip: "{{LORA_STRENGTH}}",
      model: ["1", 0],
      clip: ["1", 1],
    },
  },
  "3": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{PROMPT}}", clip: ["2", 1] },
  },
  "3b": {
    class_type: "FluxGuidance",
    inputs: { guidance: "{{GUIDANCE}}", conditioning: ["3", 0] },
  },
  "4": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{NEGATIVE_PROMPT}}", clip: ["2", 1] },
  },
  "5": {
    class_type: "EmptyLatentImage",
    inputs: { width: "{{WIDTH}}", height: "{{HEIGHT}}", batch_size: 1 },
  },
  "6": {
    class_type: "KSampler",
    inputs: {
      seed: "{{SEED}}",
      steps: "{{STEPS}}",
      cfg: 1.0,
      sampler_name: "euler",
      scheduler: "simple",
      denoise: 1,
      model: ["2", 0],
      positive: ["3b", 0],
      negative: ["4", 0],
      latent_image: ["5", 0],
    },
  },
  "7": {
    class_type: "VAEDecode",
    inputs: { samples: ["6", 0], vae: ["1", 2] },
  },
  "8": {
    class_type: "SaveImage",
    inputs: { filename_prefix: "dramaflow_flux_t2i", images: ["7", 0] },
  },
};

export type FaceLockStrategy = "pulid_flux" | "img2img_ref" | "text_only";

/**
 * Inspects installed ComfyUI node classes to pick the strongest zero-training
 * visual face/identity lock strategy supported by the remote GPU server.
 */
export function detectFaceLockStrategy(
  nodesPresent?: Record<string, boolean> | null
): FaceLockStrategy {
  if (!nodesPresent) return "text_only";
  if (
    nodesPresent["ApplyPulidFlux"] &&
    nodesPresent["PulidFluxModelLoader"] &&
    nodesPresent["PulidFluxInsightFaceLoader"] &&
    nodesPresent["PulidFluxEvaClipLoader"] !== false
  ) {
    return "pulid_flux";
  }
  if (nodesPresent["LoadImage"] && nodesPresent["VAEEncode"]) {
    return "img2img_ref";
  }
  return "text_only";
}

/**
 * PuLID-Flux Zero-Training Visual Identity Lock T2I Template:
 * Uploads the @character's portrait (`FACE_REF_IMAGE`) to preserve facial geometry across shots.
 */
export const FLUX_PULID_T2I_COMFY_TEMPLATE: Record<string, unknown> = {
  "1": {
    class_type: "CheckpointLoaderSimple",
    inputs: { ckpt_name: "flux1-dev-fp8.safetensors" },
  },
  "2": {
    class_type: "LoraLoader",
    inputs: {
      lora_name: "{{LORA_NAME}}",
      strength_model: "{{LORA_STRENGTH}}",
      strength_clip: "{{LORA_STRENGTH}}",
      model: ["1", 0],
      clip: ["1", 1],
    },
  },
  "9": {
    class_type: "LoadImage",
    inputs: { image: "{{FACE_REF_IMAGE}}" },
  },
  "10": {
    class_type: "PulidFluxModelLoader",
    inputs: { pulid_file: "pulid_flux_v0.9.1.safetensors" },
  },
  "11": {
    class_type: "PulidFluxEvaClipLoader",
    inputs: {},
  },
  "12": {
    class_type: "PulidFluxInsightFaceLoader",
    inputs: { provider: "CUDA" },
  },
  "13": {
    class_type: "ApplyPulidFlux",
    inputs: {
      model: ["2", 0],
      pulid_flux: ["10", 0],
      eva_clip: ["11", 0],
      face_analysis: ["12", 0],
      image: ["9", 0],
      weight: "{{FACE_LOCK_WEIGHT}}",
      start_at: 0.0,
      end_at: 1.0,
    },
  },
  "3": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{PROMPT}}", clip: ["2", 1] },
  },
  "3b": {
    class_type: "FluxGuidance",
    inputs: { guidance: "{{GUIDANCE}}", conditioning: ["3", 0] },
  },
  "4": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{NEGATIVE_PROMPT}}", clip: ["2", 1] },
  },
  "5": {
    class_type: "EmptyLatentImage",
    inputs: { width: "{{WIDTH}}", height: "{{HEIGHT}}", batch_size: 1 },
  },
  "6": {
    class_type: "KSampler",
    inputs: {
      seed: "{{SEED}}",
      steps: "{{STEPS}}",
      cfg: 1.0,
      sampler_name: "euler",
      scheduler: "simple",
      denoise: 1,
      model: ["13", 0],
      positive: ["3b", 0],
      negative: ["4", 0],
      latent_image: ["5", 0],
    },
  },
  "7": {
    class_type: "VAEDecode",
    inputs: { samples: ["6", 0], vae: ["1", 2] },
  },
  "8": {
    class_type: "SaveImage",
    inputs: { filename_prefix: "dramaflow_flux_pulid", images: ["7", 0] },
  },
};

/**
 * Vanilla ComfyUI Reference-Guided Flux T2I Template (works on 100% of servers without PuLID):
 * Encodes the @character reference portrait at high denoise (0.78) to anchor palette, skin tone & identity cues.
 */
export const FLUX_IMG2IMG_REF_COMFY_TEMPLATE: Record<string, unknown> = {
  "1": {
    class_type: "CheckpointLoaderSimple",
    inputs: { ckpt_name: "flux1-dev-fp8.safetensors" },
  },
  "2": {
    class_type: "LoraLoader",
    inputs: {
      lora_name: "{{LORA_NAME}}",
      strength_model: "{{LORA_STRENGTH}}",
      strength_clip: "{{LORA_STRENGTH}}",
      model: ["1", 0],
      clip: ["1", 1],
    },
  },
  "9": {
    class_type: "LoadImage",
    inputs: { image: "{{FACE_REF_IMAGE}}" },
  },
  "10": {
    class_type: "ImageScale",
    inputs: {
      image: ["9", 0],
      upscale_method: "lanczos",
      width: "{{WIDTH}}",
      height: "{{HEIGHT}}",
      crop: "center",
    },
  },
  "5": {
    class_type: "VAEEncode",
    inputs: { pixels: ["10", 0], vae: ["1", 2] },
  },
  "3": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{PROMPT}}", clip: ["2", 1] },
  },
  "4": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{NEGATIVE_PROMPT}}", clip: ["2", 1] },
  },
  "6": {
    class_type: "KSampler",
    inputs: {
      seed: "{{SEED}}",
      steps: "{{STEPS}}",
      cfg: 1.0,
      sampler_name: "euler",
      scheduler: "simple",
      denoise: "{{DENOISE_STRENGTH}}",
      model: ["2", 0],
      positive: ["3", 0],
      negative: ["4", 0],
      latent_image: ["5", 0],
    },
  },
  "7": {
    class_type: "VAEDecode",
    inputs: { samples: ["6", 0], vae: ["1", 2] },
  },
  "8": {
    class_type: "SaveImage",
    inputs: { filename_prefix: "dramaflow_flux_ref", images: ["7", 0] },
  },
};

/**
 * Built-in ComfyUI API Workflow Template for SDXL RealVisXL v5 Lightning (photorealistic 4-8 step T2I).
 */
export const SDXL_T2I_COMFY_TEMPLATE: Record<string, unknown> = {
  "1": {
    class_type: "CheckpointLoaderSimple",
    inputs: {
      ckpt_name: "SDXL/realvisxlV50_v50LightningBakedvae.safetensors",
    },
  },
  "2": {
    class_type: "LoraLoader",
    inputs: {
      lora_name: "{{LORA_NAME}}",
      strength_model: "{{LORA_STRENGTH}}",
      strength_clip: "{{LORA_STRENGTH}}",
      model: ["1", 0],
      clip: ["1", 1],
    },
  },
  "3": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{PROMPT}}", clip: ["2", 1] },
  },
  "4": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{NEGATIVE_PROMPT}}", clip: ["2", 1] },
  },
  "5": {
    class_type: "EmptyLatentImage",
    inputs: { width: "{{WIDTH}}", height: "{{HEIGHT}}", batch_size: 1 },
  },
  "6": {
    class_type: "KSampler",
    inputs: {
      seed: "{{SEED}}",
      steps: "{{STEPS}}",
      cfg: 2.0,
      sampler_name: "dpmpp_sde",
      scheduler: "karras",
      denoise: 1,
      model: ["2", 0],
      positive: ["3", 0],
      negative: ["4", 0],
      latent_image: ["5", 0],
    },
  },
  "7": {
    class_type: "VAEDecode",
    inputs: { samples: ["6", 0], vae: ["1", 2] },
  },
  "8": {
    class_type: "SaveImage",
    inputs: { filename_prefix: "dramaflow_sdxl_t2i", images: ["7", 0] },
  },
};

/**
 * Built-in ComfyUI API Workflow Template for Wan 2.2 14B MoE I2V + Optional 4-Step Lightning LoRA.
 * Matches native ComfyUI WanImageToVideo (positive/negative/vae/start_image) -> KSampler -> VAEDecode -> VHS_VideoCombine.
 */
export const WAN22_I2V_COMFY_TEMPLATE: Record<string, unknown> = {
  "10": {
    class_type: "UNETLoader",
    inputs: {
      unet_name: "wan2.2_i2v_14B_fp8.safetensors",
      weight_dtype: "fp8_e4m3fn",
    },
  },
  "11": {
    class_type: "CLIPLoader",
    inputs: { clip_name: "umt5_xxl_fp8_e4m3fn.safetensors", type: "wan" },
  },
  "11b": {
    class_type: "VAELoader",
    inputs: { vae_name: "wan_2.1_vae.safetensors" },
  },
  "12": {
    class_type: "LoadImage",
    inputs: { image: "{{INPUT_IMAGE}}" },
  },
  "13": {
    class_type: "LoraLoaderModelOnly",
    inputs: {
      lora_name: "{{LORA_NAME}}",
      strength_model: "{{LORA_STRENGTH}}",
      model: ["10", 0],
    },
  },
  "13s": {
    class_type: "ModelSamplingSD3",
    inputs: {
      model: ["13", 0],
      shift: 5.0,
    },
  },
  "14": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{PROMPT}}", clip: ["11", 0] },
  },
  "14b": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{NEGATIVE_PROMPT}}", clip: ["11", 0] },
  },
  "15": {
    class_type: "WanImageToVideo",
    inputs: {
      positive: ["14", 0],
      negative: ["14b", 0],
      vae: ["11b", 0],
      start_image: ["12", 0],
      width: "{{WIDTH}}",
      height: "{{HEIGHT}}",
      length: "{{FRAMES}}",
      batch_size: 1,
    },
  },
  "16": {
    class_type: "KSampler",
    inputs: {
      seed: "{{SEED}}",
      steps: "{{STEPS}}",
      cfg: "{{CFG}}",
      sampler_name: "uni_pc",
      scheduler: "simple",
      denoise: 1,
      model: ["13s", 0],
      positive: ["15", 0],
      negative: ["15", 1],
      latent_image: ["15", 2],
    },
  },
  "16b": {
    class_type: "VAEDecode",
    inputs: {
      samples: ["16", 0],
      vae: ["11b", 0],
    },
  },
  "17": {
    class_type: "VHS_VideoCombine",
    inputs: {
      images: ["16b", 0],
      frame_rate: "{{FPS}}",
      loop_count: 0,
      filename_prefix: "dramaflow_wan22",
      format: "video/h264-mp4",
      pix_fmt: "yuv420p",
      crf: 19,
      save_metadata: true,
      trim_to_audio: false,
      pingpong: false,
      save_output: true,
    },
  },
};

/**
 * Official ComfyUI Dual-Expert Wan 2.2 I2V 14B Workflow Builder (High-Noise -> Low-Noise handoff):
 * Uses separate High-Noise and Low-Noise 14B MoE UNETs, dual LightX2V 4-step LoRAs (or base 20-step),
 * `ModelSamplingSD3(shift=5.0)`, and chained `KSamplerAdvanced` passes (`0..splitStep` -> `splitStep..totalSteps`),
 * eliminating single-model 4-step first-frame noise and preserving character identity across motion.
 */
export function buildWan22DualExpertI2VWorkflow(params: {
  prompt: string;
  negativePrompt?: string;
  inputImage: string;
  width: number;
  height: number;
  frames: number;
  fps?: number;
  seed: number;
  useLightningLora?: boolean;
  highNoiseUnet?: string;
  lowNoiseUnet?: string;
  highNoiseLora?: string;
  lowNoiseLora?: string;
  shift?: number;
  totalSteps?: number;
  splitStep?: number;
  cfg?: number;
}): Record<string, unknown> {
  const useLightning = params.useLightningLora !== false;
  const highNoiseUnet =
    params.highNoiseUnet || "wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors";
  const lowNoiseUnet =
    params.lowNoiseUnet || "wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors";
  const highNoiseLora =
    params.highNoiseLora ??
    (useLightning
      ? "wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors"
      : "none");
  const lowNoiseLora =
    params.lowNoiseLora ??
    (useLightning
      ? "wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors"
      : "none");
  const shift = params.shift ?? 5.0;
  const totalSteps = params.totalSteps ?? (useLightning ? 4 : 20);
  const splitStep =
    params.splitStep ?? Math.max(1, Math.min(totalSteps - 1, Math.floor(totalSteps / 2)));
  const effectiveCfg = params.cfg ?? (useLightning ? 1.0 : 3.5);
  const seed = Math.max(0, Math.round(params.seed));

  return {
    "10h": {
      class_type: "UNETLoader",
      inputs: { unet_name: highNoiseUnet, weight_dtype: "fp8_e4m3fn" },
    },
    "13h": {
      class_type: "LoraLoaderModelOnly",
      inputs: {
        lora_name: highNoiseLora,
        strength_model: 1.0,
        model: ["10h", 0],
      },
    },
    "13hs": {
      class_type: "ModelSamplingSD3",
      inputs: { model: ["13h", 0], shift },
    },
    "10l": {
      class_type: "UNETLoader",
      inputs: { unet_name: lowNoiseUnet, weight_dtype: "fp8_e4m3fn" },
    },
    "13l": {
      class_type: "LoraLoaderModelOnly",
      inputs: {
        lora_name: lowNoiseLora,
        strength_model: 1.0,
        model: ["10l", 0],
      },
    },
    "13ls": {
      class_type: "ModelSamplingSD3",
      inputs: { model: ["13l", 0], shift },
    },
    "11": {
      class_type: "CLIPLoader",
      inputs: { clip_name: "umt5_xxl_fp8_e4m3fn.safetensors", type: "wan" },
    },
    "11b": {
      class_type: "VAELoader",
      inputs: { vae_name: "wan_2.1_vae.safetensors" },
    },
    "12": {
      class_type: "LoadImage",
      inputs: { image: params.inputImage },
    },
    "14": {
      class_type: "CLIPTextEncode",
      inputs: { text: params.prompt, clip: ["11", 0] },
    },
    "14b": {
      class_type: "CLIPTextEncode",
      inputs: {
        text:
          params.negativePrompt ||
          "expressionless static face, frozen mouth, blurry, distorted face, extra limbs, low quality, jump cut, sudden outfit change, flicker, morphing artifacts",
        clip: ["11", 0],
      },
    },
    "15": {
      class_type: "WanImageToVideo",
      inputs: {
        positive: ["14", 0],
        negative: ["14b", 0],
        vae: ["11b", 0],
        start_image: ["12", 0],
        width: params.width,
        height: params.height,
        length: params.frames,
        batch_size: 1,
      },
    },
    "16h": {
      class_type: "KSamplerAdvanced",
      inputs: {
        model: ["13hs", 0],
        add_noise: "enable",
        noise_seed: seed,
        steps: totalSteps,
        cfg: effectiveCfg,
        sampler_name: "euler",
        scheduler: "simple",
        positive: ["15", 0],
        negative: ["15", 1],
        latent_image: ["15", 2],
        start_at_step: 0,
        end_at_step: splitStep,
        return_with_leftover_noise: "enable",
      },
    },
    "16l": {
      class_type: "KSamplerAdvanced",
      inputs: {
        model: ["13ls", 0],
        add_noise: "disable",
        noise_seed: seed,
        steps: totalSteps,
        cfg: effectiveCfg,
        sampler_name: "euler",
        scheduler: "simple",
        positive: ["15", 0],
        negative: ["15", 1],
        latent_image: ["16h", 0],
        start_at_step: splitStep,
        end_at_step: totalSteps,
        return_with_leftover_noise: "disable",
      },
    },
    "16b": {
      class_type: "VAEDecode",
      inputs: { samples: ["16l", 0], vae: ["11b", 0] },
    },
    "17": {
      class_type: "VHS_VideoCombine",
      inputs: {
        images: ["16b", 0],
        frame_rate: params.fps ?? 16,
        loop_count: 0,
        filename_prefix: "dramaflow_wan22_dual",
        format: "video/h264-mp4",
        pix_fmt: "yuv420p",
        crf: 19,
        save_metadata: true,
        trim_to_audio: false,
        pingpong: false,
        save_output: true,
      },
    },
  };
}

/**
 * Built-in ComfyUI API Workflow Template for Wan 2.2 S2V 14B (Native Sound-to-Video Talking Acting).
 * Drives mouth, jaw, eyebrows, gaze, and head motion directly from Qwen3-TTS Chinese/English audio
 * using `AudioEncoderLoader` (`wav2vec2-chinese-base_fp32.safetensors`) + `WanSoundImageToVideo` @ 16fps.
 */
export const WAN22_S2V_COMFY_TEMPLATE: Record<string, unknown> = {
  "10": {
    class_type: "UNETLoader",
    inputs: {
      unet_name: "wan2.2_s2v_14B_fp8_scaled.safetensors",
      weight_dtype: "fp8_e4m3fn",
    },
  },
  "11": {
    class_type: "CLIPLoader",
    inputs: { clip_name: "umt5_xxl_fp8_e4m3fn.safetensors", type: "wan" },
  },
  "11b": {
    class_type: "VAELoader",
    inputs: { vae_name: "wan_2.1_vae.safetensors" },
  },
  "12": {
    class_type: "LoadImage",
    inputs: { image: "{{INPUT_IMAGE}}" },
  },
  "12b": {
    class_type: "LoadAudio",
    inputs: { audio: "{{INPUT_AUDIO}}" },
  },
  "12c": {
    class_type: "AudioEncoderLoader",
    inputs: { audio_encoder_name: "{{AUDIO_ENCODER}}" },
  },
  "12d": {
    class_type: "AudioEncoderEncode",
    inputs: {
      audio_encoder: ["12c", 0],
      audio: ["12b", 0],
    },
  },
  "13": {
    class_type: "LoraLoaderModelOnly",
    inputs: {
      lora_name: "{{LORA_NAME}}",
      strength_model: "{{LORA_STRENGTH}}",
      model: ["10", 0],
    },
  },
  "13s": {
    class_type: "ModelSamplingSD3",
    inputs: {
      model: ["13", 0],
      shift: 8.0,
    },
  },
  "14": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{PROMPT}}", clip: ["11", 0] },
  },
  "14b": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{NEGATIVE_PROMPT}}", clip: ["11", 0] },
  },
  "15": {
    class_type: "WanSoundImageToVideo",
    inputs: {
      positive: ["14", 0],
      negative: ["14b", 0],
      vae: ["11b", 0],
      width: "{{WIDTH}}",
      height: "{{HEIGHT}}",
      length: "{{FRAMES}}",
      batch_size: 1,
      audio_encoder_output: ["12d", 0],
      ref_image: ["12", 0],
    },
  },
  "16": {
    class_type: "KSampler",
    inputs: {
      seed: "{{SEED}}",
      steps: "{{STEPS}}",
      cfg: "{{CFG}}",
      sampler_name: "euler",
      scheduler: "simple",
      denoise: 1,
      model: ["13s", 0],
      positive: ["15", 0],
      negative: ["15", 1],
      latent_image: ["15", 2],
    },
  },
  "16b": {
    class_type: "VAEDecode",
    inputs: {
      samples: ["16", 0],
      vae: ["11b", 0],
    },
  },
  "17": {
    class_type: "VHS_VideoCombine",
    inputs: {
      images: ["16b", 0],
      audio: ["12b", 0],
      frame_rate: "{{FPS}}",
      loop_count: 0,
      filename_prefix: "dramaflow_wan22_s2v",
      format: "video/h264-mp4",
      pix_fmt: "yuv420p",
      crf: 19,
      save_metadata: true,
      trim_to_audio: false,
      pingpong: false,
      save_output: true,
    },
  },
};

/**
 * Built-in ComfyUI API Workflow Template for LTX-2 19B Distilled FP8 I2V.
 * Uses CheckpointLoaderSimple + LTXAVTextEncoderLoader (Gemma 3 12B) + LTXVConditioning + LTXVImgToVideo.
 */
export const LTX2_I2V_COMFY_TEMPLATE: Record<string, unknown> = {
  "10": {
    class_type: "CheckpointLoaderSimple",
    inputs: { ckpt_name: "ltx-2-19b-distilled-fp8.safetensors" },
  },
  "11": {
    class_type: "LTXAVTextEncoderLoader",
    inputs: {
      text_encoder: "gemma_3_12B_it_fp8_e4m3fn.safetensors",
      ckpt_name: "ltx-2-19b-distilled-fp8.safetensors",
      device: "default",
    },
  },
  "12": {
    class_type: "LoadImage",
    inputs: { image: "{{INPUT_IMAGE}}" },
  },
  "14": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{PROMPT}}", clip: ["11", 0] },
  },
  "14b": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{NEGATIVE_PROMPT}}", clip: ["11", 0] },
  },
  "14c": {
    class_type: "LTXVConditioning",
    inputs: {
      positive: ["14", 0],
      negative: ["14b", 0],
      frame_rate: "{{FPS}}",
    },
  },
  "15": {
    class_type: "LTXVImgToVideo",
    inputs: {
      positive: ["14c", 0],
      negative: ["14c", 1],
      vae: ["10", 2],
      image: ["12", 0],
      width: "{{WIDTH}}",
      height: "{{HEIGHT}}",
      length: "{{FRAMES}}",
      batch_size: 1,
      strength: 1.0,
    },
  },
  "16": {
    class_type: "KSampler",
    inputs: {
      seed: "{{SEED}}",
      steps: "{{STEPS}}",
      cfg: 1.0,
      sampler_name: "euler",
      scheduler: "simple",
      denoise: 1,
      model: ["10", 0],
      positive: ["15", 0],
      negative: ["15", 1],
      latent_image: ["15", 2],
    },
  },
  "16b": {
    class_type: "VAEDecode",
    inputs: {
      samples: ["16", 0],
      vae: ["10", 2],
    },
  },
  "17": {
    class_type: "VHS_VideoCombine",
    inputs: {
      images: ["16b", 0],
      frame_rate: "{{FPS}}",
      loop_count: 0,
      filename_prefix: "dramaflow_ltx2",
      format: "video/h264-mp4",
      pix_fmt: "yuv420p",
      crf: 19,
      save_metadata: true,
      trim_to_audio: false,
      pingpong: false,
      save_output: true,
    },
  },
};

const PLACEHOLDER_EXACT = /^\{\{([A-Z0-9_]+)\}\}$/;

/**
 * Built-in ComfyUI API Workflow Template for LatentSync 1.5 / 1.6 Lip-Sync.
 * Chains `VHS_LoadVideo` + `LoadAudio` -> `VideoLengthAdjuster` (exact 25fps audio/frame alignment)
 * -> `LatentSyncNode` -> `VHS_VideoCombine` (forced `pix_fmt: yuv420p` for 100% browser playback).
 */
export const LATENTSYNC_LIPSYNC_COMFY_TEMPLATE: Record<string, unknown> = {
  "20": {
    class_type: "VHS_LoadVideo",
    inputs: {
      video: "{{INPUT_VIDEO}}",
      force_rate: 25,
      custom_width: 0,
      custom_height: 0,
      frame_load_cap: 0,
      skip_first_frames: 0,
      select_every_nth: 1,
    },
  },
  "21": {
    class_type: "LoadAudio",
    inputs: { audio: "{{INPUT_AUDIO}}" },
  },
  "21b": {
    class_type: "VideoLengthAdjuster",
    inputs: {
      images: ["20", 0],
      audio: ["21", 0],
      mode: "pingpong",
      fps: 25,
      silent_padding_sec: 0.2,
    },
  },
  "22": {
    class_type: "LatentSyncNode",
    inputs: {
      images: ["21b", 0],
      audio: ["21b", 1],
      seed: "{{SEED}}",
      lips_expression: "{{SYNC_STRENGTH}}",
      inference_steps: "{{STEPS}}",
    },
  },
  "23": {
    class_type: "VHS_VideoCombine",
    inputs: {
      images: ["22", 0],
      audio: ["22", 1],
      frame_rate: "{{FPS}}",
      loop_count: 0,
      filename_prefix: "dramaflow_lipsync",
      format: "video/h264-mp4",
      pix_fmt: "yuv420p",
      crf: 19,
      save_metadata: true,
      trim_to_audio: false,
      pingpong: false,
      save_output: true,
    },
  },
};

/**
 * Built-in ComfyUI API Workflow Template for 4x-UltraSharp Super-Resolution + RIFE VFI Frame Interpolation.
 * Includes all required VHS_LoadVideo, RIFE VFI, and VHS_VideoCombine fields.
 */
export const RIFE_UPSCALE_COMFY_TEMPLATE: Record<string, unknown> = {
  "30": {
    class_type: "VHS_LoadVideo",
    inputs: {
      video: "{{INPUT_VIDEO}}",
      force_rate: 0,
      custom_width: 0,
      custom_height: 0,
      frame_load_cap: 0,
      skip_first_frames: 0,
      select_every_nth: 1,
    },
  },
  "31": {
    class_type: "UpscaleModelLoader",
    inputs: { model_name: "4x-UltraSharp.pth" },
  },
  "32": {
    class_type: "ImageUpscaleWithModel",
    inputs: { upscale_model: ["31", 0], image: ["30", 0] },
  },
  "33": {
    class_type: "RIFE VFI",
    inputs: {
      ckpt_name: "rife47.pth",
      frames: ["32", 0],
      clear_cache_after_n_frames: 10,
      multiplier: "{{SCALE_FACTOR}}",
      fast_mode: true,
      ensemble: true,
      scale_factor: 1.0,
    },
  },
  "34": {
    class_type: "VHS_VideoCombine",
    inputs: {
      images: ["33", 0],
      audio: ["30", 2],
      frame_rate: "{{TARGET_FPS}}",
      loop_count: 0,
      filename_prefix: "dramaflow_upscale",
      format: "video/h264-mp4",
      pix_fmt: "yuv420p",
      crf: 19,
      save_metadata: true,
      trim_to_audio: false,
      pingpong: false,
      save_output: true,
    },
  },
};

/**
 * Built-in ComfyUI API Workflow Template for Qwen3-TTS 1.7B Emotional Chinese Multi-Speaker Voice Acting.
 */
export const QWEN3_TTS_COMFY_TEMPLATE: Record<string, unknown> = {
  "40": {
    class_type: "FB_Qwen3TTSCustomVoice",
    inputs: {
      text: "{{TEXT}}",
      speaker: "{{SPEAKER}}",
      model_choice: "1.7B",
      device: "cuda",
      precision: "bf16",
      language: "{{LANGUAGE}}",
      seed: "{{SEED}}",
      instruct: "{{INSTRUCT}}",
      temperature: 0.95,
      top_p: 0.9,
      top_k: 40,
      repetition_penalty: 1.05,
      unload_model_after_generate: false,
    },
  },
  "41": {
    class_type: "SaveAudioMP3",
    inputs: {
      audio: ["40", 0],
      filename_prefix: "dramaflow_qwen3_tts",
      quality: "V0",
    },
  },
};

/**
 * Built-in ComfyUI API Workflow Template for Qwen3-TTS 1.7B VoiceDesign
 * (pure natural-language voice timbre + emotion acting without being limited to fixed speakers).
 */
export const QWEN3_TTS_VOICE_DESIGN_COMFY_TEMPLATE: Record<string, unknown> = {
  "40": {
    class_type: "FB_Qwen3TTSVoiceDesign",
    inputs: {
      text: "{{TEXT}}",
      instruct: "{{INSTRUCT}}",
      model_choice: "1.7B",
      device: "cuda",
      precision: "bf16",
      language: "{{LANGUAGE}}",
      seed: "{{SEED}}",
      temperature: 0.92,
      top_p: 0.9,
      top_k: 40,
      repetition_penalty: 1.05,
      unload_model_after_generate: false,
    },
  },
  "41": {
    class_type: "SaveAudioMP3",
    inputs: {
      audio: ["40", 0],
      filename_prefix: "dramaflow_qwen3_vd",
      quality: "V0",
    },
  },
};

/**
 * Built-in ComfyUI API Workflow Template for Qwen-Image 2512 FP8 + 8-Step Lightning.
 * Native Chinese & English bilingual understanding (Qwen2.5-VL 7B) with vastly higher East Asian
 * facial diversity across ages/bone structures than Flux.1 Dev.
 */
export const QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE: Record<string, unknown> = {
  "1": {
    class_type: "UNETLoader",
    inputs: {
      unet_name: "qwen_image_2512_fp8_e4m3fn.safetensors",
      weight_dtype: "fp8_e4m3fn",
    },
  },
  "1b": {
    class_type: "LoraLoaderModelOnly",
    inputs: {
      lora_name: "Qwen-Image-Lightning-8steps-V2.0.safetensors",
      strength_model: 1.0,
      model: ["1", 0],
    },
  },
  "1c": {
    class_type: "ModelSamplingAuraFlow",
    inputs: {
      model: ["1b", 0],
      shift: 3.1,
    },
  },
  "2": {
    class_type: "CLIPLoader",
    inputs: {
      clip_name: "qwen_2.5_vl_7b_fp8_scaled.safetensors",
      type: "qwen_image",
    },
  },
  "2b": {
    class_type: "VAELoader",
    inputs: { vae_name: "qwen_image_vae.safetensors" },
  },
  "3": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{PROMPT}}", clip: ["2", 0] },
  },
  "4": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{NEGATIVE_PROMPT}}", clip: ["2", 0] },
  },
  "5": {
    class_type: "EmptySD3LatentImage",
    inputs: { width: "{{WIDTH}}", height: "{{HEIGHT}}", batch_size: 1 },
  },
  "6": {
    class_type: "KSampler",
    inputs: {
      seed: "{{SEED}}",
      steps: "{{STEPS}}",
      cfg: 1.0,
      sampler_name: "euler",
      scheduler: "simple",
      denoise: 1,
      model: ["1c", 0],
      positive: ["3", 0],
      negative: ["4", 0],
      latent_image: ["5", 0],
    },
  },
  "7": {
    class_type: "VAEDecode",
    inputs: { samples: ["6", 0], vae: ["2b", 0] },
  },
  "8": {
    class_type: "SaveImage",
    inputs: { filename_prefix: "dramaflow_qwen2512", images: ["7", 0] },
  },
};

/**
 * Dynamic ComfyUI Workflow Builder for Qwen-Image-Edit 2511 Multi-Reference Composition (1 to 3 reference images).
 * Supports:
 * - 1-image identity-locked outfit change (`image1` = character base portrait)
 * - 2-image two-character co-presence (`image1` = Char A, `image2` = Char B)
 * - 3-image full scene lock (`image1` = Char A, `image2` = Char B, `image3` = Scene concept art)
 */
export function buildQwenImageEditMultiRefWorkflow(params: {
  image1: string;
  image2?: string;
  image3?: string;
  prompt: string;
  negativePrompt?: string;
  width: number;
  height: number;
  seed: number;
  steps?: number;
  use8StepLora?: boolean;
}): Record<string, unknown> {
  const loraFilename = params.use8StepLora
    ? "Qwen-Image-Edit-2511-Lightning-8steps-V1.0-bf16.safetensors"
    : "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors";
  const effectiveSteps = params.steps ?? (params.use8StepLora ? 8 : 4);
  const wf: Record<string, unknown> = {
    "1": {
      class_type: "UNETLoader",
      inputs: {
        unet_name: "qwen_image_edit_2511_fp8_fix_by_FeiHou.safetensors",
        weight_dtype: "fp8_e4m3fn",
      },
    },
    "1b": {
      class_type: "LoraLoaderModelOnly",
      inputs: {
        lora_name: loraFilename,
        strength_model: 1.0,
        model: ["1", 0],
      },
    },
    "1c": {
      class_type: "ModelSamplingAuraFlow",
      inputs: {
        model: ["1b", 0],
        shift: 3.1,
      },
    },
    "1d": {
      class_type: "CFGNorm",
      inputs: {
        model: ["1c", 0],
        strength: 1.0,
        pre_cfg: false,
      },
    },
    "2": {
      class_type: "CLIPLoader",
      inputs: {
        clip_name: "qwen_2.5_vl_7b_fp8_scaled.safetensors",
        type: "qwen_image",
      },
    },
    "2b": {
      class_type: "VAELoader",
      inputs: { vae_name: "qwen_image_vae.safetensors" },
    },
    "10": {
      class_type: "LoadImage",
      inputs: { image: params.image1 },
    },
    "10s": {
      class_type: "ImageScaleToTotalPixels",
      inputs: {
        image: ["10", 0],
        upscale_method: "lanczos",
        megapixels: 1.0,
        resolution_steps: 1,
      },
    },
  };

  const posInputs: Record<string, unknown> = {
    clip: ["2", 0],
    vae: ["2b", 0],
    prompt: params.prompt,
    image1: ["10s", 0],
  };
  const negInputs: Record<string, unknown> = {
    clip: ["2", 0],
    vae: ["2b", 0],
    prompt:
      params.negativePrompt ||
      "变形人脸，换脸，串脸，相同面孔，多余肢体，动漫，卡通，低画质，模糊，水印",
    image1: ["10s", 0],
  };

  if (params.image2) {
    wf["11"] = {
      class_type: "LoadImage",
      inputs: { image: params.image2 },
    };
    wf["11s"] = {
      class_type: "ImageScaleToTotalPixels",
      inputs: {
        image: ["11", 0],
        upscale_method: "lanczos",
        megapixels: 1.0,
        resolution_steps: 1,
      },
    };
    posInputs.image2 = ["11s", 0];
    negInputs.image2 = ["11s", 0];
  }
  if (params.image3) {
    wf["12"] = {
      class_type: "LoadImage",
      inputs: { image: params.image3 },
    };
    wf["12s"] = {
      class_type: "ImageScaleToTotalPixels",
      inputs: {
        image: ["12", 0],
        upscale_method: "lanczos",
        megapixels: 1.0,
        resolution_steps: 1,
      },
    };
    posInputs.image3 = ["12s", 0];
    negInputs.image3 = ["12s", 0];
  }

  wf["3"] = { class_type: "TextEncodeQwenImageEditPlus", inputs: posInputs };
  wf["4"] = { class_type: "TextEncodeQwenImageEditPlus", inputs: negInputs };
  wf["3r"] = {
    class_type: "FluxKontextMultiReferenceLatentMethod",
    inputs: {
      conditioning: ["3", 0],
      reference_latents_method: "index_timestep_zero",
    },
  };
  wf["4r"] = {
    class_type: "FluxKontextMultiReferenceLatentMethod",
    inputs: {
      conditioning: ["4", 0],
      reference_latents_method: "index_timestep_zero",
    },
  };
  wf["5"] = {
    class_type: "EmptySD3LatentImage",
    inputs: { width: params.width, height: params.height, batch_size: 1 },
  };
  wf["6"] = {
    class_type: "KSampler",
    inputs: {
      seed: Math.max(0, Math.round(params.seed)),
      steps: effectiveSteps,
      cfg: 1.0,
      sampler_name: "euler",
      scheduler: "simple",
      denoise: 1,
      model: ["1d", 0],
      positive: ["3r", 0],
      negative: ["4r", 0],
      latent_image: ["5", 0],
    },
  };
  wf["7"] = {
    class_type: "VAEDecode",
    inputs: { samples: ["6", 0], vae: ["2b", 0] },
  };
  wf["8"] = {
    class_type: "SaveImage",
    inputs: { filename_prefix: "dramaflow_qwen_edit", images: ["7", 0] },
  };

  return wf;
}

/**
 * Built-in ComfyUI API Workflow Template for Wan 2.1 FLF2V 14B (Two-Image Start + End Keyframe Video).
 */
export const WAN21_FLF2V_COMFY_TEMPLATE: Record<string, unknown> = {
  "10": {
    class_type: "UNETLoader",
    inputs: {
      unet_name: "wan2.1_flf2v_720p_14B_fp16.safetensors",
      weight_dtype: "fp8_e4m3fn",
    },
  },
  "11": {
    class_type: "CLIPLoader",
    inputs: { clip_name: "umt5_xxl_fp8_e4m3fn.safetensors", type: "wan" },
  },
  "11b": {
    class_type: "VAELoader",
    inputs: { vae_name: "wan_2.1_vae.safetensors" },
  },
  "11c": {
    class_type: "CLIPVisionLoader",
    inputs: { clip_name: "clip_vision_h.safetensors" },
  },
  "12": {
    class_type: "LoadImage",
    inputs: { image: "{{INPUT_IMAGE}}" },
  },
  "12b": {
    class_type: "LoadImage",
    inputs: { image: "{{END_IMAGE}}" },
  },
  "12c": {
    class_type: "CLIPVisionEncode",
    inputs: {
      clip_vision: ["11c", 0],
      image: ["12", 0],
      crop: "center",
    },
  },
  "12d": {
    class_type: "CLIPVisionEncode",
    inputs: {
      clip_vision: ["11c", 0],
      image: ["12b", 0],
      crop: "center",
    },
  },
  "13": {
    class_type: "LoraLoaderModelOnly",
    inputs: {
      lora_name: "{{LORA_NAME}}",
      strength_model: "{{LORA_STRENGTH}}",
      model: ["10", 0],
    },
  },
  "13s": {
    class_type: "ModelSamplingSD3",
    inputs: {
      model: ["13", 0],
      shift: 5.0,
    },
  },
  "14": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{PROMPT}}", clip: ["11", 0] },
  },
  "14b": {
    class_type: "CLIPTextEncode",
    inputs: { text: "{{NEGATIVE_PROMPT}}", clip: ["11", 0] },
  },
  "15": {
    class_type: "WanFirstLastFrameToVideo",
    inputs: {
      positive: ["14", 0],
      negative: ["14b", 0],
      vae: ["11b", 0],
      clip_vision_start_image: ["12c", 0],
      clip_vision_end_image: ["12d", 0],
      start_image: ["12", 0],
      end_image: ["12b", 0],
      width: "{{WIDTH}}",
      height: "{{HEIGHT}}",
      length: "{{FRAMES}}",
      batch_size: 1,
    },
  },
  "16": {
    class_type: "KSampler",
    inputs: {
      seed: "{{SEED}}",
      steps: "{{STEPS}}",
      cfg: "{{CFG}}",
      sampler_name: "uni_pc",
      scheduler: "simple",
      denoise: 1,
      model: ["13s", 0],
      positive: ["15", 0],
      negative: ["15", 1],
      latent_image: ["15", 2],
    },
  },
  "16b": {
    class_type: "VAEDecode",
    inputs: { samples: ["16", 0], vae: ["11b", 0] },
  },
  "17": {
    class_type: "VHS_VideoCombine",
    inputs: {
      images: ["16b", 0],
      frame_rate: "{{FPS}}",
      loop_count: 0,
      filename_prefix: "dramaflow_wan_flf2v",
      format: "video/h264-mp4",
      pix_fmt: "yuv420p",
      crf: 19,
      save_metadata: true,
      trim_to_audio: false,
      pingpong: false,
      save_output: true,
    },
  },
};

/**
 * Dynamic ComfyUI Workflow Builder for Wan 2.1 VACE 14B Multi-Reference Image-to-Video.
 * Normalizes 1..N reference images (Character A + Character B + Scene) to target dimensions,
 * batches them via `ImageBatch`, and feeds them into `WanVaceToVideo(reference_image)`.
 */
export function buildWanVaceMultiRefWorkflow(params: {
  referenceImages: string[];
  prompt: string;
  negativePrompt?: string;
  width: number;
  height: number;
  frames: number;
  fps?: number;
  seed: number;
  steps?: number;
  cfg?: number;
  loraName?: string;
  loraStrength?: number;
}): Record<string, unknown> {
  const refs = params.referenceImages.slice(0, 4);
  if (refs.length === 0) {
    throw new Error("Wan VACE 多图生视频至少需要 1 张参考图");
  }

  const wf: Record<string, unknown> = {
    "10": {
      class_type: "UNETLoader",
      inputs: {
        unet_name: "wan2.1_vace_14B_fp16.safetensors",
        weight_dtype: "fp8_e4m3fn",
      },
    },
    "11": {
      class_type: "CLIPLoader",
      inputs: { clip_name: "umt5_xxl_fp8_e4m3fn.safetensors", type: "wan" },
    },
    "11b": {
      class_type: "VAELoader",
      inputs: { vae_name: "wan_2.1_vae.safetensors" },
    },
    "13": {
      class_type: "LoraLoaderModelOnly",
      inputs: {
        lora_name: params.loraName || "none",
        strength_model: params.loraStrength ?? 1.0,
        model: ["10", 0],
      },
    },
    "13s": {
      class_type: "ModelSamplingSD3",
      inputs: {
        model: ["13", 0],
        shift: 5.0,
      },
    },
    "14": {
      class_type: "CLIPTextEncode",
      inputs: { text: params.prompt, clip: ["11", 0] },
    },
    "14b": {
      class_type: "CLIPTextEncode",
      inputs: {
        text:
          params.negativePrompt ||
          "blurry, distorted face, extra limbs, low quality, jump cut, flicker",
        clip: ["11", 0],
      },
    },
  };

  let batchedRefSlot: [string, number] = ["20s", 0];
  refs.forEach((imgName, idx) => {
    const loadId = String(20 + idx);
    const scaleId = `${loadId}s`;
    wf[loadId] = {
      class_type: "LoadImage",
      inputs: { image: imgName },
    };
    wf[scaleId] = {
      class_type: "ImageScale",
      inputs: {
        image: [loadId, 0],
        upscale_method: "lanczos",
        width: params.width,
        height: params.height,
        crop: "center",
      },
    };
    if (idx === 0) {
      batchedRefSlot = [scaleId, 0];
    } else {
      const batchId = `20b_${idx}`;
      wf[batchId] = {
        class_type: "ImageBatch",
        inputs: {
          image1: batchedRefSlot,
          image2: [scaleId, 0],
        },
      };
      batchedRefSlot = [batchId, 0];
    }
  });

  wf["15"] = {
    class_type: "WanVaceToVideo",
    inputs: {
      positive: ["14", 0],
      negative: ["14b", 0],
      vae: ["11b", 0],
      width: params.width,
      height: params.height,
      length: params.frames,
      batch_size: 1,
      strength: 1.0,
      reference_image: batchedRefSlot,
    },
  };
  wf["16"] = {
    class_type: "KSampler",
    inputs: {
      seed: Math.max(0, Math.round(params.seed)),
      steps: params.steps ?? 20,
      cfg: params.cfg ?? 4.0,
      sampler_name: "uni_pc",
      scheduler: "simple",
      denoise: 1,
      model: ["13s", 0],
      positive: ["15", 0],
      negative: ["15", 1],
      latent_image: ["15", 2],
    },
  };
  wf["16b"] = {
    class_type: "VAEDecode",
    inputs: { samples: ["16", 0], vae: ["11b", 0] },
  };
  wf["17"] = {
    class_type: "VHS_VideoCombine",
    inputs: {
      images: ["16b", 0],
      frame_rate: params.fps ?? 16,
      loop_count: 0,
      filename_prefix: "dramaflow_wan_vace",
      format: "video/h264-mp4",
      pix_fmt: "yuv420p",
      crf: 19,
      save_metadata: true,
      trim_to_audio: false,
      pingpong: false,
      save_output: true,
    },
  };

  return wf;
}

/**
 * QwenMultiangle + Qwen-Image-Edit 2511 Re-Shoot Workflow Builder:
 * Preserves identical set lighting, characters & props while shifting camera angle (azimuth/elevation/zoom).
 */
export function buildQwenMultiangleReshootWorkflow(params: {
  sourceImage: string;
  prompt: string;
  negativePrompt?: string;
  horizontalAngle?: number;
  verticalAngle?: number;
  zoom?: number;
  width: number;
  height: number;
  seed: number;
  steps?: number;
  use8StepLora?: boolean;
}): Record<string, unknown> {
  const loraFilename = params.use8StepLora
    ? "Qwen-Image-Edit-2511-Lightning-8steps-V1.0-bf16.safetensors"
    : "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors";
  const effectiveSteps = params.steps ?? (params.use8StepLora ? 8 : 4);

  return {
    "1": {
      class_type: "UNETLoader",
      inputs: {
        unet_name: "qwen_image_edit_2511_fp8_fix_by_FeiHou.safetensors",
        weight_dtype: "fp8_e4m3fn",
      },
    },
    "1b": {
      class_type: "LoraLoaderModelOnly",
      inputs: {
        lora_name: loraFilename,
        strength_model: 1.0,
        model: ["1", 0],
      },
    },
    "1c": {
      class_type: "ModelSamplingAuraFlow",
      inputs: { model: ["1b", 0], shift: 3.1 },
    },
    "1d": {
      class_type: "CFGNorm",
      inputs: { model: ["1c", 0], strength: 1.0, pre_cfg: false },
    },
    "2": {
      class_type: "CLIPLoader",
      inputs: {
        clip_name: "qwen_2.5_vl_7b_fp8_scaled.safetensors",
        type: "qwen_image",
      },
    },
    "2b": {
      class_type: "VAELoader",
      inputs: { vae_name: "qwen_image_vae.safetensors" },
    },
    "10": {
      class_type: "LoadImage",
      inputs: { image: params.sourceImage },
    },
    "10s": {
      class_type: "ImageScaleToTotalPixels",
      inputs: {
        image: ["10", 0],
        upscale_method: "lanczos",
        megapixels: 1.0,
        resolution_steps: 1,
      },
    },
    "20": {
      class_type: "QwenMultiangleCameraNode",
      inputs: {
        horizontal_angle: Math.max(
          0,
          Math.min(360, Math.round(params.horizontalAngle ?? 35))
        ),
        vertical_angle: Math.max(
          -30,
          Math.min(60, Math.round(params.verticalAngle ?? 0))
        ),
        zoom: Math.max(0, Math.min(10, params.zoom ?? 5)),
        default_prompts: true,
        camera_view: false,
        image: ["10s", 0],
      },
    },
    "21": {
      class_type: "StringConcatenate",
      inputs: {
        string_a: ["20", 0],
        string_b: params.prompt,
        delimiter: "，",
      },
    },
    "3": {
      class_type: "TextEncodeQwenImageEditPlus",
      inputs: {
        clip: ["2", 0],
        vae: ["2b", 0],
        prompt: ["21", 0],
        image1: ["10s", 0],
      },
    },
    "4": {
      class_type: "TextEncodeQwenImageEditPlus",
      inputs: {
        clip: ["2", 0],
        vae: ["2b", 0],
        prompt:
          params.negativePrompt ||
          "分屏，多格，变形人脸，换脸，道具形状改变，低画质，模糊，水印",
        image1: ["10s", 0],
      },
    },
    "3r": {
      class_type: "FluxKontextMultiReferenceLatentMethod",
      inputs: {
        conditioning: ["3", 0],
        reference_latents_method: "index_timestep_zero",
      },
    },
    "4r": {
      class_type: "FluxKontextMultiReferenceLatentMethod",
      inputs: {
        conditioning: ["4", 0],
        reference_latents_method: "index_timestep_zero",
      },
    },
    "5": {
      class_type: "EmptySD3LatentImage",
      inputs: { width: params.width, height: params.height, batch_size: 1 },
    },
    "6": {
      class_type: "KSampler",
      inputs: {
        seed: Math.max(0, Math.round(params.seed)),
        steps: effectiveSteps,
        cfg: 1.0,
        sampler_name: "euler",
        scheduler: "simple",
        denoise: 1,
        model: ["1d", 0],
        positive: ["3r", 0],
        negative: ["4r", 0],
        latent_image: ["5", 0],
      },
    },
    "7": {
      class_type: "VAEDecode",
      inputs: { samples: ["6", 0], vae: ["2b", 0] },
    },
    "8": {
      class_type: "SaveImage",
      inputs: {
        filename_prefix: "dramaflow_qwen_multiangle",
        images: ["7", 0],
      },
    },
  };
}

/**
 * Unbounded Single-Shot Latent Continuation Workflow (`WanSoundImageToVideo` -> N × `WanSoundImageToVideoExtend`):
 * - Within a chunk (up to 4 segments), previous KSampler `LATENT` feeds directly into the next `WanSoundImageToVideoExtend.video_latent`
 *   with ZERO VAE decode/re-encode degradation.
 * - Across super-chunks (> 4 segments, e.g. 30s..300s+), `initTailImage` seeds the chunk's initial `video_latent` via `VAEEncode`
 *   while `ref_image` ALWAYS stays anchored to the crisp original T2I keyframe so identity & wardrobe never drift!
 */
export function buildWan22S2VChainedExtendWorkflow(params: {
  refImage: string;
  initTailImage?: string;
  segments: Array<{
    audio: string;
    prompt: string;
    frames: number;
    seed: number;
  }>;
  negativePrompt?: string;
  width: number;
  height: number;
  fps?: number;
  steps?: number;
  cfg?: number;
  loraName?: string;
  loraStrength?: number;
  audioEncoder?: string;
}): Record<string, unknown> {
  const segs = params.segments.length > 0 ? params.segments : [];
  const effectiveCfg = params.cfg ?? 1.0;
  const effectiveSteps = params.steps ?? 4;
  const effectiveFps = params.fps ?? 16;
  const negPrompt =
    params.negativePrompt ||
    "closed mouth while talking, silent static face, expressionless, blurry, distorted face, extra limbs, low quality, jump cut, flicker, morphing artifacts";

  const wf: Record<string, unknown> = {
    "10": {
      class_type: "UNETLoader",
      inputs: {
        unet_name: "wan2.2_s2v_14B_fp8_scaled.safetensors",
        weight_dtype: "fp8_e4m3fn",
      },
    },
    "11": {
      class_type: "CLIPLoader",
      inputs: { clip_name: "umt5_xxl_fp8_e4m3fn.safetensors", type: "wan" },
    },
    "11b": {
      class_type: "VAELoader",
      inputs: { vae_name: "wan_2.1_vae.safetensors" },
    },
    "12": {
      class_type: "LoadImage",
      inputs: { image: params.refImage },
    },
    "12c": {
      class_type: "AudioEncoderLoader",
      inputs: {
        audio_encoder_name:
          params.audioEncoder || "wav2vec2_large_english_fp16.safetensors",
      },
    },
    "13": {
      class_type: "LoraLoaderModelOnly",
      inputs: {
        lora_name: params.loraName || "none",
        strength_model: params.loraStrength ?? 1.0,
        model: ["10", 0],
      },
    },
    "13s": {
      class_type: "ModelSamplingSD3",
      inputs: { model: ["13", 0], shift: 8.0 },
    },
    "14b": {
      class_type: "CLIPTextEncode",
      inputs: { text: negPrompt, clip: ["11", 0] },
    },
  };

  let initLatentRef: [string, number] | null = null;
  if (params.initTailImage) {
    wf["12t"] = {
      class_type: "LoadImage",
      inputs: { image: params.initTailImage },
    };
    wf["12tv"] = {
      class_type: "VAEEncode",
      inputs: { pixels: ["12t", 0], vae: ["11b", 0] },
    };
    initLatentRef = ["12tv", 0];
  }

  let prevLatentRef: [string, number] | null = initLatentRef;
  let combinedImagesRef: [string, number] | null = null;

  segs.forEach((seg, idx) => {
    const pfx = `seg${idx}_`;
    const loadAudId = `${pfx}aud`;
    const encAudId = `${pfx}aenc`;
    const posId = `${pfx}pos`;
    const s2vId = `${pfx}s2v`;
    const sampId = `${pfx}samp`;
    const decId = `${pfx}dec`;

    wf[loadAudId] = {
      class_type: "LoadAudio",
      inputs: { audio: seg.audio },
    };
    wf[encAudId] = {
      class_type: "AudioEncoderEncode",
      inputs: { audio_encoder: ["12c", 0], audio: [loadAudId, 0] },
    };
    wf[posId] = {
      class_type: "CLIPTextEncode",
      inputs: { text: seg.prompt, clip: ["11", 0] },
    };

    if (idx === 0 && !prevLatentRef) {
      wf[s2vId] = {
        class_type: "WanSoundImageToVideo",
        inputs: {
          positive: [posId, 0],
          negative: ["14b", 0],
          vae: ["11b", 0],
          width: params.width,
          height: params.height,
          length: seg.frames,
          batch_size: 1,
          audio_encoder_output: [encAudId, 0],
          ref_image: ["12", 0],
        },
      };
    } else {
      wf[s2vId] = {
        class_type: "WanSoundImageToVideoExtend",
        inputs: {
          positive: [posId, 0],
          negative: ["14b", 0],
          vae: ["11b", 0],
          length: seg.frames,
          video_latent: prevLatentRef!,
          audio_encoder_output: [encAudId, 0],
          ref_image: ["12", 0],
        },
      };
    }

    wf[sampId] = {
      class_type: "KSampler",
      inputs: {
        seed: Math.max(0, Math.round(seg.seed)),
        steps: effectiveSteps,
        cfg: effectiveCfg,
        sampler_name: "euler",
        scheduler: "simple",
        denoise: 1,
        model: ["13s", 0],
        positive: [s2vId, 0],
        negative: [s2vId, 1],
        latent_image: [s2vId, 2],
      },
    };
    prevLatentRef = [sampId, 0];

    wf[decId] = {
      class_type: "VAEDecode",
      inputs: { samples: [sampId, 0], vae: ["11b", 0] },
    };

    if (!combinedImagesRef) {
      combinedImagesRef = [decId, 0];
    } else {
      const batchId = `${pfx}batch`;
      wf[batchId] = {
        class_type: "ImageBatch",
        inputs: {
          image1: combinedImagesRef,
          image2: [decId, 0],
        },
      };
      combinedImagesRef = [batchId, 0];
    }
  });

  wf["17"] = {
    class_type: "VHS_VideoCombine",
    inputs: {
      images: combinedImagesRef ?? ["12", 0],
      frame_rate: effectiveFps,
      loop_count: 0,
      filename_prefix: "dramaflow_wan22_s2v_extend",
      format: "video/h264-mp4",
      pix_fmt: "yuv420p",
      crf: 19,
      save_metadata: true,
      trim_to_audio: false,
      pingpong: false,
      save_output: true,
    },
  };

  return wf;
}

const CAMERA_MOVE_TO_WAN_POSE: Record<
  "推镜" | "拉镜" | "左摇" | "右摇" | "环绕" | "固定",
  string
> = {
  推镜: "Zoom In",
  拉镜: "Zoom Out",
  左摇: "Pan Left",
  右摇: "Pan Right",
  环绕: "ClockWise (CW)",
  固定: "Static",
};

/**
 * Wan 2.2 Fun Camera 14B Dual-Expert 3D Camera Trajectory I2V Builder:
 * Drives authentic 3D perspective camera motion (dolly zoom-in/out, pan left/right, orbit)
 * via `WanCameraEmbedding` + `WanCameraImageToVideo` + High/Low-Noise MoE UNETs.
 */
export function buildWan22FunCameraDualExpertWorkflow(params: {
  prompt: string;
  negativePrompt?: string;
  inputImage: string;
  cameraMove: "推镜" | "拉镜" | "左摇" | "右摇" | "环绕" | "固定";
  cameraSpeed?: number;
  width: number;
  height: number;
  frames: number;
  fps?: number;
  seed: number;
  useLightningLora?: boolean;
  highNoiseUnet?: string;
  lowNoiseUnet?: string;
  highNoiseLora?: string;
  lowNoiseLora?: string;
  shift?: number;
  totalSteps?: number;
  splitStep?: number;
  cfg?: number;
}): Record<string, unknown> {
  const useLightning = params.useLightningLora !== false;
  const highNoiseUnet =
    params.highNoiseUnet || "wan2.2_fun_camera_high_noise_14B_fp8_scaled.safetensors";
  const lowNoiseUnet =
    params.lowNoiseUnet || "wan2.2_fun_camera_low_noise_14B_fp8_scaled.safetensors";
  const highNoiseLora =
    params.highNoiseLora ??
    (useLightning
      ? "wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors"
      : "none");
  const lowNoiseLora =
    params.lowNoiseLora ??
    (useLightning
      ? "wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors"
      : "none");
  const shift = params.shift ?? 5.0;
  const totalSteps = params.totalSteps ?? (useLightning ? 4 : 20);
  const splitStep =
    params.splitStep ?? Math.max(1, Math.min(totalSteps - 1, Math.floor(totalSteps / 2)));
  const effectiveCfg = params.cfg ?? (useLightning ? 1.0 : 4.0);
  const seed = Math.max(0, Math.round(params.seed));
  const cameraPose = CAMERA_MOVE_TO_WAN_POSE[params.cameraMove] ?? "Zoom In";
  const speed = Math.max(0.1, Math.min(10, params.cameraSpeed ?? 0.55));

  return {
    "10h": {
      class_type: "UNETLoader",
      inputs: { unet_name: highNoiseUnet, weight_dtype: "fp8_e4m3fn" },
    },
    "13h": {
      class_type: "LoraLoaderModelOnly",
      inputs: {
        lora_name: highNoiseLora,
        strength_model: 1.0,
        model: ["10h", 0],
      },
    },
    "13hs": {
      class_type: "ModelSamplingSD3",
      inputs: { model: ["13h", 0], shift },
    },
    "10l": {
      class_type: "UNETLoader",
      inputs: { unet_name: lowNoiseUnet, weight_dtype: "fp8_e4m3fn" },
    },
    "13l": {
      class_type: "LoraLoaderModelOnly",
      inputs: {
        lora_name: lowNoiseLora,
        strength_model: 1.0,
        model: ["10l", 0],
      },
    },
    "13ls": {
      class_type: "ModelSamplingSD3",
      inputs: { model: ["13l", 0], shift },
    },
    "11": {
      class_type: "CLIPLoader",
      inputs: { clip_name: "umt5_xxl_fp8_e4m3fn.safetensors", type: "wan" },
    },
    "11b": {
      class_type: "VAELoader",
      inputs: { vae_name: "wan_2.1_vae.safetensors" },
    },
    "12": {
      class_type: "LoadImage",
      inputs: { image: params.inputImage },
    },
    "14": {
      class_type: "CLIPTextEncode",
      inputs: { text: params.prompt, clip: ["11", 0] },
    },
    "14b": {
      class_type: "CLIPTextEncode",
      inputs: {
        text:
          params.negativePrompt ||
          "blurry, distorted face, prop morphing, camera shake jitter, extra limbs, low quality, jump cut, flicker",
        clip: ["11", 0],
      },
    },
    "15c": {
      class_type: "WanCameraEmbedding",
      inputs: {
        camera_pose: cameraPose,
        width: params.width,
        height: params.height,
        length: params.frames,
        speed,
        fx: 0.5,
        fy: 0.5,
        cx: 0.5,
        cy: 0.5,
      },
    },
    "15": {
      class_type: "WanCameraImageToVideo",
      inputs: {
        positive: ["14", 0],
        negative: ["14b", 0],
        vae: ["11b", 0],
        start_image: ["12", 0],
        camera_conditions: ["15c", 0],
        width: params.width,
        height: params.height,
        length: params.frames,
        batch_size: 1,
      },
    },
    "16h": {
      class_type: "KSamplerAdvanced",
      inputs: {
        model: ["13hs", 0],
        add_noise: "enable",
        noise_seed: seed,
        steps: totalSteps,
        cfg: effectiveCfg,
        sampler_name: "euler",
        scheduler: "simple",
        positive: ["15", 0],
        negative: ["15", 1],
        latent_image: ["15", 2],
        start_at_step: 0,
        end_at_step: splitStep,
        return_with_leftover_noise: "enable",
      },
    },
    "16l": {
      class_type: "KSamplerAdvanced",
      inputs: {
        model: ["13ls", 0],
        add_noise: "disable",
        noise_seed: seed,
        steps: totalSteps,
        cfg: effectiveCfg,
        sampler_name: "euler",
        scheduler: "simple",
        positive: ["15", 0],
        negative: ["15", 1],
        latent_image: ["16h", 0],
        start_at_step: splitStep,
        end_at_step: 10000,
        return_with_leftover_noise: "disable",
      },
    },
    "16b": {
      class_type: "VAEDecode",
      inputs: { samples: ["16l", 0], vae: ["11b", 0] },
    },
    "17": {
      class_type: "VHS_VideoCombine",
      inputs: {
        images: ["16b", 0],
        frame_rate: params.fps ?? 16,
        loop_count: 0,
        filename_prefix: "dramaflow_wan22_funcamera",
        format: "video/h264-mp4",
        pix_fmt: "yuv420p",
        crf: 19,
        save_metadata: true,
        trim_to_audio: false,
        pingpong: false,
        save_output: true,
      },
    },
  };
}

const DEFAULT_TEMPLATE_VARS: Record<string, string | number> = {
  CFG: 1.0,
  GUIDANCE: 3.5,
  // Wan 2.2 S2V mathematically requires a 25-layer Wav2Vec2-Large encoder (not 13-layer base!)
  AUDIO_ENCODER: "wav2vec2_large_english_fp16.safetensors",
};

/**
 * Pure recursive placeholder injector that preserves numeric JSON types when a string is
 * an exact placeholder (e.g. "{{SEED}}" -> 42) and interpolates strings otherwise.
 */
export function injectComfyTemplate(
  template: Record<string, unknown>,
  vars: Partial<ComfyTemplateVars>
): Record<string, unknown> {
  const varMap = {
    ...DEFAULT_TEMPLATE_VARS,
    ...(vars as Record<string, string | number | undefined>),
  };

  function walk(node: unknown): unknown {
    if (typeof node === "string") {
      const exact = node.match(PLACEHOLDER_EXACT);
      if (exact && varMap[exact[1]] !== undefined) {
        return varMap[exact[1]];
      }
      return node.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, key: string) =>
        varMap[key] !== undefined ? String(varMap[key]) : ""
      );
    }
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (node && typeof node === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        out[k] = walk(v);
      }
      return out;
    }
    return node;
  }

  return walk(template) as Record<string, unknown>;
}
