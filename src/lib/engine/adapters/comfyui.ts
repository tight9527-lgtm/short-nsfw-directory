import fs from "fs/promises";
import path from "path";
import { createHash } from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";
import { resolveLocalMediaPath } from "@/lib/engine/cache";
import {
  COMFY_PROJECT_REQUIREMENTS,
  type ComfyModelRequirement,
} from "./comfyui-templates";
export {
  COMFY_PROJECT_REQUIREMENTS,
  FLUX_T2I_COMFY_TEMPLATE,
  FLUX_PULID_T2I_COMFY_TEMPLATE,
  FLUX_IMG2IMG_REF_COMFY_TEMPLATE,
  SDXL_T2I_COMFY_TEMPLATE,
  detectFaceLockStrategy,
  WAN22_I2V_COMFY_TEMPLATE,
  buildWan22DualExpertI2VWorkflow,
  buildWan22FunCameraDualExpertWorkflow,
  WAN22_S2V_COMFY_TEMPLATE,
  buildWan22S2VChainedExtendWorkflow,
  WAN21_FLF2V_COMFY_TEMPLATE,
  buildWanVaceMultiRefWorkflow,
  QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE,
  buildQwenImageEditMultiRefWorkflow,
  buildQwenMultiangleReshootWorkflow,
  LTX2_I2V_COMFY_TEMPLATE,
  LATENTSYNC_LIPSYNC_COMFY_TEMPLATE,
  RIFE_UPSCALE_COMFY_TEMPLATE,
  QWEN3_TTS_COMFY_TEMPLATE,
  QWEN3_TTS_VOICE_DESIGN_COMFY_TEMPLATE,
  injectComfyTemplate,
  type ComfyModelRequirement,
  type ComfyTemplateVars,
} from "./comfyui-templates";

const execFileAsync = promisify(execFile);

interface ComfyWorkflowNode {
  class_type: string;
  inputs: Record<string, unknown>;
}

export interface ComfyInstalledInventory {
  fetchedAt: number;
  ckpts: string[];
  loras: string[];
  unets: string[];
  clips: string[];
  vaes: string[];
  upscaleModels: string[];
  rifeModels: string[];
  vhsFormats: string[];
  ltxTextEncoders: string[];
  pulidModels: string[];
  audioEncoders: string[];
  clipVisions?: string[];
  nodesPresent: Record<string, boolean>;
}

/**
 * Returns true if the remote ComfyUI server has native Wan 2.2 S2V 14B + AudioEncoder
 * installed and ready to drive speaking mouth, expressions, and head motion from audio.
 */
export function canUseWan22S2V(
  inv?: ComfyInstalledInventory | null
): boolean {
  if (!inv) return false;
  const hasNodes = Boolean(
    inv.nodesPresent?.["WanSoundImageToVideo"] &&
      inv.nodesPresent?.["AudioEncoderLoader"] &&
      inv.nodesPresent?.["AudioEncoderEncode"]
  );
  const hasS2vUnet = inv.unets.some((u) => /wan2\.2_s2v|wan2_2_s2v/i.test(u));
  const hasAudioEnc = inv.audioEncoders.length > 0;
  return hasNodes && hasS2vUnet && hasAudioEnc;
}

/**
 * Returns true if ComfyUI supports unbounded single-shot latent continuation via
 * `WanSoundImageToVideoExtend` + `ImageBatch` + `VAEEncode`.
 */
export function canUseWan22S2VExtend(
  inv?: ComfyInstalledInventory | null
): boolean {
  if (!canUseWan22S2V(inv) || !inv) return false;
  return Boolean(
    inv.nodesPresent?.["WanSoundImageToVideoExtend"] &&
      inv.nodesPresent?.["ImageBatch"] &&
      inv.nodesPresent?.["VAEEncode"]
  );
}

/**
 * Detects Wan 2.2 Fun Camera 14B High/Low-Noise UNETs + `WanCameraEmbedding` + `WanCameraImageToVideo`
 * for authentic 3D perspective camera trajectory push/pull/pan/orbit generation.
 */
export function findWan22FunCameraConfig(
  inv?: ComfyInstalledInventory | null
): {
  highNoiseUnet: string;
  lowNoiseUnet: string;
  highNoiseLora: string | null;
  lowNoiseLora: string | null;
} | null {
  if (!inv) return null;
  if (
    !inv.nodesPresent?.["WanCameraEmbedding"] ||
    !inv.nodesPresent?.["WanCameraImageToVideo"] ||
    inv.nodesPresent?.["ModelSamplingSD3"] === false ||
    inv.nodesPresent?.["KSamplerAdvanced"] === false
  ) {
    return null;
  }
  const unets = inv.unets ?? [];
  const highNoiseUnet = unets.find((u) =>
    /wan2\.2_fun_camera_high_noise_14B/i.test(u)
  );
  const lowNoiseUnet = unets.find((u) =>
    /wan2\.2_fun_camera_low_noise_14B/i.test(u)
  );
  if (!highNoiseUnet || !lowNoiseUnet) return null;

  const loras = inv.loras ?? [];
  const highNoiseLora =
    loras.find((l) => /wan2\.2_i2v_lightx2v_4steps.*high_noise/i.test(l)) ??
    null;
  const lowNoiseLora =
    loras.find((l) => /wan2\.2_i2v_lightx2v_4steps.*low_noise/i.test(l)) ??
    null;

  return { highNoiseUnet, lowNoiseUnet, highNoiseLora, lowNoiseLora };
}

export function canUseWan22FunCamera(
  inv?: ComfyInstalledInventory | null
): boolean {
  return Boolean(findWan22FunCameraConfig(inv));
}

export function canUseQwenMultiangle(
  inv?: ComfyInstalledInventory | null
): boolean {
  if (!inv) return false;
  return Boolean(
    canUseQwenImageEditMultiRef(inv) &&
      inv.nodesPresent?.["QwenMultiangleCameraNode"] &&
      inv.nodesPresent?.["StringConcatenate"]
  );
}

/**
 * Returns true if ComfyUI has Qwen-Image 2512 (bilingual Chinese+English high-diversity portrait/T2I).
 */
export function canUseQwenImage2512(
  inv?: ComfyInstalledInventory | null
): boolean {
  if (!inv) return false;
  return Boolean(
    inv.nodesPresent?.["UNETLoader"] &&
      inv.nodesPresent?.["CLIPLoader"] &&
      inv.nodesPresent?.["EmptySD3LatentImage"] &&
      inv.unets.some((u) => /qwen_image_2512/i.test(u)) &&
      inv.clips.some((c) => /qwen_2\.5_vl_7b/i.test(c)) &&
      inv.vaes.some((v) => /qwen_image_vae/i.test(v))
  );
}

/**
 * Returns true if ComfyUI has Qwen-Image-Edit 2511 (`TextEncodeQwenImageEditPlus` 1..3 reference images)
 * for multi-character co-presence face-locking AND single-character outfit swapping.
 */
export function canUseQwenImageEditMultiRef(
  inv?: ComfyInstalledInventory | null
): boolean {
  if (!inv) return false;
  return Boolean(
    inv.nodesPresent?.["TextEncodeQwenImageEditPlus"] &&
      inv.nodesPresent?.["EmptySD3LatentImage"] &&
      inv.unets.some((u) => /qwen_image_edit_2511|qwen_image_edit/i.test(u)) &&
      inv.clips.some((c) => /qwen_2\.5_vl_7b/i.test(c)) &&
      inv.vaes.some((v) => /qwen_image_vae/i.test(v))
  );
}

/**
 * Returns true if ComfyUI has the 8-step Lightning LoRA for Qwen-Image-Edit 2511
 * (yields markedly higher prompt, prop, and spatial blocking adherence than 4-step).
 */
export function canUseQwenEdit8StepLora(
  inv?: ComfyInstalledInventory | null
): boolean {
  if (!inv) return false;
  return (inv.loras ?? []).some((l) =>
    /Qwen-Image-Edit-2511-Lightning-8steps/i.test(l)
  );
}

/**
 * Selects the matching distillation Lightning/Lightx2v LoRA for Wan 2.2 or Wan 2.1,
 * or returns null when no compatible distillation LoRA is installed (caller must then
 * use CFG >= 4.0 and 16-20 steps instead of CFG 1.0 / 4 steps!).
 */
export function findBestWanDistillLora(
  inv: ComfyInstalledInventory | null | undefined,
  family: "wan22" | "wan21"
): string | null {
  if (!inv) return null;
  const loras = inv.loras ?? [];
  if (family === "wan21") {
    return (
      loras.find((l) => /Wan21_I2V_14B_lightx2v/i.test(l)) ??
      loras.find((l) => /lightx2v_I2V_14B/i.test(l)) ??
      null
    );
  }
  return (
    loras.find((l) => /wan22_lightning_4step/i.test(l)) ??
    loras.find((l) => /wan2\.2.*lightx2v.*low|wan2\.2.*4steps/i.test(l)) ??
    null
  );
}

