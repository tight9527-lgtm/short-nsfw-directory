import { describe, expect, it } from "vitest";
import {
  COMFY_PROJECT_REQUIREMENTS,
  extractComfySpecOptions,
  FLUX_T2I_COMFY_TEMPLATE,
  injectComfyTemplate,
  LATENTSYNC_LIPSYNC_COMFY_TEMPLATE,
  LTX2_I2V_COMFY_TEMPLATE,
  reconcileComfyWorkflowWithInventory,
  RIFE_UPSCALE_COMFY_TEMPLATE,
  SDXL_T2I_COMFY_TEMPLATE,
  WAN22_I2V_COMFY_TEMPLATE,
} from "@/lib/engine/adapters/comfyui";

describe("v0.15 ComfyUI Full Model Suite & v0.46+ COMBO Schema", () => {
  it("extracts options from both legacy array and v0.46+ COMBO specs", () => {
    expect(
      extractComfySpecOptions([["flux1-dev-fp8.safetensors", "sdxl.safetensors"]])
    ).toEqual(["flux1-dev-fp8.safetensors", "sdxl.safetensors"]);

    expect(
      extractComfySpecOptions([
        "COMBO",
        {
          multiselect: false,
          options: ["4x-UltraSharp.pth", "RealESRGAN_x4plus.pth"],
        },
      ])
    ).toEqual(["4x-UltraSharp.pth", "RealESRGAN_x4plus.pth"]);

    expect(extractComfySpecOptions(["INT", { default: 1 }])).toEqual([]);
  });

  it("defines all 14 required ComfyUI model & node checks across T2I, I2V, TTS, LipSync, Upscale", () => {
    expect(COMFY_PROJECT_REQUIREMENTS.length).toBe(14);
    const categories = new Set(COMFY_PROJECT_REQUIREMENTS.map((r) => r.category));
    expect(categories).toEqual(new Set(["t2i", "i2v", "tts", "lipsync", "upscale", "nodes"]));
  });

  it("populates all required ComfyUI v0.46+ fields in LatentSync and RIFE+Upscale templates", () => {
    const ls = injectComfyTemplate(LATENTSYNC_LIPSYNC_COMFY_TEMPLATE, {
      INPUT_VIDEO: "clip_01.mp4",
      INPUT_AUDIO: "voice_01.wav",
      SEED: 42,
      STEPS: 20,
      FPS: 25,
      SYNC_STRENGTH: 1.5,
    }) as Record<string, { class_type: string; inputs: Record<string, unknown> }>;

    expect(ls["20"].class_type).toBe("VHS_LoadVideo");
    expect(ls["20"].inputs).toMatchObject({
      video: "clip_01.mp4",
      force_rate: 25,
      custom_width: 0,
      custom_height: 0,
      frame_load_cap: 0,
      skip_first_frames: 0,
      select_every_nth: 1,
    });
    expect(ls["21"].class_type).toBe("LoadAudio");
    expect(ls["21"].inputs.audio).toBe("voice_01.wav");
    expect(ls["22"].inputs.lips_expression).toBe(1.5);
    expect(ls["23"].inputs).toMatchObject({
      frame_rate: 25,
      loop_count: 0,
      pingpong: false,
      save_output: true,
    });

    const up = injectComfyTemplate(RIFE_UPSCALE_COMFY_TEMPLATE, {
      INPUT_VIDEO: "clip_01.mp4",
      TARGET_FPS: 60,
      SCALE_FACTOR: 2,
    }) as Record<string, { class_type: string; inputs: Record<string, unknown> }>;

    expect(up["30"].inputs).toMatchObject({
      video: "clip_01.mp4",
      force_rate: 0,
      custom_width: 0,
      custom_height: 0,
      frame_load_cap: 0,
      skip_first_frames: 0,
      select_every_nth: 1,
    });
    expect(up["33"].class_type).toBe("RIFE VFI");
    expect(up["33"].inputs).toMatchObject({
      ckpt_name: "rife47.pth",
      clear_cache_after_n_frames: 10,
      multiplier: 2,
      fast_mode: true,
      ensemble: true,
      scale_factor: 1.0,
    });
    expect(up["34"].inputs).toMatchObject({
      frame_rate: 60,
      loop_count: 0,
      pingpong: false,
      save_output: true,
    });
  });

  it("reconciles SDXL, LTX-2, Wan2.2, Upscale and RIFE models cleanly against installed inventory", () => {
    const fullInventory = {
      ckpts: [
        "flux1-dev-fp8.safetensors",
        "SDXL/realvisxlV50_v50LightningBakedvae.safetensors",
        "ltx-2-19b-distilled-fp8.safetensors",
      ],
      loras: ["wan22_lightning_4step.safetensors"],
      unets: ["wan2.2_i2v_14B_fp8.safetensors"],
      clips: ["umt5_xxl_fp8_e4m3fn.safetensors"],
      vaes: ["wan_2.1_vae.safetensors"],
      upscaleModels: ["4x-UltraSharp.pth"],
      rifeModels: ["rife47.pth"],
      vhsFormats: ["video/h264-mp4"],
      ltxTextEncoders: ["gemma_3_12B_it_fp8_e4m3fn.safetensors"],
    };

    // Flux with uninstalled placeholder LoRA -> cleanly bypasses LoRA
    const fluxWf = injectComfyTemplate(FLUX_T2I_COMFY_TEMPLATE, {
      PROMPT: "cinematic portrait",
      NEGATIVE_PROMPT: "blurry",
      SEED: 1,
      STEPS: 20,
      WIDTH: 768,
      HEIGHT: 1344,
      LORA_NAME: "char_missing.safetensors",
      LORA_STRENGTH: 0.8,
    });
    const fluxRec = reconcileComfyWorkflowWithInventory(fluxWf, fullInventory);
    expect(fluxRec.workflow["2"]).toBeUndefined();
    expect(fluxRec.adjustments.length).toBe(1);

    // SDXL exact match with no LoRA
    const sdxlWf = injectComfyTemplate(SDXL_T2I_COMFY_TEMPLATE, {
      PROMPT: "realistic urban night street",
      NEGATIVE_PROMPT: "cartoon",
      SEED: 2,
      STEPS: 8,
      WIDTH: 768,
      HEIGHT: 1344,
      LORA_NAME: "none",
      LORA_STRENGTH: 0.8,
    });
    const sdxlRec = reconcileComfyWorkflowWithInventory(sdxlWf, fullInventory);
    expect((sdxlRec.workflow["1"] as { inputs: { ckpt_name: string } }).inputs.ckpt_name).toBe(
      "SDXL/realvisxlV50_v50LightningBakedvae.safetensors"
    );

    // Wan 2.2 with Lightning LoRA -> keeps node "13"
    const wanWf = injectComfyTemplate(WAN22_I2V_COMFY_TEMPLATE, {
      PROMPT: "slow dolly in",
      NEGATIVE_PROMPT: "blurry",
      SEED: 3,
      STEPS: 4,
      WIDTH: 544,
      HEIGHT: 960,
      LORA_NAME: "wan22_lightning_4step.safetensors",
      LORA_STRENGTH: 1.0,
      INPUT_IMAGE: "frame.png",
      FRAMES: 49,
      FPS: 24,
    });
    const wanRec = reconcileComfyWorkflowWithInventory(wanWf, fullInventory);
    expect(wanRec.workflow["13"]).toBeDefined();
    expect(wanRec.adjustments).toEqual([]);

    // LTX-2 exact match -> zero adjustments
    const ltxWf = injectComfyTemplate(LTX2_I2V_COMFY_TEMPLATE, {
      PROMPT: "slow dolly in",
      NEGATIVE_PROMPT: "blurry",
      SEED: 4,
      STEPS: 8,
      WIDTH: 512,
      HEIGHT: 896,
      INPUT_IMAGE: "frame.png",
      FRAMES: 49,
      FPS: 24,
    });
    const ltxRec = reconcileComfyWorkflowWithInventory(ltxWf, fullInventory);
    expect(ltxRec.adjustments).toEqual([]);

    // Upscale + RIFE exact match -> zero adjustments
    const upWf = injectComfyTemplate(RIFE_UPSCALE_COMFY_TEMPLATE, {
      INPUT_VIDEO: "clip.mp4",
      TARGET_FPS: 60,
      SCALE_FACTOR: 2,
    });
    const upRec = reconcileComfyWorkflowWithInventory(upWf, fullInventory);
    expect(upRec.adjustments).toEqual([]);

    // Legacy custom template missing VHS_LoadVideo / RIFE VFI / VHS_VideoCombine required fields -> auto-healed!
    const legacyIncomplete = {
      "30": { class_type: "VHS_LoadVideo", inputs: { video: "clip.mp4" } },
      "33": { class_type: "RIFE VFI", inputs: { ckpt_name: "rife47.pth", frames: ["30", 0] } },
      "34": { class_type: "VHS_VideoCombine", inputs: { images: ["33", 0], frame_rate: 60, filename_prefix: "x", format: "video/h264-mp4" } },
    };
    const healed = reconcileComfyWorkflowWithInventory(legacyIncomplete, fullInventory);
    expect((healed.workflow["30"] as { inputs: Record<string, unknown> }).inputs.select_every_nth).toBe(1);
    expect((healed.workflow["33"] as { inputs: Record<string, unknown> }).inputs.clear_cache_after_n_frames).toBe(10);
    expect((healed.workflow["34"] as { inputs: Record<string, unknown> }).inputs.save_output).toBe(true);
    expect(healed.adjustments.length).toBe(3);
  });
});
