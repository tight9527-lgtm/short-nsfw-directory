import { describe, expect, it } from "vitest";
import { buildRichCharacterAsset } from "@/lib/agent/characterProfiler";
import { resolveAssetContext } from "@/lib/assets/resolver";
import {
  compileCharacterPortraitPromptForFlux,
  compileCharacterPortraitPromptForQwenImage,
  compileMultiCharacterEditPrompt,
} from "@/lib/engine/fluxPromptCompiler";
import {
  buildQwenImageEditMultiRefWorkflow,
  buildWanVaceMultiRefWorkflow,
  canUseQwenImage2512,
  canUseQwenImageEditMultiRef,
  canUseWanFLF2V,
  canUseWanVaceMultiRef,
  injectComfyTemplate,
  QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE,
  reconcileComfyWorkflowWithInventory,
  WAN21_FLF2V_COMFY_TEMPLATE,
  type ComfyInstalledInventory,
} from "@/lib/engine/adapters/comfyui";
import { runStoryboardDirectorAgent } from "@/lib/agent/pipeline/agents/storyboardDirector";
import type { SceneAsset, WorldContextBible } from "@/types/workflow";

const FULL_V034_INVENTORY: ComfyInstalledInventory = {
  fetchedAt: Date.now(),
  ckpts: [],
  unets: [
    "qwen_image_2512_fp8_e4m3fn.safetensors",
    "qwen_image_edit_2511_fp8_fix_by_FeiHou.safetensors",
    "wan2.1_flf2v_720p_14B_fp16.safetensors",
    "wan2.1_vace_14B_fp16.safetensors",
    "wan2.2_s2v_14B_fp8_scaled.safetensors",
    "flux1-dev-fp8.safetensors",
  ],
  vaes: [
    "qwen_image_vae.safetensors",
    "wan_2.1_vae.safetensors",
    "ae.safetensors",
  ],
  clips: [
    "qwen_2.5_vl_7b_fp8_scaled.safetensors",
    "umt5_xxl_fp8_e4m3fn_scaled.safetensors",
    "clip_l.safetensors",
    "t5xxl_fp8_e4m3fn.safetensors",
  ],
  loras: [
    "Qwen-Image-Lightning-8steps-V2.0.safetensors",
    "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors",
  ],
  upscaleModels: [],
  rifeModels: [],
  vhsFormats: ["video/h264-mp4"],
  ltxTextEncoders: [],
  pulidModels: [],
  audioEncoders: ["wav2vec2_large_english_fp16.safetensors"],
  clipVisions: ["clip_vision_h.safetensors"],
  nodesPresent: {
    UNETLoader: true,
    CLIPLoader: true,
    TextEncodeQwenImageEditPlus: true,
    EmptySD3LatentImage: true,
    ModelSamplingAuraFlow: true,
    WanFirstLastFrameToVideo: true,
    WanVaceToVideo: true,
    ImageBatch: true,
    CLIPVisionLoader: true,
    WanSoundImageToVideo: true,
    AudioEncoderLoader: true,
  },
};