/**
 * Detects whether ComfyUI has Wan 2.2 Dual-Expert High-Noise & Low-Noise I2V 14B UNETs
 * (+ `ModelSamplingSD3` and `KSamplerAdvanced`), enabling artifact-free MoE denoising.
 */
export function findWan22DualExpertConfig(
  inv?: ComfyInstalledInventory | null
): {
  highNoiseUnet: string;
  lowNoiseUnet: string;
  highNoiseLora: string | null;
  lowNoiseLora: string | null;
} | null {
  if (!inv) return null;
  if (
    inv.nodesPresent?.["ModelSamplingSD3"] === false ||
    inv.nodesPresent?.["KSamplerAdvanced"] === false
  ) {
    return null;
  }
  const unets = inv.unets ?? [];
  const highNoiseUnet =
    unets.find((u) => /wan2\.2_i2v_high_noise_14B/i.test(u)) ??
    unets.find((u) => /Wan2_2-I2V-A14B-HIGH/i.test(u));
  const lowNoiseUnet =
    unets.find((u) => /wan2\.2_i2v_low_noise_14B/i.test(u)) ??
    unets.find((u) => /Wan2_2-I2V-A14B-LOW/i.test(u));
  if (!highNoiseUnet || !lowNoiseUnet) return null;

  const loras = inv.loras ?? [];
  const highNoiseLora =
    loras.find((l) => /wan2\.2_i2v_lightx2v_4steps.*high_noise/i.test(l)) ??
    loras.find((l) => /wan2\.2.*i2v.*high_noise.*4steps|4steps.*high_noise/i.test(l)) ??
    null;
  const lowNoiseLora =
    loras.find((l) => /wan2\.2_i2v_lightx2v_4steps.*low_noise/i.test(l)) ??
    loras.find((l) => /wan2\.2.*i2v.*low_noise.*4steps|4steps.*low_noise|4steps.*Seko.*low_noise/i.test(l)) ??
    null;

  return { highNoiseUnet, lowNoiseUnet, highNoiseLora, lowNoiseLora };
}

export function canUseWan22DualExpertI2V(
  inv?: ComfyInstalledInventory | null
): boolean {
  return Boolean(findWan22DualExpertConfig(inv));
}

/**
 * Returns true if ComfyUI has Wan 2.1 FLF2V 14B (Start + End two-keyframe video generation).
 */
export function canUseWanFLF2V(
  inv?: ComfyInstalledInventory | null
): boolean {
  if (!inv) return false;
  return Boolean(
    inv.nodesPresent?.["WanFirstLastFrameToVideo"] &&
      inv.nodesPresent?.["CLIPVisionLoader"] &&
      inv.unets.some((u) => /wan.*flf2v/i.test(u)) &&
      (inv.clipVisions ?? []).some((c) => /clip_vision_h|CLIP-ViT-H/i.test(c))
  );
}

/**
 * Returns true if ComfyUI has Wan 2.1 VACE 14B (Multi-Reference Image-to-Video).
 */
export function canUseWanVaceMultiRef(
  inv?: ComfyInstalledInventory | null
): boolean {
  if (!inv) return false;
  return Boolean(
    inv.nodesPresent?.["WanVaceToVideo"] &&
      inv.nodesPresent?.["ImageBatch"] &&
      inv.unets.some((u) => /wan.*vace/i.test(u))
  );
}

export interface ComfyRequirementCheckResult {
  id: string;
  category: ComfyModelRequirement["category"];
  label: string;
  nodeType: string;
  requiredFor: string;
  expectedValue?: string;
  installed: boolean;
  matchedValue?: string;
  exactMatch: boolean;
}

export interface ComfyCapabilityReport {
  online: boolean;
  serverUrl: string;
  latencyMs: number;
  comfyVersion?: string;
  gpuName?: string;
  vramTotalGb?: number;
  vramFreeGb?: number;
  allReady: boolean;
  readyCount: number;
  totalCount: number;
  checks: ComfyRequirementCheckResult[];
  inventory: {
    ckpts: string[];
    loras: string[];
    unets: string[];
    clips: string[];
    vaes: string[];
    upscaleModels: string[];
    rifeModels: string[];
    vhsFormats: string[];
  };
  error?: string;
}

const INVENTORY_CACHE_TTL_MS = 10 * 60_000;
const inventoryCache = new Map<string, ComfyInstalledInventory>();
const inventoryInFlight = new Map<string, Promise<ComfyInstalledInventory | null>>();

export function parseCustomComfyTemplate(
  rawJson: string | undefined,
  fallback: Record<string, unknown>
): Record<string, unknown> {
  if (!rawJson || !rawJson.trim()) return fallback;
  try {
    const parsed = JSON.parse(rawJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // fallback
  }
  return fallback;
}

/**
 * Extracts exact human-readable validation details from a ComfyUI HTTP 400 /prompt response
 * (`error.message`, `error.details`, and `node_errors`).
 */
export function parseComfyPromptError(status: number, rawBody: string): string {
  const baseMsg = `ComfyUI /prompt 提交失败 (${status})`;
  if (!rawBody || !rawBody.trim()) return baseMsg;
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: { type?: string; message?: string; details?: string } | string;
      node_errors?: Record<
        string,
        {
          class_type?: string;
          errors?: Array<{
            message?: string;
            details?: string;
            extra_info?: Record<string, unknown>;
          }>;
        }
      >;
    };
    const parts: string[] = [];
    if (typeof parsed.error === "string") {
      parts.push(parsed.error);
    } else if (parsed.error) {
      const top = [parsed.error.message, parsed.error.details]
        .filter(Boolean)
        .join(" - ");
      if (top) parts.push(top);
    }

    if (parsed.node_errors && typeof parsed.node_errors === "object") {
      for (const [nodeId, info] of Object.entries(parsed.node_errors)) {
        const cls = info.class_type || "Node";
        for (const e of info.errors ?? []) {
          const detail = [e.message, e.details].filter(Boolean).join(": ");
          if (detail) parts.push(`节点 #${nodeId}(${cls}) ${detail}`);
        }
      }
    }

    if (parts.length > 0) {
      return `${baseMsg}: ${parts.slice(0, 4).join(" | ")}`;
    }
  } catch {
    // raw non-JSON error
  }
  return `${baseMsg}: ${rawBody.slice(0, 260)}`;
}

/**
 * Extracts allowed string enum options from ComfyUI `/object_info` input specs.
 * Supports BOTH legacy `[string[], config?]` AND ComfyUI v0.46+ V3 schema `["COMBO", { options: string[] }]`.
 */
export function extractComfySpecOptions(spec: unknown): string[] {
  if (!Array.isArray(spec) || spec.length === 0) return [];
  // Legacy format: [["modelA", "modelB"], {...}]
  if (Array.isArray(spec[0])) {
    return spec[0].map(String);
  }
  // ComfyUI v0.46+ V3 COMBO format: ["COMBO", { options: ["modelA", "modelB"] }]
  if (
    spec[0] === "COMBO" &&
    spec[1] &&
    typeof spec[1] === "object" &&
    Array.isArray((spec[1] as { options?: unknown[] }).options)
  ) {
    return ((spec[1] as { options: unknown[] }).options).map(String);
  }
  return [];
}

async function fetchComfyNodeInfo(
  baseUrl: string,
  nodeName: string
): Promise<{
  exists: boolean;
  required: Record<string, unknown>;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(
      `${baseUrl}/object_info/${encodeURIComponent(nodeName)}`,
      { signal: controller.signal, cache: "no-store" }
    );
    clearTimeout(timer);
    if (!res.ok) return { exists: false, required: {} };
    const json = (await res.json()) as Record<
      string,
      { input?: { required?: Record<string, unknown> } }
    >;
    const info = json[nodeName];
    if (!info) return { exists: false, required: {} };
    return {
      exists: true,
      required: info.input?.required ?? {},
    };
  } catch {
    clearTimeout(timer);
    return { exists: false, required: {} };
  }
}

type NodeLookupFn = (
  nodeName: string
) => { exists: boolean; required: Record<string, unknown> };

