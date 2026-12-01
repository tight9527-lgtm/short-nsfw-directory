import fs from "fs/promises";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { describe, expect, it } from "vitest";
import {
  canUseWan22S2V,
  injectComfyTemplate,
  LATENTSYNC_LIPSYNC_COMFY_TEMPLATE,
  reconcileComfyWorkflowWithInventory,
  verifyAndNormalizeComfyVideo,
  WAN22_S2V_COMFY_TEMPLATE,
} from "@/lib/engine/adapters/comfyui";
import { compileI2VMotionPrompt } from "@/lib/engine/fluxPromptCompiler";
import { evaluateLipSyncGate } from "@/lib/engine/continuity";
import type { CharacterAsset } from "@/types/workflow";

const execFileAsync = promisify(execFile);

const HERO: CharacterAsset = {
  id: "hero_1",
  name: "周东飞",
  alias: "周东飞",
  role: "男主 · 隐锋退伍保镖",
  appearance: "24岁中国青年男性，宽肩窄腰",
  outfit: "白色衬衫配藏青马甲",
  styleTags: "35mm ARRI",
  accentColor: "#38BDF8",
  referenceImages: [],
  loraName: "",
  voiceId: "cosy_male_dramatic_01",
  syntheticOnly: true,
};

describe("v0.33 LipSync No-Video Fix & Wan 2.2 S2V Talking Acting", () => {
  it("builds Wan 2.2 S2V template with Chinese wav2vec2, 16fps, yuv420p and reconciles S2V inventory cleanly", () => {
    const inv = {
      fetchedAt: Date.now(),
      ckpts: [],
      loras: ["wan22_lightning_4step.safetensors"],
      unets: [
        "wan2.2_i2v_14B_fp8.safetensors",
        "wan2.2_s2v_14B_fp8_scaled.safetensors",
      ],
      clips: ["umt5_xxl_fp8_e4m3fn.safetensors"],
      vaes: ["wan_2.1_vae.safetensors"],
      upscaleModels: [],
      rifeModels: [],
      vhsFormats: ["video/h264-mp4"],
      ltxTextEncoders: [],
      pulidModels: [],
      audioEncoders: [
        "wav2vec2-chinese-base_fp32.safetensors",
        "wav2vec2_large_english_fp16.safetensors",
      ],
      nodesPresent: {
        WanSoundImageToVideo: true,
        AudioEncoderLoader: true,
        AudioEncoderEncode: true,
        VideoLengthAdjuster: true,
      },
    };
    expect(canUseWan22S2V(inv)).toBe(true);

    const s2vWf = injectComfyTemplate(WAN22_S2V_COMFY_TEMPLATE, {
      PROMPT: "Chinese man speaking dialogue aloud",
      NEGATIVE_PROMPT: "closed mouth, blurry",
      SEED: 42,
      STEPS: 4,
      CFG: 1.0,
      WIDTH: 544,
      HEIGHT: 960,
      LORA_NAME: "wan22_lightning_4step.safetensors",
      LORA_STRENGTH: 1.0,
      INPUT_IMAGE: "hero.png",
      INPUT_AUDIO: "speech.wav",
      AUDIO_ENCODER: "wav2vec2_large_english_fp16.safetensors",
      FRAMES: 65,
      FPS: 16,
    }) as Record<string, { class_type: string; inputs: Record<string, unknown> }>;

    expect(s2vWf["12c"].class_type).toBe("AudioEncoderLoader");
    expect(s2vWf["12c"].inputs.audio_encoder_name).toBe(
      "wav2vec2_large_english_fp16.safetensors"
    );
    expect(s2vWf["15"].class_type).toBe("WanSoundImageToVideo");
    expect(s2vWf["15"].inputs.audio_encoder_output).toEqual(["12d", 0]);
    expect(s2vWf["15"].inputs.ref_image).toEqual(["12", 0]);
    expect(s2vWf["17"].inputs.pix_fmt).toBe("yuv420p");
    expect(s2vWf["17"].inputs.frame_rate).toBe(16);

    const rec = reconcileComfyWorkflowWithInventory(s2vWf, inv);
    expect(rec.adjustments).toEqual([]);

    // Passing 13-layer base encoder must automatically auto-heal to 25-layer Wav2Vec2-Large!
    const badBaseWf = injectComfyTemplate(WAN22_S2V_COMFY_TEMPLATE, {
      PROMPT: "test",
      NEGATIVE_PROMPT: "blurry",
      SEED: 1,
      STEPS: 4,
      CFG: 1.0,
      WIDTH: 544,
      HEIGHT: 960,
      LORA_NAME: "wan22_lightning_4step.safetensors",
      LORA_STRENGTH: 1.0,
      INPUT_IMAGE: "hero.png",
      INPUT_AUDIO: "speech.wav",
      AUDIO_ENCODER: "wav2vec2-chinese-base_fp32.safetensors",
      FRAMES: 65,
      FPS: 16,
    });
    const healed = reconcileComfyWorkflowWithInventory(badBaseWf, inv);
    expect(
      (healed.workflow["12c"] as { inputs: Record<string, unknown> }).inputs
        .audio_encoder_name
    ).toBe("wav2vec2_large_english_fp16.safetensors");
  });

  it("chains VideoLengthAdjuster + yuv420p in LatentSync template and auto-bypasses when uninstalled", () => {
    const lsWf = injectComfyTemplate(LATENTSYNC_LIPSYNC_COMFY_TEMPLATE, {
      INPUT_VIDEO: "clip.mp4",
      INPUT_AUDIO: "voice.wav",
      SEED: 42,
      STEPS: 20,
      FPS: 25,
      SYNC_STRENGTH: 1.5,
    }) as Record<string, { class_type: string; inputs: Record<string, unknown> }>;

    expect(lsWf["21b"].class_type).toBe("VideoLengthAdjuster");
    expect(lsWf["22"].inputs.images).toEqual(["21b", 0]);
    expect(lsWf["22"].inputs.audio).toEqual(["21b", 1]);
    expect(lsWf["23"].inputs.pix_fmt).toBe("yuv420p");

    // Older ComfyUI without VideoLengthAdjuster -> seamlessly rewires node 22 directly to nodes 20 & 21
    const bypassed = reconcileComfyWorkflowWithInventory(lsWf, {
      vhsFormats: ["video/h264-mp4"],
      nodesPresent: { VideoLengthAdjuster: false },
    });
    expect(bypassed.workflow["21b"]).toBeUndefined();
    const lsNode = bypassed.workflow["22"] as { inputs: Record<string, unknown> };
    expect(lsNode.inputs.images).toEqual(["20", 0]);
    expect(lsNode.inputs.audio).toEqual(["21", 0]);
  });

  it("rejects audio-only MP4s (preventing black-screen audio-only lipsync) and normalizes 10-bit video to browser yuv420p", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "dramaflow-v033-"));
    const audioOnlyMp4 = path.join(tmpDir, "audio_only.mp4");
    const tenBitMp4 = path.join(tmpDir, "tenbit.mp4");

    try {
      // 1) Create an audio-only .mp4 (the exact failure mode of "没有画面只有语音")
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-f",
          "lavfi",
          "-t",
          "1",
          "-i",
          "sine=frequency=440:sample_rate=24000",
          "-c:a",
          "aac",
          audioOnlyMp4,
        ],
        { timeout: 10_000, windowsHide: true }
      );
      await expect(verifyAndNormalizeComfyVideo(audioOnlyMp4)).rejects.toThrow(
        /缺少有效画面轨/
      );

      // 2) Create a yuv444p (non-browser-safe) MP4 with audio and verify auto-normalization to h264 yuv420p
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-f",
          "lavfi",
          "-t",
          "1",
          "-i",
          "color=c=0x1e293b:s=320x480:r=16",
          "-f",
          "lavfi",
          "-t",
          "1",
          "-i",
          "sine=frequency=440:sample_rate=24000",
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv444p",
          "-c:a",
          "aac",
          tenBitMp4,
        ],
        { timeout: 15_000, windowsHide: true }
      );

      const res = await verifyAndNormalizeComfyVideo(tenBitMp4);
      expect(res.normalized).toBe(true);
      expect(res.codecName).toBe("h264");
      expect(res.pixFmt).toBe("yuv420p");
      expect(res.hasAudio).toBe(true);
      expect(res.width).toBe(320);
      expect(res.height).toBe(480);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it("injects vivid speaking/acting prompt cues for dialogue shots and keeps dialogue shots enabled in LipSync gate", () => {
    const speakingPrompt = compileI2VMotionPrompt({
      rawPrompt: "@周东飞 愤怒质问对手",
      cameraMove: "推镜",
      emotion: "愤怒",
      matchedAssets: [HERO],
      hasDialogue: true,
      isS2V: true,
    });
    expect(speakingPrompt).toMatch(/actively speaking dialogue aloud/i);
    expect(speakingPrompt).toMatch(/mouth, lips, and jaw movement/i);
    expect(speakingPrompt).toMatch(/fierce emotional acting/i);

    // Regular two-person confrontation dialogue shot MUST NOT be skipped anymore
    const confrontationGate = evaluateLipSyncGate({
      shotSpec: {
        id: "s2",
        shotIndex: 2,
        title: "双人对峙",
        shotSize: "近景",
        cameraMove: "环绕",
        visualPrompt: "双人近景对峙质问",
        dialogue: "你以为销毁记录就没事了？",
        emotion: "愤怒",
        characterAliases: ["周东飞", "苏璃"],
        estimatedDurationSec: 6,
      },
    });
    expect(confrontationGate.shouldRun).toBe(true);
  });
});
