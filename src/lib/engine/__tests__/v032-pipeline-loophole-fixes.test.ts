import { describe, expect, it } from "vitest";
import {
  detectFaceLockStrategy,
  FLUX_PULID_T2I_COMFY_TEMPLATE,
  FLUX_T2I_COMFY_TEMPLATE,
  injectComfyTemplate,
  reconcileComfyWorkflowWithInventory,
  RIFE_UPSCALE_COMFY_TEMPLATE,
  WAN22_I2V_COMFY_TEMPLATE,
} from "@/lib/engine/adapters/comfyui";
import {
  compileI2VMotionPrompt,
  resolveI2VDimensions,
} from "@/lib/engine/fluxPromptCompiler";
import {
  buildShotContinuityPrompt,
  evaluateLipSyncGate,
} from "@/lib/engine/continuity";
import {
  buildDistinctQwen3VoiceFilter,
  buildVoiceDesignInstruct,
} from "@/lib/engine/adapters/tts";
import type { CharacterAsset, ShotSpec, WorkflowNode } from "@/types/workflow";

const MALE_LEAD: CharacterAsset = {
  id: "char_male_lead",
  name: "周东飞",
  alias: "周东飞",
  role: "男主 · 酒店打工青年 / 隐锋退伍保镖",
  appearance: "24岁中国青年男性，宽肩窄腰，短碎发",
  outfit: "白色工装衬衫配藏青马甲",
  styleTags: "35mm ARRI",
  accentColor: "#38BDF8",
  referenceImages: [],
  loraName: "",
  voiceId: "cosy_male_dramatic_01",
  syntheticOnly: true,
};

const MALE_VILLAIN: CharacterAsset = {
  id: "char_male_villain",
  name: "张所长",
  alias: "张所长",
  role: "反派 · 中年阴鸷派出所所长",
  appearance: "46岁中年男性，微胖，眼神阴沉",
  outfit: "深蓝旧夹克",
  styleTags: "35mm ARRI",
  accentColor: "#F59E0B",
  referenceImages: [],
  loraName: "",
  voiceId: "cosy_male_dramatic_01",
  syntheticOnly: true,
};