function buildInventoryFromLookup(readNode: NodeLookupFn): ComfyInstalledInventory {
  const ckptNode = readNode("CheckpointLoaderSimple");
  const loraNode = readNode("LoraLoader");
  const unetNode = readNode("UNETLoader");
  const clipNode = readNode("CLIPLoader");
  const vaeNode = readNode("VAELoader");
  const upscaleNode = readNode("UpscaleModelLoader");
  const rifeNode = readNode("RIFE VFI");
  const vhsCombineNode = readNode("VHS_VideoCombine");
  const wanI2vNode = readNode("WanImageToVideo");
  const latentSyncNode = readNode("LatentSyncNode");
  const loadAudioNode = readNode("LoadAudio");
  const ltxTextNode = readNode("LTXAVTextEncoderLoader");
  const qwen3TtsNode = readNode("FB_Qwen3TTSCustomVoice");
  const qwen3VoiceDesignNode = readNode("FB_Qwen3TTSVoiceDesign");
  const qwen3VoiceCloneNode = readNode("FB_Qwen3TTSVoiceClone");
  const fluxGuidanceNode = readNode("FluxGuidance");
  const pulidApplyNode = readNode("ApplyPulidFlux");
  const pulidModelNode = readNode("PulidFluxModelLoader");
  const pulidEvaNode = readNode("PulidFluxEvaClipLoader");
  const pulidInsightNode = readNode("PulidFluxInsightFaceLoader");
  const wanS2vNode = readNode("WanSoundImageToVideo");
  const audioEncLoaderNode = readNode("AudioEncoderLoader");
  const audioEncEncodeNode = readNode("AudioEncoderEncode");
  const videoLenAdjNode = readNode("VideoLengthAdjuster");
  const qwenEditPlusNode = readNode("TextEncodeQwenImageEditPlus");
  const emptySd3Node = readNode("EmptySD3LatentImage");
  const auraFlowNode = readNode("ModelSamplingAuraFlow");
  const wanFlf2vNode = readNode("WanFirstLastFrameToVideo");
  const wanVaceNode = readNode("WanVaceToVideo");
  const imageBatchNode = readNode("ImageBatch");
  const clipVisionNode = readNode("CLIPVisionLoader");
  const cfgNormNode = readNode("CFGNorm");
  const kontextMethodNode = readNode("FluxKontextMultiReferenceLatentMethod");
  const scalePixelsNode = readNode("ImageScaleToTotalPixels");
  const sd3SamplingNode = readNode("ModelSamplingSD3");
  const kSamplerAdvNode = readNode("KSamplerAdvanced");
  const wanS2vExtendNode = readNode("WanSoundImageToVideoExtend");
  const wanCamEmbedNode = readNode("WanCameraEmbedding");
  const wanCamI2vNode = readNode("WanCameraImageToVideo");
  const qwenMultiangleNode = readNode("QwenMultiangleCameraNode");
  const stringConcatNode = readNode("StringConcatenate");
  const vaeEncodeNode = readNode("VAEEncode");

  return {
    fetchedAt: Date.now(),
    ckpts: extractComfySpecOptions(ckptNode.required.ckpt_name),
    loras: extractComfySpecOptions(loraNode.required.lora_name),
    unets: extractComfySpecOptions(unetNode.required.unet_name),
    clips: extractComfySpecOptions(clipNode.required.clip_name),
    vaes: extractComfySpecOptions(vaeNode.required.vae_name),
    upscaleModels: extractComfySpecOptions(upscaleNode.required.model_name),
    rifeModels: extractComfySpecOptions(rifeNode.required.ckpt_name),
    vhsFormats: extractComfySpecOptions(vhsCombineNode.required.format),
    ltxTextEncoders: extractComfySpecOptions(ltxTextNode.required.text_encoder),
    pulidModels: extractComfySpecOptions(pulidModelNode.required.pulid_file),
    audioEncoders: extractComfySpecOptions(
      audioEncLoaderNode.required.audio_encoder_name
    ),
    clipVisions: extractComfySpecOptions(clipVisionNode.required.clip_name),
    nodesPresent: {
      CheckpointLoaderSimple: ckptNode.exists,
      LoraLoader: loraNode.exists,
      LoraLoaderModelOnly: loraNode.exists,
      UNETLoader: unetNode.exists,
      CLIPLoader: clipNode.exists,
      VAELoader: vaeNode.exists,
      UpscaleModelLoader: upscaleNode.exists,
      "RIFE VFI": rifeNode.exists,
      VHS_VideoCombine: vhsCombineNode.exists,
      WanImageToVideo: wanI2vNode.exists,
      LatentSyncNode: latentSyncNode.exists,
      LoadAudio: loadAudioNode.exists,
      LTXAVTextEncoderLoader: ltxTextNode.exists,
      FB_Qwen3TTSCustomVoice: qwen3TtsNode.exists,
      FB_Qwen3TTSVoiceDesign: qwen3VoiceDesignNode.exists,
      FB_Qwen3TTSVoiceClone: qwen3VoiceCloneNode.exists,
      FluxGuidance: fluxGuidanceNode.exists,
      ApplyPulidFlux: pulidApplyNode.exists,
      PulidFluxModelLoader: pulidModelNode.exists,
      PulidFluxEvaClipLoader: pulidEvaNode.exists,
      PulidFluxInsightFaceLoader: pulidInsightNode.exists,
      WanSoundImageToVideo: wanS2vNode.exists,
      WanSoundImageToVideoExtend: wanS2vExtendNode.exists,
      AudioEncoderLoader: audioEncLoaderNode.exists,
      AudioEncoderEncode: audioEncEncodeNode.exists,
      VideoLengthAdjuster: videoLenAdjNode.exists,
      TextEncodeQwenImageEditPlus: qwenEditPlusNode.exists,
      EmptySD3LatentImage: emptySd3Node.exists,
      ModelSamplingAuraFlow: auraFlowNode.exists,
      WanFirstLastFrameToVideo: wanFlf2vNode.exists,
      WanVaceToVideo: wanVaceNode.exists,
      ImageBatch: imageBatchNode.exists,
      CLIPVisionLoader: clipVisionNode.exists,
      CFGNorm: cfgNormNode.exists,
      FluxKontextMultiReferenceLatentMethod: kontextMethodNode.exists,
      ImageScaleToTotalPixels: scalePixelsNode.exists,
      ModelSamplingSD3: sd3SamplingNode.exists,
      KSamplerAdvanced: kSamplerAdvNode.exists,
      WanCameraEmbedding: wanCamEmbedNode.exists,
      WanCameraImageToVideo: wanCamI2vNode.exists,
      QwenMultiangleCameraNode: qwenMultiangleNode.exists,
      StringConcatenate: stringConcatNode.exists,
      VAEEncode: vaeEncodeNode.exists,
    },
  };
}

export async function getComfyInventory(
  baseUrl: string,
  forceRefresh = false
): Promise<ComfyInstalledInventory | null> {
  const normalized = baseUrl.replace(/\/$/, "");
  const cached = inventoryCache.get(normalized);
  if (
    !forceRefresh &&
    cached &&
    Date.now() - cached.fetchedAt < INVENTORY_CACHE_TTL_MS
  ) {
    return cached;
  }
  const existingFlight = !forceRefresh
    ? inventoryInFlight.get(normalized)
    : undefined;
  if (existingFlight) {
    return existingFlight;
  }

  const probePromise = (async (): Promise<ComfyInstalledInventory | null> => {
    try {
      // Single bulk /object_info fetch avoids bursting 36 concurrent aiohttp handlers on large ComfyUI builds
      const bulkCtrl = new AbortController();
      const bulkTimer = setTimeout(() => bulkCtrl.abort(), 25_000);
      try {
        const res = await fetch(`${normalized}/object_info`, {
          signal: bulkCtrl.signal,
          cache: "no-store",
        });
        clearTimeout(bulkTimer);
        if (res.ok) {
          const allInfo = (await res.json()) as Record<
            string,
            { input?: { required?: Record<string, unknown> } } | undefined
          >;
          if (allInfo && typeof allInfo === "object" && Object.keys(allInfo).length > 0) {
            const inv = buildInventoryFromLookup((nodeName) => {
              const entry = allInfo[nodeName];
              return {
                exists: Boolean(entry),
                required: entry?.input?.required ?? {},
              };
            });
            inventoryCache.set(normalized, inv);
            return inv;
          }
        }
      } catch {
        clearTimeout(bulkTimer);
      }

      // Fallback: batched per-node probes (max 6 concurrent, 12s timeout) if bulk /object_info failed
      const nodeNames = [
        "CheckpointLoaderSimple",
        "LoraLoader",
        "UNETLoader",
        "CLIPLoader",
        "VAELoader",
        "UpscaleModelLoader",
        "RIFE VFI",
        "VHS_VideoCombine",
        "WanImageToVideo",
        "LatentSyncNode",
        "LoadAudio",
        "LTXAVTextEncoderLoader",
        "FB_Qwen3TTSCustomVoice",
        "FB_Qwen3TTSVoiceDesign",
        "FB_Qwen3TTSVoiceClone",
        "FluxGuidance",
        "ApplyPulidFlux",
        "PulidFluxModelLoader",
        "PulidFluxEvaClipLoader",
        "PulidFluxInsightFaceLoader",
        "WanSoundImageToVideo",
        "AudioEncoderLoader",
        "AudioEncoderEncode",
        "VideoLengthAdjuster",
        "TextEncodeQwenImageEditPlus",
        "EmptySD3LatentImage",
        "ModelSamplingAuraFlow",
        "WanFirstLastFrameToVideo",
        "WanVaceToVideo",
        "ImageBatch",
        "CLIPVisionLoader",
        "CFGNorm",
        "FluxKontextMultiReferenceLatentMethod",
        "ImageScaleToTotalPixels",
        "ModelSamplingSD3",
        "KSamplerAdvanced",
        "WanSoundImageToVideoExtend",
        "WanCameraEmbedding",
        "WanCameraImageToVideo",
        "QwenMultiangleCameraNode",
        "StringConcatenate",
        "VAEEncode",
      ];
      const byName = new Map<string, { exists: boolean; required: Record<string, unknown> }>();
      for (let i = 0; i < nodeNames.length; i += 6) {
        const chunk = nodeNames.slice(i, i + 6);
        const results = await Promise.all(
          chunk.map((n) => fetchComfyNodeInfo(normalized, n))
        );
        chunk.forEach((n, idx) => byName.set(n, results[idx]));
      }
      const inv = buildInventoryFromLookup(
        (nodeName) => byName.get(nodeName) ?? { exists: false, required: {} }
      );
      inventoryCache.set(normalized, inv);
      return inv;
    } catch {
      return null;
    } finally {
      inventoryInFlight.delete(normalized);
    }
  })();

  inventoryInFlight.set(normalized, probePromise);
  return probePromise;
}

