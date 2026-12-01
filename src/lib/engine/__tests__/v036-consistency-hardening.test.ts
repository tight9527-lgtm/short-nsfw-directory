import { describe, expect, it } from "vitest";
import { buildRichCharacterAsset } from "@/lib/agent/characterProfiler";
import { resolveAssetContext } from "@/lib/assets/resolver";
import {
  buildQwenImageEditMultiRefWorkflow,
  buildWan22DualExpertI2VWorkflow,
  canUseWan22DualExpertI2V,
  findWan22DualExpertConfig,
  reconcileComfyWorkflowWithInventory,
  WAN22_S2V_COMFY_TEMPLATE,
  type ComfyInstalledInventory,
} from "@/lib/engine/adapters/comfyui";
import {
  computeCharacterVoiceSeed,
  resolveQwen3Speaker,
} from "@/lib/engine/adapters/tts";
import {
  compileCharacterPortraitPromptForQwenImage,
  compileMultiCharacterEditPrompt,
  compileSceneConceptPromptForQwenImage,
} from "@/lib/engine/fluxPromptCompiler";
import type { SceneAsset } from "@/types/workflow";

const FULL_DUAL_INVENTORY: ComfyInstalledInventory = {
  fetchedAt: Date.now(),
  ckpts: [],
  unets: [
    "qwen_image_2512_fp8_e4m3fn.safetensors",
    "qwen_image_edit_2511_fp8_fix_by_FeiHou.safetensors",
    "wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors",
    "wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors",
    "wan2.2_s2v_14B_fp8_scaled.safetensors",
  ],
  vaes: ["qwen_image_vae.safetensors", "wan_2.1_vae.safetensors"],
  clips: [
    "qwen_2.5_vl_7b_fp8_scaled.safetensors",
    "umt5_xxl_fp8_e4m3fn.safetensors",
  ],
  loras: [
    "Qwen-Image-Edit-2511-Lightning-8steps-V1.0-bf16.safetensors",
    "wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors",
    "wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors",
    "wan22_lightning_4step.safetensors",
  ],
  upscaleModels: [],
  rifeModels: [],
  vhsFormats: ["video/h264-mp4"],
  ltxTextEncoders: [],
  pulidModels: [],
  audioEncoders: ["wav2vec2_large_english_fp16.safetensors"],
  nodesPresent: {
    UNETLoader: true,
    CLIPLoader: true,
    TextEncodeQwenImageEditPlus: true,
    EmptySD3LatentImage: true,
    CFGNorm: true,
    FluxKontextMultiReferenceLatentMethod: true,
    ImageScaleToTotalPixels: true,
    ModelSamplingSD3: true,
    KSamplerAdvanced: true,
  },
};