describe("v0.34 Anti-Same-Face Casting, Multi-Outfit Wardrobe, Multi-Char Co-Presence & Multi-Image Video", () => {
  it("assigns mutually-exclusive 14-dim facial DNA across 3 male and 3 female cast members", () => {
    const men = [
      buildRichCharacterAsset({
        id: "m1",
        name: "周东飞",
        role: "男主 · 保镖",
        genre: "都市悬疑",
        accentColor: "#38BDF8",
        slotIndex: 0,
      }),
      buildRichCharacterAsset({
        id: "m2",
        name: "陈志强",
        role: "反派 · 所长",
        genre: "都市悬疑",
        accentColor: "#F43F5E",
        slotIndex: 1,
      }),
      buildRichCharacterAsset({
        id: "m3",
        name: "陆沉舟",
        role: "男二 · 律师",
        genre: "都市悬疑",
        accentColor: "#A855F7",
        slotIndex: 2,
      }),
    ];
    const women = [
      buildRichCharacterAsset({
        id: "f1",
        name: "林清芳",
        role: "女主 · 女警",
        genre: "都市悬疑",
        accentColor: "#10B981",
        slotIndex: 0,
      }),
      buildRichCharacterAsset({
        id: "f2",
        name: "苏晚晴",
        role: "关键女性 · 老板娘",
        genre: "都市悬疑",
        accentColor: "#EC4899",
        slotIndex: 1,
      }),
      buildRichCharacterAsset({
        id: "f3",
        name: "白薇",
        role: "女配 · 记者",
        genre: "都市悬疑",
        accentColor: "#F59E0B",
        slotIndex: 2,
      }),
    ];

    expect(new Set(men.map((m) => m.facialDna?.faceShape)).size).toBe(3);
    expect(new Set(men.map((m) => m.facialDna?.distinctMarks)).size).toBe(3);
    expect(new Set(women.map((w) => w.facialDna?.faceShape)).size).toBe(3);
    expect(new Set(women.map((w) => w.facialDna?.distinctMarks)).size).toBe(3);

    // Both Qwen-Image (Chinese) and Flux (English-only) produce distinct prompts & seeds
    const qwenMen = men.map((m, i) =>
      compileCharacterPortraitPromptForQwenImage({
        character: { ...m, castIndex: i },
      })
    );
    const fluxMen = men.map((m, i) =>
      compileCharacterPortraitPromptForFlux({
        character: { ...m, castIndex: i },
      })
    );
    expect(new Set(qwenMen.map((q) => q.prompt)).size).toBe(3);
    expect(new Set(qwenMen.map((q) => q.distinctSeed)).size).toBe(3);
    expect(new Set(fluxMen.map((f) => f.prompt)).size).toBe(3);
    for (const f of fluxMen) {
      expect(f.gender).toBe("male");
      expect(/[\u4e00-\u9fa5]/.test(f.prompt)).toBe(false);
    }
  });

  it("supports multi-outfit wardrobe resolution via characterOutfits map and @alias[outfit] syntax with SHA-256 invalidation", () => {
    const hero = buildRichCharacterAsset({
      id: "hero_1",
      name: "周东飞",
      role: "男主 · 保镖",
      genre: "都市悬疑",
      accentColor: "#38BDF8",
      slotIndex: 0,
    });
    expect(hero.outfits?.length).toBeGreaterThanOrEqual(3);
    const outfit0 = hero.outfits![0];
    const outfit1 = hero.outfits![1];
    const outfit2 = hero.outfits![2];

    const resDefault = resolveAssetContext({
      prompt: "@周东飞 站在走廊中回头",
      vaultAssets: [hero],
    });
    expect(resDefault.resolvedOutfits["周东飞"]?.id).toBe(outfit0.id);
    expect(resDefault.compiledPrompt).toContain(outfit0.name);

    const resExplicit = resolveAssetContext({
      prompt: "@周东飞 站在雨夜巷口",
      vaultAssets: [hero],
      characterOutfits: { 周东飞: outfit1.id },
    });
    expect(resExplicit.resolvedOutfits["周东飞"]?.id).toBe(outfit1.id);
    expect(resExplicit.compiledPrompt).toContain(outfit1.name);
    expect(resExplicit.assetDigest).not.toBe(resDefault.assetDigest);

    const resInline = resolveAssetContext({
      prompt: `@周东飞[${outfit2.name}] 推开会议室门`,
      vaultAssets: [hero],
    });
    expect(resInline.resolvedOutfits["周东飞"]?.id).toBe(outfit2.id);
    expect(resInline.compiledPrompt).toContain(outfit2.description);
  });

  it("assigns contextual per-shot characterOutfits in storyboardDirector across varying scenes", async () => {
    const hero = buildRichCharacterAsset({
      id: "c1",
      name: "周东飞",
      role: "男主 · 保镖",
      genre: "都市悬疑",
      accentColor: "#38BDF8",
      slotIndex: 0,
    });
    const heroine = buildRichCharacterAsset({
      id: "c2",
      name: "林清芳",
      role: "女主 · 女警",
      genre: "都市悬疑",
      accentColor: "#F43F5E",
      slotIndex: 1,
    });
    const scenes: SceneAsset[] = [
      {
        id: "sc1",
        alias: "酒店大堂",
        name: "酒店大堂",
        environment: "白天酒店前台与大理石大厅",
        lighting: "自然日光",
        cameraNotes: "35mm",
        styleTags: "realistic",
        accentColor: "#06B6D4",
      },
      {
        id: "sc2",
        alias: "暴雨暗巷",
        name: "暴雨暗巷",
        environment: "雨夜潮湿老街巷口",
        lighting: "冷色路灯与霓虹",
        cameraNotes: "50mm",
        styleTags: "realistic",
        accentColor: "#06B6D4",
      },
    ];
    const worldContext: WorldContextBible = {
      era: "当代写实都市",
      atmosphere: "紧张悬疑",
      visualStyle: "电影实拍",
      colorPalette: "青橙电影感",
      narrativeTone: "强反转",
      dialogueStyle: "短促有力",
      soundscape: "雨声与环境音",
    };

    const res = await runStoryboardDirectorAgent({
      outlines: [
        {
          id: "ep_1",
          seasonId: "s1",
          seasonNumber: 1,
          seasonCode: "S01",
          code: "E01",
          title: "第1集 暗夜交锋",
          synopsis: "白天酒店大堂内周东飞与林清芳初次试探，深夜暴雨暗巷中两人再度对峙。",
          cliffhanger: "黑影举起枪口",
          targetDurationSec: 36,
          recommendedShots: 4,
          sourceExcerpt:
            "白天酒店大堂内周东飞与林清芳初次试探。深夜暴雨暗巷中两人再度对峙，揭开幕后真相。",
          materialized: true,
        },
      ],
      genre: "都市悬疑",
      characters: [hero, heroine],
      relationships: [],
      scenes,
      worldContext,
      analysis: {
        projectName: "暗夜交锋",
        logline: "白天试探与雨夜对峙",
        openingHook: "酒店大堂试探",
        coreConflict: "卧底身份揭露",
        pacingArc: "快节奏反转",
        themes: ["悬疑"],
        beats: [],
      },
    });

    const shots = res.episodeDrafts[0]?.shots ?? [];
    expect(shots.length).toBeGreaterThanOrEqual(4);
    const assignedIds = shots
      .map((s) => s.characterOutfits?.["周东飞"])
      .filter(Boolean);
    expect(assignedIds.length).toBeGreaterThan(0);
  });

  it("compiles multi-character co-presence edit prompt & Qwen-Image-Edit 2511 3-image workflow cleanly", () => {
    const hero = buildRichCharacterAsset({
      id: "c1",
      name: "周东飞",
      role: "男主",
      genre: "都市",
      accentColor: "#38BDF8",
      slotIndex: 0,
    });
    const heroine = buildRichCharacterAsset({
      id: "c2",
      name: "林清芳",
      role: "女主",
      genre: "都市",
      accentColor: "#F43F5E",
      slotIndex: 1,
    });
    const scene: SceneAsset = {
      id: "sc1",
      alias: "雨夜天台",
      name: "雨夜天台",
      environment: "霓虹闪烁的潮湿高楼天台",
      lighting: "冷蓝顶光与暖黄反光",
      cameraNotes: "35mm",
      styleTags: "realistic",
      accentColor: "#06B6D4",
    };

    const compiled = compileMultiCharacterEditPrompt({
      rawChinesePrompt: "@周东飞 与 @林清芳 在 #雨夜天台 正面对峙",
      characters: [
        { asset: hero, outfit: hero.outfits![1], imageSlot: 1 },
        { asset: heroine, outfit: heroine.outfits![2], imageSlot: 2 },
      ],
      scene,
      sceneImageSlot: 3,
    });

    expect(compiled.prompt).toContain("图1");
    expect(compiled.prompt).toContain("图2");
    expect(compiled.prompt).toContain("参考图3");
    expect(compiled.prompt).toContain("严禁两人撞脸或串脸");
    expect(compiled.prompt).toContain(hero.outfits![1].name);
    expect(compiled.prompt).toContain(heroine.outfits![2].name);

    const wf = buildQwenImageEditMultiRefWorkflow({
      prompt: compiled.prompt,
      negativePrompt: compiled.negativePrompt,
      image1: "char_hero.png",
      image2: "char_heroine.png",
      image3: "scene_rooftop.png",
      width: 768,
      height: 1344,
      seed: 12345,
      steps: 4,
    });

    const nodes = Object.values(wf) as Array<{
      class_type: string;
      inputs: Record<string, unknown>;
    }>;
    const posNode = nodes.find(
      (n) =>
        n.class_type === "TextEncodeQwenImageEditPlus" &&
        typeof n.inputs.prompt === "string" &&
        n.inputs.prompt.includes("图1")
    );
    expect(posNode).toBeDefined();
    expect(Array.isArray(posNode?.inputs.image1)).toBe(true);
    expect(Array.isArray(posNode?.inputs.image2)).toBe(true);
    expect(Array.isArray(posNode?.inputs.image3)).toBe(true);
  });

  it("builds Wan 2.1 FLF2V and Wan 2.1 VACE multi-image video workflows and passes capability checks", () => {
    expect(canUseQwenImage2512(FULL_V034_INVENTORY)).toBe(true);
    expect(canUseQwenImageEditMultiRef(FULL_V034_INVENTORY)).toBe(true);
    expect(canUseWanFLF2V(FULL_V034_INVENTORY)).toBe(true);
    expect(canUseWanVaceMultiRef(FULL_V034_INVENTORY)).toBe(true);
    expect(canUseQwenImage2512(null)).toBe(false);
    expect(canUseWanFLF2V(null)).toBe(false);

    const flf = injectComfyTemplate(WAN21_FLF2V_COMFY_TEMPLATE, {
      PROMPT: "slow camera push-in, rain falling naturally",
      NEGATIVE_PROMPT: "blurry",
      SEED: 77,
      STEPS: 4,
      CFG: 1.0,
      WIDTH: 544,
      HEIGHT: 960,
      INPUT_IMAGE: "start.png",
      END_IMAGE: "end.png",
      FRAMES: 33,
      FPS: 16,
    });
    const flfNodes = Object.values(flf) as Array<{
      class_type: string;
      inputs: Record<string, unknown>;
    }>;
    const flfNode = flfNodes.find(
      (n) => n.class_type === "WanFirstLastFrameToVideo"
    );
    const flfCombine = flfNodes.find(
      (n) => n.class_type === "VHS_VideoCombine"
    );
    expect(flfNode).toBeDefined();
    expect(Array.isArray(flfNode?.inputs.start_image)).toBe(true);
    expect(Array.isArray(flfNode?.inputs.end_image)).toBe(true);
    expect(flfCombine?.inputs.pix_fmt).toBe("yuv420p");

    const vace = buildWanVaceMultiRefWorkflow({
      prompt: "two characters talking on rainy rooftop",
      negativePrompt: "blurry",
      referenceImages: ["charA.png", "charB.png", "scene.png"],
      width: 544,
      height: 960,
      frames: 33,
      fps: 16,
      seed: 99,
      steps: 4,
    });
    const vaceNodes = Object.values(vace) as Array<{
      class_type: string;
      inputs: Record<string, unknown>;
    }>;
    const vaceNode = vaceNodes.find((n) => n.class_type === "WanVaceToVideo");
    expect(vaceNode).toBeDefined();
    expect(Array.isArray(vaceNode?.inputs.reference_image)).toBe(true);
    // 3 images => 2 ImageBatch chaining nodes
    const batchNodes = vaceNodes.filter((n) => n.class_type === "ImageBatch");
    expect(batchNodes.length).toBe(2);

    // Reconciler keeps exact-match Qwen 2512 untouched and cleanly reconciles FLF2V CLIP/LoRA
    const qwenWf = injectComfyTemplate(QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE, {
      PROMPT: "写实中国男性定妆照",
      SEED: 42,
      STEPS: 8,
      WIDTH: 768,
      HEIGHT: 1024,
    });
    const reconQwen = reconcileComfyWorkflowWithInventory(qwenWf, FULL_V034_INVENTORY);
    expect(reconQwen.adjustments).toEqual([]);
    const reconFlf = reconcileComfyWorkflowWithInventory(flf, FULL_V034_INVENTORY);
    const flfUnet = Object.values(reconFlf.workflow).find(
      (n) => (n as { class_type?: string }).class_type === "UNETLoader"
    ) as { inputs: Record<string, unknown> } | undefined;
    expect(flfUnet?.inputs.unet_name).toBe("wan2.1_flf2v_720p_14B_fp16.safetensors");
  });
});