/**
 * Full 13-point ComfyUI server capability audit used by `/api/comfyui/inventory` and `SettingsModal`.
 */
export async function inspectComfyUICapabilities(
  serverUrl: string
): Promise<ComfyCapabilityReport> {
  const base = (serverUrl || "http://127.0.0.1:8188").trim().replace(/\/$/, "");
  const startedAt = Date.now();

  let comfyVersion: string | undefined;
  let gpuName: string | undefined;
  let vramTotalGb: number | undefined;
  let vramFreeGb: number | undefined;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const sysRes = await fetch(`${base}/system_stats`, {
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timer);
    if (!sysRes.ok) {
      return {
        online: false,
        serverUrl: base,
        latencyMs: Date.now() - startedAt,
        allReady: false,
        readyCount: 0,
        totalCount: COMFY_PROJECT_REQUIREMENTS.length,
        checks: [],
        inventory: {
          ckpts: [],
          loras: [],
          unets: [],
          clips: [],
          vaes: [],
          upscaleModels: [],
          rifeModels: [],
          vhsFormats: [],
        },
        error: `ComfyUI /system_stats 返回 HTTP ${sysRes.status}`,
      };
    }
    const sysJson = (await sysRes.json()) as {
      system?: { comfyui_version?: string };
      devices?: Array<{
        name?: string;
        vram_total?: number;
        vram_free?: number;
      }>;
    };
    comfyVersion = sysJson.system?.comfyui_version;
    const dev = sysJson.devices?.[0];
    if (dev) {
      gpuName = dev.name;
      if (typeof dev.vram_total === "number" && dev.vram_total > 0) {
        vramTotalGb = Number((dev.vram_total / 1024 ** 3).toFixed(1));
      }
      if (typeof dev.vram_free === "number" && dev.vram_free >= 0) {
        vramFreeGb = Number((dev.vram_free / 1024 ** 3).toFixed(1));
      }
    }
  } catch (err) {
    clearTimeout(timer);
    return {
      online: false,
      serverUrl: base,
      latencyMs: Date.now() - startedAt,
      allReady: false,
      readyCount: 0,
      totalCount: COMFY_PROJECT_REQUIREMENTS.length,
      checks: [],
      inventory: {
        ckpts: [],
        loras: [],
        unets: [],
        clips: [],
        vaes: [],
        upscaleModels: [],
        rifeModels: [],
        vhsFormats: [],
      },
      error: `无法连接 ComfyUI (${base}): ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const inv = await getComfyInventory(base, true);
  if (!inv) {
    return {
      online: true,
      serverUrl: base,
      latencyMs: Date.now() - startedAt,
      comfyVersion,
      gpuName,
      vramTotalGb,
      vramFreeGb,
      allReady: false,
      readyCount: 0,
      totalCount: COMFY_PROJECT_REQUIREMENTS.length,
      checks: [],
      inventory: {
        ckpts: [],
        loras: [],
        unets: [],
        clips: [],
        vaes: [],
        upscaleModels: [],
        rifeModels: [],
        vhsFormats: [],
      },
      error: "读取 ComfyUI /object_info 模型清单失败",
    };
  }

  const getPoolForRequirement = (req: ComfyModelRequirement): string[] => {
    switch (req.nodeType) {
      case "CheckpointLoaderSimple":
        return inv.ckpts;
      case "LoraLoader":
      case "LoraLoaderModelOnly":
        return inv.loras;
      case "UNETLoader":
        return inv.unets;
      case "CLIPLoader":
        return inv.clips;
      case "VAELoader":
        return inv.vaes;
      case "UpscaleModelLoader":
        return inv.upscaleModels;
      case "RIFE VFI":
        return inv.rifeModels;
      case "VHS_VideoCombine":
        return inv.vhsFormats;
      default:
        return [];
    }
  };

  const checks: ComfyRequirementCheckResult[] = COMFY_PROJECT_REQUIREMENTS.map(
    (req) => {
      const nodeExists = Boolean(inv.nodesPresent[req.nodeType]);
      if (!req.expectedValue) {
        return {
          id: req.id,
          category: req.category,
          label: req.label,
          nodeType: req.nodeType,
          requiredFor: req.requiredFor,
          installed: nodeExists,
          matchedValue: nodeExists ? req.nodeType : undefined,
          exactMatch: nodeExists,
        };
      }

      const pool = getPoolForRequirement(req);
      const exactHit = pool.find(
        (x) =>
          x === req.expectedValue ||
          x.replace(/\\/g, "/").toLowerCase() ===
            req.expectedValue!.replace(/\\/g, "/").toLowerCase()
      );
      if (exactHit) {
        return {
          id: req.id,
          category: req.category,
          label: req.label,
          nodeType: req.nodeType,
          requiredFor: req.requiredFor,
          expectedValue: req.expectedValue,
          installed: true,
          matchedValue: exactHit,
          exactMatch: true,
        };
      }

      const fallbackHit = (req.fallbackPatterns ?? []).reduce<string | undefined>(
        (acc, pat) => {
          if (acc) return acc;
          const re = new RegExp(pat, "i");
          return pool.find((x) => re.test(x));
        },
        undefined
      );

      return {
        id: req.id,
        category: req.category,
        label: req.label,
        nodeType: req.nodeType,
        requiredFor: req.requiredFor,
        expectedValue: req.expectedValue,
        installed: Boolean(fallbackHit),
        matchedValue: fallbackHit,
        exactMatch: false,
      };
    }
  );

  const readyCount = checks.filter((c) => c.installed).length;
  return {
    online: true,
    serverUrl: base,
    latencyMs: Date.now() - startedAt,
    comfyVersion,
    gpuName,
    vramTotalGb,
    vramFreeGb,
    allReady: readyCount === checks.length,
    readyCount,
    totalCount: checks.length,
    checks,
    inventory: {
      ckpts: inv.ckpts,
      loras: inv.loras,
      unets: inv.unets,
      clips: inv.clips,
      vaes: inv.vaes,
      upscaleModels: inv.upscaleModels,
      rifeModels: inv.rifeModels,
      vhsFormats: inv.vhsFormats,
    },
  };
}

function findBestModelMatch(
  requested: string,
  installed: string[],
  preferredPatterns: RegExp[]
): string | null {
  if (installed.length === 0) return null;
  if (installed.includes(requested)) return requested;
  // Normalize slash and case-insensitive match
  const normReq = requested.replace(/\\/g, "/").toLowerCase();
  const slashHit = installed.find(
    (item) => item.replace(/\\/g, "/").toLowerCase() === normReq
  );
  if (slashHit) return slashHit;

  // Case-insensitive basename match
  const reqBase = path.basename(requested).toLowerCase();
  const baseHit = installed.find(
    (item) => path.basename(item).toLowerCase() === reqBase
  );
  if (baseHit) return baseHit;

  for (const pat of preferredPatterns) {
    const hit = installed.find((item) => pat.test(item));
    if (hit) return hit;
  }
  return installed[0];
}

function replaceNodeOutputRefs(
  workflow: Record<string, ComfyWorkflowNode>,
  oldNodeId: string,
  oldSlot: number,
  replacementRef: unknown
): void {
  for (const node of Object.values(workflow)) {
    if (!node || typeof node !== "object" || !node.inputs) continue;
    for (const [key, val] of Object.entries(node.inputs)) {
      if (
        Array.isArray(val) &&
        val.length === 2 &&
        String(val[0]) === oldNodeId &&
        Number(val[1]) === oldSlot
      ) {
        node.inputs[key] = replacementRef;
      }
    }
  }
}

/**
 * Pure workflow reconciler that prevents ComfyUI HTTP 400 `value_not_in_list` failures:
 * - Bypasses & rewires any `LoraLoader` / `LoraLoaderModelOnly` referencing a nonexistent or `"none"` LoRA.
 * - Auto-maps missing `ckpt_name` / `unet_name` / `clip_name` / `vae_name` / `UpscaleModelLoader` / `RIFE VFI` / `VHS_VideoCombine.format` / `LTXAVTextEncoderLoader` to the best installed file.
 */
export function reconcileComfyWorkflowWithInventory(
  rawWorkflow: Record<string, unknown>,
  inv: Partial<
    Pick<
      ComfyInstalledInventory,
      | "ckpts"
      | "loras"
      | "unets"
      | "clips"
      | "vaes"
      | "upscaleModels"
      | "rifeModels"
      | "vhsFormats"
      | "ltxTextEncoders"
      | "pulidModels"
      | "audioEncoders"
      | "nodesPresent"
    >
  >
): { workflow: Record<string, unknown>; adjustments: string[] } {
  const wf = structuredClone(rawWorkflow) as Record<string, ComfyWorkflowNode>;
  const adjustments: string[] = [];
  const toDelete: string[] = [];
  let bypassedDistillLora = false;
  let hasWanUnet = false;

  const ckpts = inv.ckpts ?? [];
  const loras = inv.loras ?? [];
  const unets = inv.unets ?? [];
  const clips = inv.clips ?? [];
  const vaes = inv.vaes ?? [];
  const upscaleModels = inv.upscaleModels ?? [];
  const rifeModels = inv.rifeModels ?? [];
  const vhsFormats = inv.vhsFormats ?? [];
  const ltxTextEncoders = inv.ltxTextEncoders ?? [];
  const pulidModels = inv.pulidModels ?? [];
  const audioEncoders = inv.audioEncoders ?? [];
  const nodesPresent = inv.nodesPresent;

  for (const [nodeId, node] of Object.entries(wf)) {
    if (!node || typeof node !== "object" || !node.inputs) continue;

    // 1) Bypass missing/uninstalled LoRA nodes cleanly instead of failing 400
    if (
      node.class_type === "LoraLoader" ||
      node.class_type === "LoraLoaderModelOnly"
    ) {
      const loraName = String(node.inputs.lora_name ?? "").trim();
      const matched =
        loraName && loraName.toLowerCase() !== "none" && loras.length > 0
          ? loras.find(
              (x) =>
                x === loraName ||
                x.replace(/\\/g, "/").toLowerCase() ===
                  loraName.replace(/\\/g, "/").toLowerCase() ||
                path.basename(x).toLowerCase() ===
                  path.basename(loraName).toLowerCase()
            )
          : undefined;

      if (matched) {
        node.inputs.lora_name = matched;
      } else {
        if (
          loraName &&
          loraName.toLowerCase() !== "none" &&
          /(lightning|lightx2v|distill|turbo)/i.test(loraName)
        ) {
          bypassedDistillLora = true;
        }
        if (node.inputs.model !== undefined) {
          replaceNodeOutputRefs(wf, nodeId, 0, node.inputs.model);
        }
        if (node.class_type === "LoraLoader" && node.inputs.clip !== undefined) {
          replaceNodeOutputRefs(wf, nodeId, 1, node.inputs.clip);
        }
        toDelete.push(nodeId);
        adjustments.push(
          `跳过未安装的 LoRA「${loraName || "none"}」（已自动直连上游底模，避免 ComfyUI 400 校验报错）`
        );
      }
      continue;
    }

    // 2) Auto-match CheckpointLoaderSimple
    if (node.class_type === "CheckpointLoaderSimple" && ckpts.length > 0) {
      const req = String(node.inputs.ckpt_name ?? "");
      if (!ckpts.includes(req)) {
        const isLtx = /ltx/i.test(req);
        const isSdxl = /sdxl|realvis|juggernaut|illustrious/i.test(req);
        const patterns = isLtx
          ? [/ltx-2.*distilled.*fp8/i, /ltx-2/i, /ltx/i]
          : isSdxl
            ? [/realvisxl/i, /juggernautxl/i, /sdxl/i, /flux1-dev/i]
            : [/flux1-dev/i, /flux/i, /realvis/i, /juggernaut/i, /sdxl/i];
        const best = findBestModelMatch(req, ckpts, [...patterns, /\.safetensors$/i]);
        if (best) {
          node.inputs.ckpt_name = best;
          if (best !== req) {
            adjustments.push(
              `Checkpoint「${req}」未安装，已自动切换为本机可用模型「${best}」`
            );
          }
        }
      }
    }

    // 3) Auto-match UNETLoader (respect Qwen-Image / Qwen-Edit / FLF2V / VACE / S2V / I2V families!)
    if (node.class_type === "UNETLoader") {
      if (/wan2\.[12]|wan_/i.test(String(node.inputs.unet_name ?? ""))) {
        hasWanUnet = true;
      }
      if (unets.length > 0) {
      const req = String(node.inputs.unet_name ?? "");
      if (!unets.includes(req)) {
        const patterns = /qwen_image_edit/i.test(req)
          ? [/qwen_image_edit_2511.*fp8/i, /qwen_image_edit_2511/i, /qwen_image_edit/i]
          : /qwen_image_2512|qwen_image/i.test(req)
            ? [/qwen_image_2512.*fp8/i, /qwen_image_2512/i, /qwen_image.*fp8/i]
            : /flf2v/i.test(req)
              ? [/wan.*flf2v/i, /\.safetensors$/i]
              : /vace/i.test(req)
                ? [/wan.*vace/i, /\.safetensors$/i]
                : /s2v/i.test(req)
                  ? [/wan2\.2_s2v.*fp8/i, /wan2\.2_s2v/i, /s2v/i, /\.safetensors$/i]
                  : /high[_-]?noise|a14b[_-]?high/i.test(req)
                    ? [/wan2\.2_i2v_high_noise/i, /Wan2_2-I2V-A14B-HIGH/i, /wan2\.2.*i2v/i, /\.safetensors$/i]
                    : /low[_-]?noise|a14b[_-]?low/i.test(req)
                      ? [/wan2\.2_i2v_low_noise/i, /Wan2_2-I2V-A14B-LOW/i, /wan2\.2.*i2v/i, /\.safetensors$/i]
                      : [/wan2\.2.*i2v/i, /wan2_2.*i2v/i, /wan.*i2v/i, /\.safetensors$/i];
        const best = findBestModelMatch(req, unets, [...patterns, /\.safetensors$/i]);
        if (best) {
          node.inputs.unet_name = best;
          if (/wan2\.[12]|wan_/i.test(best)) hasWanUnet = true;
          if (best !== req) {
            adjustments.push(
              `UNET「${req}」未安装，已自动切换为本机可用模型「${best}」`
            );
          }
        }
      }
      }
    }

    // 4) Auto-match CLIPLoader (respect qwen_image vs wan families!)
    if (node.class_type === "CLIPLoader" && clips.length > 0) {
      const req = String(node.inputs.clip_name ?? "");
      if (!clips.includes(req)) {
        const isQwen = /qwen/i.test(req) || String(node.inputs.type ?? "") === "qwen_image";
        const best = findBestModelMatch(
          req,
          clips,
          isQwen
            ? [/qwen_2\.5_vl_7b.*fp8/i, /qwen_2\.5_vl_7b/i, /qwen.*vl/i, /\.safetensors$/i]
            : [/umt5.*fp8/i, /umt5/i, /t5xxl/i, /\.safetensors$/i]
        );
        if (best) {
          node.inputs.clip_name = best;
          if (best !== req) {
            adjustments.push(
              `CLIP「${req}」未安装，已自动切换为本机可用「${best}」`
            );
          }
        }
      }
    }

    // 5) Auto-match VAELoader (respect qwen_image_vae vs wan_2.1_vae!)
    if (node.class_type === "VAELoader" && vaes.length > 0) {
      const req = String(node.inputs.vae_name ?? "");
      if (!vaes.includes(req)) {
        const isQwenVae = /qwen_image/i.test(req);
        const best = findBestModelMatch(
          req,
          vaes,
          isQwenVae
            ? [/qwen_image_vae\.safetensors$/i, /qwen_image.*vae/i, /\.safetensors$/i]
            : [/wan_2\.1_vae\.safetensors$/i, /wan2\.2_vae/i, /wan.*vae/i, /\.safetensors$/i]
        );
        if (best) {
          node.inputs.vae_name = best;
          if (best !== req) {
            adjustments.push(
              `VAE「${req}」未安装，已自动切换为本机可用「${best}」`
            );
          }
        }
      }
    }

    // 6) Auto-match UpscaleModelLoader
    if (node.class_type === "UpscaleModelLoader" && upscaleModels.length > 0) {
      const req = String(node.inputs.model_name ?? "");
      if (!upscaleModels.includes(req)) {
        const best = findBestModelMatch(req, upscaleModels, [
          /4x-ultrasharp/i,
          /ultrasharp/i,
          /realesrgan/i,
          /\.pth$/i,
        ]);
        if (best) {
          node.inputs.model_name = best;
          if (best !== req) {
            adjustments.push(
              `超分模型「${req}」未安装，已自动切换为本机可用「${best}」`
            );
          }
        }
      }
    }

    // 7) Auto-match RIFE VFI
    if (node.class_type === "RIFE VFI" && rifeModels.length > 0) {
      const req = String(node.inputs.ckpt_name ?? "");
      if (!rifeModels.includes(req)) {
        const best = findBestModelMatch(req, rifeModels, [
          /rife47/i,
          /rife49/i,
          /rife/i,
        ]);
        if (best) {
          node.inputs.ckpt_name = best;
          if (best !== req) {
            adjustments.push(
              `RIFE 模型「${req}」未安装，已自动切换为本机可用「${best}」`
            );
          }
        }
      }
    }

    // 8) Auto-match LTXAVTextEncoderLoader
    if (
      node.class_type === "LTXAVTextEncoderLoader" &&
      ltxTextEncoders.length > 0
    ) {
      const req = String(node.inputs.text_encoder ?? "");
      if (!ltxTextEncoders.includes(req)) {
        const best = findBestModelMatch(req, ltxTextEncoders, [
          /gemma_3_12B_it_fp8/i,
          /gemma_3_12B/i,
          /gemma/i,
        ]);
        if (best) {
          node.inputs.text_encoder = best;
          if (best !== req) {
            adjustments.push(
              `LTX 文本编码器「${req}」未安装，已自动切换为「${best}」`
            );
          }
        }
      }
      if (ckpts.length > 0) {
        const ckReq = String(node.inputs.ckpt_name ?? "");
        if (!ckpts.includes(ckReq)) {
          const bestCk = findBestModelMatch(ckReq, ckpts, [
            /ltx-2.*distilled.*fp8/i,
            /ltx-2/i,
          ]);
          if (bestCk) {
            node.inputs.ckpt_name = bestCk;
          }
        }
      }
    }

    // 8b) Auto-match PulidFluxModelLoader weight filename (prevents HTTP 400 when v0.9.0 / subfolder installed)
    if (node.class_type === "PulidFluxModelLoader" && pulidModels.length > 0) {
      const req = String(node.inputs.pulid_file ?? "");
      if (!pulidModels.includes(req)) {
        const best = findBestModelMatch(req, pulidModels, [
          /pulid_flux_v0\.9\.1/i,
          /pulid_flux/i,
          /pulid/i,
          /\.safetensors$/i,
        ]);
        if (best) {
          node.inputs.pulid_file = best;
          if (best !== req) {
            adjustments.push(
              `PuLID 权重「${req}」未安装，已自动切换为本机可用「${best}」`
            );
          }
        }
      }
    }

    // 8c) Auto-bypass FluxGuidance on older ComfyUI builds that lack FluxGuidance node
    if (
      node.class_type === "FluxGuidance" &&
      nodesPresent &&
      nodesPresent["FluxGuidance"] === false
    ) {
      if (node.inputs.conditioning !== undefined) {
        replaceNodeOutputRefs(wf, nodeId, 0, node.inputs.conditioning);
      }
      toDelete.push(nodeId);
      adjustments.push(
        `ComfyUI 未安装 FluxGuidance 节点，已自动直连正向 CLIP 条件`
      );
      continue;
    }

    // 8d) Auto-match AudioEncoderLoader (Wan 2.2 S2V requires 25-layer Wav2Vec2-Large; 13-layer base crashes with 13 != 25!)
    if (node.class_type === "AudioEncoderLoader" && audioEncoders.length > 0) {
      const req = String(node.inputs.audio_encoder_name ?? "");
      const reqIsBaseOnly = /base/i.test(req) && audioEncoders.some((e) => /large/i.test(e));
      if (!audioEncoders.includes(req) || reqIsBaseOnly) {
        const patterns = [
          /wav2vec2.*large.*fp16/i,
          /wav2vec2.*large/i,
          /wav2vec2.*xlsr/i,
          /wav2vec2/i,
          /\.safetensors$/i,
        ];
        const best = findBestModelMatch(reqIsBaseOnly ? "" : req, audioEncoders, patterns);
        if (best) {
          node.inputs.audio_encoder_name = best;
          if (best !== req) {
            adjustments.push(
              `语音编码器「${req}」与 Wan2.2 S2V 25层维度不匹配或未安装，已自动切换为「${best}」`
            );
          }
        }
      }
    }

    // 8e) Auto-bypass VideoLengthAdjuster if server lacks that helper node
    if (
      node.class_type === "VideoLengthAdjuster" &&
      nodesPresent &&
      nodesPresent["VideoLengthAdjuster"] === false
    ) {
      if (node.inputs.images !== undefined) {
        replaceNodeOutputRefs(wf, nodeId, 0, node.inputs.images);
      }
      if (node.inputs.audio !== undefined) {
        replaceNodeOutputRefs(wf, nodeId, 1, node.inputs.audio);
      }
      toDelete.push(nodeId);
      adjustments.push(
        `ComfyUI 未安装 VideoLengthAdjuster，已自动直连视频与音频至 LatentSyncNode`
      );
      continue;
    }

    // 9) Auto-heal VHS_LoadVideo missing required v0.46+ inputs
    if (node.class_type === "VHS_LoadVideo") {
      const defaults: Record<string, unknown> = {
        force_rate: 0,
        custom_width: 0,
        custom_height: 0,
        frame_load_cap: 0,
        skip_first_frames: 0,
        select_every_nth: 1,
      };
      let patched = false;
      for (const [k, defVal] of Object.entries(defaults)) {
        if (node.inputs[k] === undefined || node.inputs[k] === "") {
          node.inputs[k] = defVal;
          patched = true;
        }
      }
      if (patched) {
        adjustments.push(`自动补齐节点 #${nodeId}(VHS_LoadVideo) 缺失的必填参数`);
      }
    }

    // 10) Auto-heal RIFE VFI missing required fields
    if (node.class_type === "RIFE VFI") {
      const defaults: Record<string, unknown> = {
        clear_cache_after_n_frames: 10,
        multiplier: 2,
        fast_mode: true,
        ensemble: true,
        scale_factor: 1.0,
      };
      let patched = false;
      for (const [k, defVal] of Object.entries(defaults)) {
        if (node.inputs[k] === undefined || node.inputs[k] === "") {
          node.inputs[k] = defVal;
          patched = true;
        }
      }
      if (patched) {
        adjustments.push(`自动补齐节点 #${nodeId}(RIFE VFI) 缺失的必填参数`);
      }
    }

    // 11) Auto-match & auto-heal VHS_VideoCombine format and required fields
    if (node.class_type === "VHS_VideoCombine") {
      const defaults: Record<string, unknown> = {
        loop_count: 0,
        pingpong: false,
        save_output: true,
      };
      let patched = false;
      for (const [k, defVal] of Object.entries(defaults)) {
        if (node.inputs[k] === undefined || node.inputs[k] === "") {
          node.inputs[k] = defVal;
          patched = true;
        }
      }
      if (patched) {
        adjustments.push(`自动补齐节点 #${nodeId}(VHS_VideoCombine) 缺失的必填参数`);
      }
      if (vhsFormats.length > 0) {
        const req = String(node.inputs.format ?? "");
        if (!vhsFormats.includes(req)) {
          const best = findBestModelMatch(req, vhsFormats, [
            /h264-mp4/i,
            /mp4/i,
            /webp/i,
            /gif/i,
          ]);
          if (best) {
            node.inputs.format = best;
            if (best !== req) {
              adjustments.push(
                `VHS 导出格式「${req}」不可用，已自动切换为「${best}」`
              );
            }
          }
        }
      }
      // Guarantee browser-decodable 8-bit yuv420p H.264 on all video/h264-mp4 workflows
      if (String(node.inputs.format ?? "") === "video/h264-mp4") {
        if (!node.inputs.pix_fmt) node.inputs.pix_fmt = "yuv420p";
        if (node.inputs.crf === undefined) node.inputs.crf = 19;
        if (node.inputs.save_metadata === undefined) node.inputs.save_metadata = true;
      }
    }

    // 11b) Auto-bypass Qwen-Edit / Wan consistency helper nodes on older ComfyUI builds
    if (
      (node.class_type === "CFGNorm" || node.class_type === "ModelSamplingSD3") &&
      nodesPresent &&
      nodesPresent[node.class_type] === false
    ) {
      if (node.inputs.model !== undefined) {
        replaceNodeOutputRefs(wf, nodeId, 0, node.inputs.model);
      }
      toDelete.push(nodeId);
      adjustments.push(`ComfyUI 未安装 ${node.class_type}，已自动直连上游模型`);
      continue;
    }
    if (
      node.class_type === "FluxKontextMultiReferenceLatentMethod" &&
      nodesPresent &&
      nodesPresent["FluxKontextMultiReferenceLatentMethod"] === false
    ) {
      if (node.inputs.conditioning !== undefined) {
        replaceNodeOutputRefs(wf, nodeId, 0, node.inputs.conditioning);
      }
      toDelete.push(nodeId);
      adjustments.push(
        `ComfyUI 未安装 FluxKontextMultiReferenceLatentMethod，已自动直连条件输出`
      );
      continue;
    }
    if (
      node.class_type === "ImageScaleToTotalPixels" &&
      nodesPresent &&
      nodesPresent["ImageScaleToTotalPixels"] === false
    ) {
      if (node.inputs.image !== undefined) {
        replaceNodeOutputRefs(wf, nodeId, 0, node.inputs.image);
      }
      toDelete.push(nodeId);
      adjustments.push(
        `ComfyUI 未安装 ImageScaleToTotalPixels，已自动直连参考图输入`
      );
      continue;
    }

    // 12) Sanitize KSampler / KSamplerAdvanced numeric inputs and protect CFG/steps if a distillation LoRA was bypassed
    if (node.class_type === "KSampler" || node.class_type === "KSamplerAdvanced") {
      if (node.inputs.seed !== undefined && !Array.isArray(node.inputs.seed)) {
        node.inputs.seed = Math.max(0, Math.round(Number(node.inputs.seed) || 0));
      }
      if (node.inputs.noise_seed !== undefined && !Array.isArray(node.inputs.noise_seed)) {
        node.inputs.noise_seed = Math.max(
          0,
          Math.round(Number(node.inputs.noise_seed) || 0)
        );
      }
      if (node.inputs.steps !== undefined && !Array.isArray(node.inputs.steps)) {
        node.inputs.steps = Math.max(1, Math.round(Number(node.inputs.steps) || 20));
      }
      if (node.inputs.cfg !== undefined && !Array.isArray(node.inputs.cfg)) {
        const parsedCfg = Number(node.inputs.cfg);
        node.inputs.cfg = Number.isFinite(parsedCfg) && parsedCfg > 0 ? parsedCfg : 1.0;
      }
      if (bypassedDistillLora) {
        const curCfg = Number(node.inputs.cfg);
        const curSteps = Number(node.inputs.steps);
        if (hasWanUnet) {
          if (Number.isFinite(curCfg) && curCfg <= 1.5) {
            node.inputs.cfg = 5.0;
          }
          if (Number.isFinite(curSteps) && curSteps <= 8) {
            node.inputs.steps = 20;
            if (node.class_type === "KSamplerAdvanced") {
              if (Number(node.inputs.end_at_step) <= 8 && Number(node.inputs.end_at_step) < 100) {
                node.inputs.end_at_step = 10;
              }
              if (Number(node.inputs.start_at_step) > 0 && Number(node.inputs.start_at_step) < 10) {
                node.inputs.start_at_step = 10;
                node.inputs.end_at_step = 20;
              }
            }
          }
          adjustments.push(
            "已跳过未安装的 Wan 蒸馏 LoRA，自动恢复 KSampler 至 CFG 5.0 / 20 步以确保严格遵循提示词"
          );
        } else {
          if (Number.isFinite(curCfg) && curCfg <= 1.5) {
            node.inputs.cfg = 4.0;
          }
          if (Number.isFinite(curSteps) && curSteps <= 10) {
            node.inputs.steps = 20;
          }
          adjustments.push(
            "已跳过未安装的图像蒸馏 LoRA，自动恢复 KSampler 至 CFG 4.0 / 20 步"
          );
        }
      }
    }
  }

  for (const id of toDelete) {
    delete wf[id];
  }

  return { workflow: wf, adjustments };
}