describe("v0.32 Full 10-Loophole Pipeline Hardening", () => {
  it("P0 #1 & #2 & #5 & #6: wires FluxGuidance=3.5, Wan2.2 dynamic CFG, RIFE audio passthrough, and PuLID reconciler", () => {
    // #1: FluxGuidance 3.5 wired into Flux T2I & PuLID templates
    const fluxWf = injectComfyTemplate(FLUX_T2I_COMFY_TEMPLATE, {
      PROMPT: "SOLO PORTRAIT OF ONE CHINESE MAN",
      NEGATIVE_PROMPT: "woman, female",
      SEED: 42,
      STEPS: 20,
      WIDTH: 768,
      HEIGHT: 1024,
      LORA_NAME: "none",
      LORA_STRENGTH: 0.75,
    }) as Record<string, { class_type: string; inputs: Record<string, unknown> }>;

    expect(fluxWf["3b"].class_type).toBe("FluxGuidance");
    expect(fluxWf["3b"].inputs.guidance).toBe(3.5);
    expect(fluxWf["6"].inputs.positive).toEqual(["3b", 0]);

    // Older ComfyUI without FluxGuidance -> auto-bypass cleanly back to ["3", 0]
    const bypassed = reconcileComfyWorkflowWithInventory(fluxWf, {
      ckpts: ["flux1-dev-fp8.safetensors"],
      loras: [],
      nodesPresent: { FluxGuidance: false },
    });
    expect(bypassed.workflow["3b"]).toBeUndefined();
    expect(
      (bypassed.workflow["6"] as { inputs: Record<string, unknown> }).inputs.positive
    ).toEqual(["3", 0]);

    // #2: Wan 2.2 Hero (non-Lightning) supports cfg=4.0 while Lightning defaults to 1.0
    const wanHero = injectComfyTemplate(WAN22_I2V_COMFY_TEMPLATE, {
      PROMPT: "slow dolly in",
      NEGATIVE_PROMPT: "blurry",
      SEED: 10,
      STEPS: 20,
      CFG: 4.0,
      WIDTH: 960,
      HEIGHT: 544,
      LORA_NAME: "none",
      LORA_STRENGTH: 1.0,
      INPUT_IMAGE: "frame.png",
      FRAMES: 49,
      FPS: 24,
    }) as Record<string, { inputs: Record<string, unknown> }>;
    expect(wanHero["16"].inputs.cfg).toBe(4.0);

    // #5: RIFE Upscale template preserves audio stream from VHS_LoadVideo slot 2
    const upWf = injectComfyTemplate(RIFE_UPSCALE_COMFY_TEMPLATE, {
      INPUT_VIDEO: "clip.mp4",
      TARGET_FPS: 50,
      SCALE_FACTOR: 2,
    }) as Record<string, { inputs: Record<string, unknown> }>;
    expect(upWf["34"].inputs.audio).toEqual(["30", 2]);

    // #6: PuLID-Flux checks EvaClipLoader and reconciles pulid_file filenames
    expect(
      detectFaceLockStrategy({
        ApplyPulidFlux: true,
        PulidFluxModelLoader: true,
        PulidFluxInsightFaceLoader: true,
        PulidFluxEvaClipLoader: false,
      })
    ).toBe("text_only");

    const pulidWf = injectComfyTemplate(FLUX_PULID_T2I_COMFY_TEMPLATE, {
      PROMPT: "test",
      NEGATIVE_PROMPT: "blurry",
      SEED: 1,
      STEPS: 20,
      WIDTH: 768,
      HEIGHT: 1344,
      LORA_NAME: "none",
      LORA_STRENGTH: 0.8,
      FACE_REF_IMAGE: "hero.png",
      FACE_LOCK_WEIGHT: 0.82,
    });
    const recPulid = reconcileComfyWorkflowWithInventory(pulidWf, {
      ckpts: ["flux1-dev-fp8.safetensors"],
      loras: [],
      pulidModels: ["pulid/pulid_flux_v0.9.0.safetensors"],
    });
    expect(
      (recPulid.workflow["10"] as { inputs: Record<string, unknown> }).inputs.pulid_file
    ).toBe("pulid/pulid_flux_v0.9.0.safetensors");
  });

  it("P0 #4 & P1 #7: resolves adaptive 16:9/9:16/1:1 I2V dimensions, compiles clean English motion prompts, and prevents cross-scene prompt bleeding", () => {
    expect(resolveI2VDimensions("16:9", false)).toEqual({ width: 960, height: 544 });
    expect(resolveI2VDimensions("9:16", false)).toEqual({ width: 544, height: 960 });
    expect(resolveI2VDimensions("1:1", false)).toEqual({ width: 704, height: 704 });
    expect(resolveI2VDimensions("16:9", true)).toEqual({ width: 896, height: 512 });

    const motionPrompt = compileI2VMotionPrompt({
      rawPrompt: "@周东飞 在雨夜天台缓慢转身逼视镜头",
      cameraMove: "推镜",
      emotion: "愤怒",
      matchedAssets: [MALE_LEAD],
      isLtx2: true,
      isContinuationSegment: true,
    });
    expect(motionPrompt).not.toMatch(/[\u4e00-\u9fff]/);
    expect(motionPrompt).toMatch(/dolly push-in/i);
    expect(motionPrompt).toMatch(/continuation from the exact last frame/i);

    // #7: Cross-scene cut must NOT bleed Shot 1's old character or old scene text into Shot 2
    const shot1: ShotSpec = {
      id: "shot_1",
      shotIndex: 1,
      title: "天台对峙",
      shotSize: "近景",
      cameraMove: "推镜",
      sceneAlias: "顶层天台",
      visualPrompt: "@女配 穿着红色晚礼服在暴雨天台痛哭",
      dialogue: "不要过来",
      emotion: "悲伤",
      characterAliases: ["女配"],
      estimatedDurationSec: 6,
    };
    const shot2: ShotSpec = {
      id: "shot_2",
      shotIndex: 2,
      title: "室内暗查",
      shotSize: "特写",
      cameraMove: "固定",
      sceneAlias: "地下档案室",
      visualPrompt: "@周东飞 在地下档案室打开保险箱",
      dialogue: "终于找到了。",
      emotion: "冷静",
      characterAliases: ["周东飞"],
      estimatedDurationSec: 5,
    };
    const nodes: WorkflowNode[] = [
      {
        id: "script_1",
        type: "script",
        position: { x: 0, y: 0 },
        data: {
          label: "剧本",
          nodeType: "script",
          status: "succeeded",
          progress: 100,
          storyInput: "测试剧情",
          genre: "都市悬疑",
          shotCount: 2,
          storyboardShots: [shot1, shot2],
        },
      },
      {
        id: "t2i_1",
        type: "t2i",
        position: { x: 0, y: 0 },
        data: {
          label: "S1",
          nodeType: "t2i",
          status: "succeeded",
          progress: 100,
          shotIndex: 1,
          prompt: shot1.visualPrompt,
          negativePrompt: "",
          model: "flux-dev",
          aspectRatio: "9:16",
          seed: 1,
          steps: 20,
          loraStrength: 0.8,
        },
      },
      {
        id: "t2i_2",
        type: "t2i",
        position: { x: 0, y: 0 },
        data: {
          label: "S2",
          nodeType: "t2i",
          status: "idle",
          progress: 0,
          shotIndex: 2,
          prompt: shot2.visualPrompt,
          negativePrompt: "",
          model: "flux-dev",
          aspectRatio: "9:16",
          seed: 2,
          steps: 20,
          loraStrength: 0.8,
        },
      },
    ];
    const res = buildShotContinuityPrompt({
      node: nodes[2],
      compiledBasePrompt: shot2.visualPrompt,
      allNodes: nodes,
    });
    expect(res.enhancedPrompt).not.toContain("红色晚礼服");
    expect(res.enhancedPrompt).not.toContain("顶层天台");
  });

  it("P1 #9 & #10: gates LatentSync on pure empty/back-view/S2V shots and differentiates multiple Mandarin male roles", () => {
    // #9: Extreme wide / back-of-head / S2V-already-synced shots should skip LatentSync;
    // regular speaking close-ups & dialogue shots MUST run LatentSync!
    const backViewGate = evaluateLipSyncGate({
      shotSpec: {
        id: "s1",
        shotIndex: 1,
        title: "背影立景",
        shotSize: "全景",
        cameraMove: "推镜",
        visualPrompt: "大远景背影走入雨夜街头",
        dialogue: "今晚开始",
        emotion: "冷静",
        characterAliases: ["周东飞"],
        estimatedDurationSec: 6,
      },
    });
    expect(backViewGate.shouldRun).toBe(false);

    const s2vPassthroughGate = evaluateLipSyncGate({
      upstreamProvider: "live:comfyui-wan22-s2v",
      shotSpec: {
        id: "s2",
        shotIndex: 2,
        title: "对峙",
        shotSize: "近景",
        cameraMove: "环绕",
        visualPrompt: "正面近景对峙",
        dialogue: "交出来",
        emotion: "愤怒",
        characterAliases: ["周东飞"],
        estimatedDurationSec: 6,
      },
    });
    expect(s2vPassthroughGate.shouldRun).toBe(false);

    const soloCloseupGate = evaluateLipSyncGate({
      shotSpec: {
        id: "s3",
        shotIndex: 3,
        title: "特写",
        shotSize: "特写",
        cameraMove: "固定",
        visualPrompt: "正面面部特写",
        dialogue: "退后一步！",
        emotion: "愤怒",
        characterAliases: ["周东飞"],
        estimatedDurationSec: 5,
      },
    });
    expect(soloCloseupGate.shouldRun).toBe(true);

    // #10: Young male hero, middle-aged male villain, and narrator get distinct Mandarin voice filters & VoiceDesign prompts
    const leadFilter = buildDistinctQwen3VoiceFilter({
      character: MALE_LEAD,
      speaker: "Uncle_fu",
      profile: "male_young",
      speed: 1.0,
    });
    const villainFilter = buildDistinctQwen3VoiceFilter({
      character: MALE_VILLAIN,
      speaker: "Uncle_fu",
      profile: "male_deep",
      speed: 1.0,
    });
    const narratorFilter = buildDistinctQwen3VoiceFilter({
      character: null,
      speaker: "Uncle_fu",
      profile: "narrator",
      speed: 1.0,
    });

    expect(leadFilter).not.toBe(villainFilter);
    expect(villainFilter).not.toBe(narratorFilter);
    expect(leadFilter).toContain("alimiter");

    const vdLead = buildVoiceDesignInstruct({
      character: MALE_LEAD,
      profile: "male_young",
      emotion: "冷静",
      dialogue: "今晚别想跑。",
      accent: "mandarin",
    });
    const vdVillain = buildVoiceDesignInstruct({
      character: MALE_VILLAIN,
      profile: "male_deep",
      emotion: "愤怒",
      dialogue: "你算什么东西！",
      accent: "mandarin",
    });
    expect(vdLead).toContain("青年男声");
    expect(vdVillain).toContain("中年沧桑男声");
  });
});