describe("v0.36 Full-Pipeline Consistency Hardening", () => {
  it("wires ImageScaleToTotalPixels, CFGNorm, and FluxKontextMultiReferenceLatentMethod(index_timestep_zero) into Qwen-Edit and bypasses cleanly on legacy ComfyUI", () => {
    const wf = buildQwenImageEditMultiRefWorkflow({
      image1: "hero.png",
      image2: "heroine.png",
      image3: "corridor.png",
      prompt: "测试多人锁脸换装",
      width: 1024,
      height: 768,
      seed: 123,
      use8StepLora: true,
      steps: 8,
    }) as Record<string, { class_type: string; inputs: Record<string, unknown> }>;

    expect(wf["1d"].class_type).toBe("CFGNorm");
    expect(wf["1d"].inputs.strength).toBe(1.0);
    expect(wf["10s"].class_type).toBe("ImageScaleToTotalPixels");
    expect(wf["10s"].inputs.megapixels).toBe(1.0);
    expect(wf["11s"].class_type).toBe("ImageScaleToTotalPixels");
    expect(wf["12s"].class_type).toBe("ImageScaleToTotalPixels");
    expect(wf["3"].inputs.image1).toEqual(["10s", 0]);
    expect(wf["3"].inputs.image2).toEqual(["11s", 0]);
    expect(wf["3"].inputs.image3).toEqual(["12s", 0]);
    expect(wf["3r"].class_type).toBe("FluxKontextMultiReferenceLatentMethod");
    expect(wf["3r"].inputs.reference_latents_method).toBe("index_timestep_zero");
    expect(wf["4r"].class_type).toBe("FluxKontextMultiReferenceLatentMethod");
    expect(wf["6"].inputs.model).toEqual(["1d", 0]);
    expect(wf["6"].inputs.positive).toEqual(["3r", 0]);
    expect(wf["6"].inputs.negative).toEqual(["4r", 0]);

    const downgraded = reconcileComfyWorkflowWithInventory(wf, {
      nodesPresent: {
        CFGNorm: false,
        FluxKontextMultiReferenceLatentMethod: false,
        ImageScaleToTotalPixels: false,
      },
    }).workflow as Record<string, { inputs: Record<string, unknown> }>;

    expect(downgraded["1d"]).toBeUndefined();
    expect(downgraded["3r"]).toBeUndefined();
    expect(downgraded["10s"]).toBeUndefined();
    expect(downgraded["6"].inputs.model).toEqual(["1c", 0]);
    expect(downgraded["6"].inputs.positive).toEqual(["3", 0]);
    expect(downgraded["3"].inputs.image1).toEqual(["10", 0]);
  });

  it("wires Wan 2.2 Dual-Expert High/Low-Noise I2V with ModelSamplingSD3 + KSamplerAdvanced(0..2 -> 2..4) and reconciles distinct UNETs", () => {
    expect(canUseWan22DualExpertI2V(FULL_DUAL_INVENTORY)).toBe(true);
    const cfg = findWan22DualExpertConfig(FULL_DUAL_INVENTORY)!;
    expect(cfg.highNoiseUnet).toContain("high_noise");
    expect(cfg.lowNoiseUnet).toContain("low_noise");
    expect(cfg.highNoiseLora).toContain("high_noise");
    expect(cfg.lowNoiseLora).toContain("low_noise");

    const wf = buildWan22DualExpertI2VWorkflow({
      prompt: "slow smooth dolly push-in",
      inputImage: "shot1.png",
      width: 768,
      height: 576,
      frames: 33,
      fps: 16,
      seed: 350044,
      useLightningLora: true,
    }) as Record<string, { class_type: string; inputs: Record<string, unknown> }>;

    expect(wf["10h"].inputs.unet_name).toContain("high_noise");
    expect(wf["10l"].inputs.unet_name).toContain("low_noise");
    expect(wf["13hs"].class_type).toBe("ModelSamplingSD3");
    expect(wf["13hs"].inputs.shift).toBe(5.0);
    expect(wf["16h"].class_type).toBe("KSamplerAdvanced");
    expect(wf["16h"].inputs.start_at_step).toBe(0);
    expect(wf["16h"].inputs.end_at_step).toBe(2);
    expect(wf["16h"].inputs.return_with_leftover_noise).toBe("enable");
    expect(wf["16l"].class_type).toBe("KSamplerAdvanced");
    expect(wf["16l"].inputs.add_noise).toBe("disable");
    expect(wf["16l"].inputs.start_at_step).toBe(2);
    expect(wf["16l"].inputs.end_at_step).toBe(4);
    expect(wf["16l"].inputs.return_with_leftover_noise).toBe("disable");

    // Reconciler keeps alternative naming variants distinct for High vs Low UNETs
    const rec = reconcileComfyWorkflowWithInventory(wf, {
      unets: [
        "Wan2_2-I2V-A14B-HIGH_fp8_e4m3fn_scaled_KJ.safetensors",
        "Wan2_2-I2V-A14B-LOW_fp8_e4m3fn_scaled_KJ.safetensors",
      ],
      loras: [],
    }).workflow as Record<string, { inputs: Record<string, unknown> }>;
    expect(rec["10h"].inputs.unet_name).toContain("HIGH");
    expect(rec["10l"].inputs.unet_name).toContain("LOW");

    // S2V also gets ModelSamplingSD3(shift=8.0) and euler sampler
    const s2v = WAN22_S2V_COMFY_TEMPLATE as Record<
      string,
      { class_type: string; inputs: Record<string, unknown> }
    >;
    expect(s2v["13s"].class_type).toBe("ModelSamplingSD3");
    expect(s2v["13s"].inputs.shift).toBe(8.0);
    expect(s2v["16"].inputs.sampler_name).toBe("euler");
  });

  it("produces clean neutral casting portraits, balanced outfit-swap parentheses, and pure empty-set Chinese scene prompts", () => {
    const hero = buildRichCharacterAsset({
      id: "m1",
      name: "周东飞",
      role: "男主 · 保镖",
      genre: "都市悬疑",
      accentColor: "#38BDF8",
      slotIndex: 0,
    });
    const portrait = compileCharacterPortraitPromptForQwenImage({
      character: { ...hero, castIndex: 0 },
    });
    expect(portrait.prompt).toMatch(/柔和|棚拍|自然日光|窗光/);
    expect(portrait.prompt).not.toMatch(/雨夜|街灯/);

    const heroine = buildRichCharacterAsset({
      id: "f1",
      name: "林清芳",
      role: "女主 · 女警",
      genre: "都市悬疑",
      accentColor: "#F43F5E",
      slotIndex: 1,
    });
    const longOutfit = {
      id: "out_long",
      name: "便衣行动装",
      sceneContext: "雨夜",
      description:
        "洗得略微发软的深炭灰纯棉连帽卫衣外罩平价军绿水洗帆布工装夹克（袖口微卷露结实小臂与黑色运动护腕，领口微皱带雨水湿痕）",
    };
    const edit = compileMultiCharacterEditPrompt({
      rawChinesePrompt: "@周东飞 与 @林清芳 在走廊对峙",
      characters: [
        { asset: hero, outfit: longOutfit, imageSlot: 1 },
        { asset: heroine, outfit: heroine.outfits![0], imageSlot: 2 },
      ],
    });
    expect(edit.prompt).toContain("将其服装完整更换为");
    const openCount = (edit.prompt.match(/（/g) ?? []).length;
    const closeCount = (edit.prompt.match(/）/g) ?? []).length;
    expect(openCount).toBe(closeCount);

    const scene: SceneAsset = {
      id: "sc_corridor",
      alias: "心怡走廊",
      name: "心怡酒店深夜走廊",
      environment: "深长木质走廊，墙面挂暖黄壁灯，尽头玻璃大门外雨夜霓虹",
      lighting: "3200K 暖金壁灯与 5600K 冷青逆光",
      cameraNotes: "24mm 平视广角",
      styleTags: "realistic",
      accentColor: "#06B6D4",
    };
    const scenePrompt = compileSceneConceptPromptForQwenImage({ scene });
    expect(scenePrompt.prompt).toContain("无人空镜");
    expect(scenePrompt.prompt).toContain("心怡酒店深夜走廊");
    expect(scenePrompt.negativePrompt).toContain("人物");
  });

  it("invalidates assetDigest when reference portraits, outfit images, or scene concept art change, and locks TTS voice seeds per character", () => {
    const hero = buildRichCharacterAsset({
      id: "m1",
      name: "周东飞",
      role: "男主",
      genre: "都市",
      accentColor: "#38BDF8",
      slotIndex: 0,
    });
    hero.referenceImages = ["/api/media/portrait_v1.png"];
    const scene: SceneAsset = {
      id: "sc1",
      alias: "走廊",
      name: "酒店走廊",
      environment: "昏暗走廊",
      lighting: "暖黄壁灯",
      cameraNotes: "35mm",
      styleTags: "realistic",
      accentColor: "#06B6D4",
      referenceImageUrl: "/api/media/scene_v1.png",
    };

    const digest1 = resolveAssetContext({
      prompt: "@周东飞 在 #走廊 环视",
      vaultAssets: [hero],
      vaultScenes: [scene],
    }).assetDigest;

    const heroV2 = { ...hero, referenceImages: ["/api/media/portrait_v2.png"] };
    const digest2 = resolveAssetContext({
      prompt: "@周东飞 在 #走廊 环视",
      vaultAssets: [heroV2],
      vaultScenes: [scene],
    }).assetDigest;
    expect(digest2).not.toBe(digest1);

    const sceneV2 = { ...scene, referenceImageUrl: "/api/media/scene_v2.png" };
    const digest3 = resolveAssetContext({
      prompt: "@周东飞 在 #走廊 环视",
      vaultAssets: [hero],
      vaultScenes: [sceneV2],
    }).assetDigest;
    expect(digest3).not.toBe(digest1);

    // Character voice seed determinism & Mandarin speaker consistency
    const seedA1 = computeCharacterVoiceSeed(hero, "周东飞");
    const seedA2 = computeCharacterVoiceSeed(hero, "周东飞");
    const seedB = computeCharacterVoiceSeed(
      { ...hero, id: "m2", alias: "张所长", name: "张所长" },
      "张所长"
    );
    expect(seedA1).toBe(seedA2);
    expect(seedA1).not.toBe(seedB);
    expect(resolveQwen3Speaker("male_young", undefined, "mandarin")).toBe("Uncle_fu");
    expect(resolveQwen3Speaker("female_crisp", undefined, "mandarin")).toBe("Vivian");
  });
});