/**
 * Uploads any local generated media file (PNG/JPG/WebP/SVG image, MP4/MOV video, WAV/MP3 audio)
 * into ComfyUI's `input/` folder via `/upload/image` so remote GPU servers (e.g. LightCC RTX 5090)
 * can load it natively in `LoadImage`, `VHS_LoadVideo`, and `LoadAudio`.
 */
export async function uploadMediaToComfyUI(params: {
  serverUrl: string;
  mediaUrl?: string;
  fallbackName?: string;
}): Promise<string> {
  const localPath = resolveLocalMediaPath(params.mediaUrl);
  if (!localPath) {
    return params.mediaUrl || params.fallbackName || "input.png";
  }

  const base = params.serverUrl.replace(/\/$/, "");
  let uploadPath = localPath;
  let fileName = path.basename(localPath);
  let ext = path.extname(fileName).toLowerCase();

  // ComfyUI LoadImage uses PIL and cannot decode SVG keyframes; rasterize to PNG automatically.
  if (ext === ".svg") {
    const pngPath = localPath.replace(/\.svg$/i, ".png");
    try {
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-f",
          "lavfi",
          "-i",
          "color=c=#11131a:s=544x960:d=1",
          "-frames:v",
          "1",
          pngPath,
        ],
        { timeout: 6000, windowsHide: true }
      );
      uploadPath = pngPath;
      fileName = path.basename(pngPath);
      ext = ".png";
    } catch {
      // fall through if ffmpeg unavailable
    }
  }

  const fileBytes = await fs.readFile(uploadPath);
  const mimeMap: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".flac": "audio/flac",
  };
  const mime = mimeMap[ext] ?? "application/octet-stream";

  const form = new FormData();
  form.append("image", new Blob([fileBytes], { type: mime }), fileName);
  form.append("type", "input");
  form.append("overwrite", "true");

  const res = await fetch(`${base}/upload/image`, {
    method: "POST",
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `ComfyUI 媒体上传失败 (${res.status}, ${fileName}): ${errText.slice(0, 160)}`
    );
  }

  const data = (await res.json()) as { name?: string; subfolder?: string };
  return data.subfolder ? `${data.subfolder}/${data.name}` : (data.name ?? fileName);
}

export async function uploadImageToComfyUI(params: {
  serverUrl: string;
  imageUrl?: string;
}): Promise<string> {
  return uploadMediaToComfyUI({
    serverUrl: params.serverUrl,
    mediaUrl: params.imageUrl,
    fallbackName: "input.png",
  });
}

/**
 * Subscribe to ComfyUI native WebSocket (/ws?clientId=...) for real-time sampling step progress.
 * Automatically degrades cleanly if WebSocket is blocked by a proxy.
 */
function attachComfyWebSocket(params: {
  serverUrl: string;
  clientId: string;
  onStep?: (step: { current: number; max: number }, pct: number) => void;
}): () => void {
  if (typeof WebSocket === "undefined") return () => {};
  try {
    const wsUrl =
      params.serverUrl
        .replace(/\/$/, "")
        .replace(/^http:\/\//i, "ws://")
        .replace(/^https:\/\//i, "wss://") +
      `/ws?clientId=${encodeURIComponent(params.clientId)}`;

    const ws = new WebSocket(wsUrl);
    ws.addEventListener("message", (event) => {
      try {
        if (typeof event.data !== "string") return;
        const msg = JSON.parse(event.data) as {
          type?: string;
          data?: { value?: number; max?: number };
        };
        if (
          msg.type === "progress" &&
          typeof msg.data?.value === "number" &&
          typeof msg.data?.max === "number" &&
          msg.data.max > 0
        ) {
          const pct = Math.min(
            95,
            Math.max(15, Math.round((msg.data.value / msg.data.max) * 85) + 10)
          );
          params.onStep?.({ current: msg.data.value, max: msg.data.max }, pct);
        }
      } catch {
        // ignore binary preview frames
      }
    });
    ws.addEventListener("error", () => {
      // silent fallback to HTTP polling
    });
    return () => {
      try {
        ws.close();
      } catch {
        // ignore
      }
    };
  } catch {
    return () => {};
  }
}

/**
 * Verifies a downloaded ComfyUI video file actually contains a decodable video stream
 * (preventing "audio-only / black screen" lip-sync artifacts!) and transcodes any non-browser-safe
 * pixel format (e.g. yuv420p10le / yuv444p) or non-h264 stream into universal H.264 yuv420p + faststart.
 */
export async function verifyAndNormalizeComfyVideo(
  filePath: string
): Promise<{
  normalized: boolean;
  width: number;
  height: number;
  hasAudio: boolean;
  codecName: string;
  pixFmt: string;
}> {
  let stdout = "";
  try {
    const res = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,codec_name,pix_fmt,width,height,nb_frames",
        "-of",
        "json",
        filePath,
      ],
      { timeout: 10_000, windowsHide: true }
    );
    stdout = res.stdout;
  } catch (err) {
    throw new Error(
      `ComfyUI 输出视频无法被 ffprobe 解析（文件损坏或格式异常）：${err instanceof Error ? err.message : String(err)}`
    );
  }

  const parsed = JSON.parse(stdout || "{}") as {
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      pix_fmt?: string;
      width?: number;
      height?: number;
      nb_frames?: string;
    }>;
  };
  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === "video");
  const hasAudio = streams.some((s) => s.codec_type === "audio");

  if (!videoStream || !videoStream.width || !videoStream.height) {
    throw new Error(
      `ComfyUI 返回的视频文件缺少有效画面轨（仅包含 ${hasAudio ? "音频轨" : "空流"}），已拦截防止黑屏/无画面产物`
    );
  }
  const nbFrames = Number(videoStream.nb_frames ?? 1);
  if (videoStream.nb_frames !== undefined && Number.isFinite(nbFrames) && nbFrames <= 0) {
    throw new Error("ComfyUI 返回的视频文件视频帧数为 0，已拦截防止无画面产物");
  }

  const codecName = (videoStream.codec_name ?? "").toLowerCase();
  const pixFmt = (videoStream.pix_fmt ?? "").toLowerCase();
  const browserSafe = codecName === "h264" && pixFmt === "yuv420p";

  if (!browserSafe) {
    const tmpPath = `${filePath}.norm.mp4`;
    try {
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-i",
          filePath,
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "19",
          "-pix_fmt",
          "yuv420p",
          ...(hasAudio ? ["-c:a", "aac", "-b:a", "128k"] : ["-an"]),
          "-movflags",
          "+faststart",
          tmpPath,
        ],
        { timeout: 45_000, windowsHide: true }
      );
      await fs.rename(tmpPath, filePath);
      return {
        normalized: true,
        width: videoStream.width,
        height: videoStream.height,
        hasAudio,
        codecName: "h264",
        pixFmt: "yuv420p",
      };
    } catch (normErr) {
      await fs.unlink(tmpPath).catch(() => {});
      throw new Error(
        `ComfyUI 输出视频编码 (${codecName}/${pixFmt}) 不兼容浏览器且转码失败：${normErr instanceof Error ? normErr.message : String(normErr)}`
      );
    }
  }

  return {
    normalized: false,
    width: videoStream.width,
    height: videoStream.height,
    hasAudio,
    codecName,
    pixFmt,
  };
}

export async function executeComfyWorkflow(params: {
  serverUrl: string;
  workflow: Record<string, unknown>;
  contentHash: string;
  mediaKind: "image" | "video" | "audio";
  onProgress?: (pct: number, step?: { current: number; max: number }) => void;
  onLog?: (
    level: "debug" | "info" | "warn" | "error",
    message: string,
    detail?: Record<string, unknown>
  ) => void;
}): Promise<{ fileUrl: string; promptId: string }> {
  const base = params.serverUrl.replace(/\/$/, "");
  const clientId = `dramaflow_${params.contentHash.slice(0, 8)}_${Date.now().toString(36)}`;

  // Reconcile workflow against actual installed ComfyUI models/LoRAs to eliminate 400 mismatches
  let finalWorkflow = params.workflow;
  const inventory = await getComfyInventory(base);
  if (
    inventory &&
    (inventory.ckpts.length > 0 ||
      inventory.unets.length > 0 ||
      inventory.loras.length > 0 ||
      inventory.upscaleModels.length > 0)
  ) {
    const reconciled = reconcileComfyWorkflowWithInventory(
      params.workflow,
      inventory
    );
    finalWorkflow = reconciled.workflow;
    if (reconciled.adjustments.length > 0) {
      params.onLog?.(
        "warn",
        `ComfyUI 模型自动适配（${reconciled.adjustments.length} 项）：${reconciled.adjustments.join("；")}`,
        { adjustments: reconciled.adjustments }
      );
    }
  }

  const closeWs = attachComfyWebSocket({
    serverUrl: base,
    clientId,
    onStep: (step, pct) => params.onProgress?.(pct, step),
  });

  try {
    const submitRes = await fetch(`${base}/prompt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: finalWorkflow, client_id: clientId }),
    });

    if (!submitRes.ok) {
      const rawErr = await submitRes.text().catch(() => "");
      const detailedError = parseComfyPromptError(submitRes.status, rawErr);
      params.onLog?.("error", detailedError, {
        httpStatus: submitRes.status,
        comfyResponse: rawErr.slice(0, 1200),
      });
      throw new Error(detailedError);
    }

    const { prompt_id: promptId } = (await submitRes.json()) as {
      prompt_id: string;
    };
    params.onLog?.(
      "info",
      `ComfyUI 任务已入队（prompt_id: ${promptId}），等待 GPU 推理完成…`,
      {
        promptId,
        serverUrl: base,
      }
    );
    params.onProgress?.(18);

    const deadline =
      Date.now() + (params.mediaKind === "video" ? 480_000 : 300_000);
    let outputFile: { filename: string; subfolder?: string; type?: string } | null =
      null;

    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1500));
      const histRes = await fetch(`${base}/history/${promptId}`);
      if (!histRes.ok) continue;
      const hist = (await histRes.json()) as Record<
        string,
        {
          status?: {
            status_str?: string;
            messages?: Array<[string, Record<string, unknown>]>;
          };
          outputs?: Record<
            string,
            {
              images?: Array<{
                filename: string;
                subfolder?: string;
                type?: string;
              }>;
              gifs?: Array<{
                filename: string;
                subfolder?: string;
                type?: string;
              }>;
              videos?: Array<{
                filename: string;
                subfolder?: string;
                type?: string;
              }>;
              audio?: Array<{
                filename: string;
                subfolder?: string;
                type?: string;
              }>;
            }
          >;
        }
      >;
      const record = hist[promptId];
      if (record?.status?.status_str === "error") {
        const execErr = record.status.messages?.find(
          (m) => m[0] === "execution_error"
        )?.[1];
        const msg = execErr
          ? `ComfyUI 运行时节点 #${String(execErr.node_id ?? "")}(${String(execErr.node_type ?? "")}) 报错：${String(execErr.exception_message ?? "未知异常")}`
          : `ComfyUI 任务执行失败 (prompt_id=${promptId})`;
        throw new Error(msg);
      }
      if (record?.outputs) {
        for (const out of Object.values(record.outputs)) {
          const candidate =
            params.mediaKind === "audio"
              ? out.audio?.[0]
              : params.mediaKind === "video"
                ? out.gifs?.[0] ?? out.videos?.[0] ?? out.images?.[0]
                : out.images?.[0];
          if (candidate) {
            outputFile = candidate;
            break;
          }
        }
        if (outputFile) break;
      }
    }

    if (!outputFile) {
      throw new Error(`ComfyUI 任务超时或未返回产物 (prompt_id=${promptId})`);
    }

    const query = new URLSearchParams({
      filename: outputFile.filename,
      subfolder: outputFile.subfolder ?? "",
      type: outputFile.type ?? "output",
    });
    const dlRes = await fetch(`${base}/view?${query.toString()}`);
    if (!dlRes.ok) {
      throw new Error(`ComfyUI 下载产物失败 (${dlRes.status})`);
    }

    const ext =
      path.extname(outputFile.filename) ||
      (params.mediaKind === "audio"
        ? ".mp3"
        : params.mediaKind === "video"
          ? ".mp4"
          : ".png");
    // Avoid filename collisions when callers pass prefixed/suffixed hashes (e.g. `${hash}_seg2`, `${hash}_s2v_1`)
    const safeFileTag = /^[a-f0-9]{12,64}$/i.test(params.contentHash)
      ? params.contentHash.slice(0, 12)
      : createHash("sha256").update(params.contentHash).digest("hex").slice(0, 16);
    const localName = `comfy_${safeFileTag}${ext}`;
    const targetDir = path.join(process.cwd(), "public", "generated");
    await fs.mkdir(targetDir, { recursive: true });
    const localPath = path.join(targetDir, localName);
    const bytes = Buffer.from(await dlRes.arrayBuffer());
    await fs.writeFile(localPath, bytes);

    if (params.mediaKind === "video") {
      const check = await verifyAndNormalizeComfyVideo(localPath);
      if (check.normalized) {
        params.onLog?.(
          "info",
          `已自动将 ComfyUI 视频规范化为浏览器通用 H.264 yuv420p (${check.width}×${check.height} · ${check.hasAudio ? "含音轨" : "纯画面"})`
        );
      }
    }

    params.onProgress?.(100);

    return { fileUrl: `/api/media/${localName}`, promptId };
  } finally {
    closeWs();
  }
}
