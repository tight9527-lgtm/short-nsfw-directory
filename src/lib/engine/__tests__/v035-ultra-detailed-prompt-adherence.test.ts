import { describe, expect, it } from "vitest";
import { buildRichCharacterAsset } from "@/lib/agent/characterProfiler";
import { adaptNovelToProject } from "@/lib/agent/novelAdapter";
import { runStoryboardDirectorAgent } from "@/lib/agent/pipeline/agents/storyboardDirector";
import { runPromptEngineerAgent } from "@/lib/agent/pipeline/agents/promptEngineer";
import {
  compileI2VMotionPrompt,
  compileMultiCharacterEditPrompt,
  compileShotT2IPromptForFlux,
  compileShotT2IPromptForQwenImage,
} from "@/lib/engine/fluxPromptCompiler";
import {
  buildQwenImageEditMultiRefWorkflow,
  canUseQwenEdit8StepLora,
  findBestWanDistillLora,
  reconcileComfyWorkflowWithInventory,
  WAN21_FLF2V_COMFY_TEMPLATE,
  injectComfyTemplate,
  type ComfyInstalledInventory,
} from "@/lib/engine/adapters/comfyui";
import type { CharacterNodeData, SceneAsset, ShotSpec, WorldContextBible } from "@/types/workflow";

const MOCK_INV: ComfyInstalledInventory = {
  fetchedAt: Date.now(),
  ckpts: [],
  unets: [
    "qwen_image_2512_fp8_e4m3fn.safetensors",
    "qwen_image_edit_2511_fp8_fix_by_FeiHou.safetensors",
    "wan2.1_flf2v_720p_14B_fp16.safetensors",
    "wan2.2_i2v_14B_fp8.safetensors",
  ],
  vaes: ["qwen_image_vae.safetensors", "wan_2.1_vae.safetensors"],
  clips: [
    "qwen_2.5_vl_7b_fp8_scaled.safetensors",
    "umt5_xxl_fp8_e4m3fn_scaled.safetensors",
  ],
  loras: [
    "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors",
    "Qwen-Image-Edit-2511-Lightning-8steps-V1.0-bf16.safetensors",
    "wan22_lightning_4step.safetensors",
    "Wan21_I2V_14B_lightx2v_cfg_step_distill_lora_rank64.safetensors",
  ],
  upscaleModels: [],
  rifeModels: [],
  vhsFormats: ["video/h264-mp4"],
  ltxTextEncoders: [],
  pulidModels: [],
  audioEncoders: [],
  clipVisions: ["clip_vision_h.safetensors"],
  nodesPresent: {
    UNETLoader: true,
    CLIPLoader: true,
    TextEncodeQwenImageEditPlus: true,
    EmptySD3LatentImage: true,
    WanFirstLastFrameToVideo: true,
    CLIPVisionLoader: true,
  },
};

describe("v0.35 Ultra-Detailed Prompt Engine & T2I/I2V Adherence", () => {
  it("generates ultra-detailed 18-dim characters, multi-outfit fabrics, and propagates facialDna/outfits/blocking through storyboard -> promptEngineer -> DAG", async () => {
    const adapted = await adaptNovelToProject({
      title: "走廊交锋测试",
      novelText:
        "第1章 夜色走廊\n深夜心怡酒店走廊灯光昏暗，周东飞身穿军绿工装夹克，右手举着一把旧青铜钥匙质问李清芳：“张达道到底收了谁的黑钱？”\n李清芳穿着浅蓝执勤衬衫双手捧着深蓝硬壳文件夹，皱眉盯着钥匙冷冷回道：“先把钥匙交出来。”",
      genre: "都市动作悬疑微短剧",
      targetEpisodeDurationSec: 36,
      aspectRatio: "9:16",
      enableLipSync: false,
      enableUpscale: false,
    });

    const charNodes = adapted.project.nodes.filter(
      (n) => n.data.nodeType === "character"
    );
    expect(charNodes.length).toBeGreaterThanOrEqual(2);
    const firstCharData = charNodes[0].data as CharacterNodeData;
    expect(firstCharData.facialDna).toBeDefined();
    expect(firstCharData.outfits?.length).toBeGreaterThanOrEqual(3);
    expect(firstCharData.physicalSpecs).toBeTruthy();

    const scriptNode = adapted.project.nodes.find(
      (n) => n.data.nodeType === "script"
    );
    const shots =
      scriptNode?.data.nodeType === "script"
        ? scriptNode.data.storyboardShots ?? []
        : [];
    expect(shots.length).toBeGreaterThanOrEqual(2);
    for (const sh of shots) {
      expect(sh.spatialBlocking).toBeTruthy();
      expect(sh.environmentDetails).toBeTruthy();
      expect(sh.physicalState).toBeTruthy();
      expect(sh.visualPrompt.length).toBeGreaterThan(80);
      expect((sh.motionPrompt ?? "").length).toBeGreaterThan(70);
    }

    // Verify storyboard + promptEngineer preserve long action details without early 40-char truncation
    const hero = adapted.project.assets[0];
    const heroine = adapted.project.assets[1];
    const scene = adapted.project.scenes![0];
    const worldContext = adapted.project.worldContext!;
    const dirRes = await runStoryboardDirectorAgent({
      outlines: [
        {
          id: "ep_test",
          seasonId: "s1",
          seasonNumber: 1,
          seasonCode: "S01",
          code: "E01",
          title: "夜色走廊",
          synopsis: "周东飞右手举着旧青铜钥匙质问李清芳",
          cliffhanger: "钥匙背后另有隐情",
          targetDurationSec: 30,
          recommendedShots: 2,
          sourceExcerpt:
            "周东飞身穿军绿工装夹克右手举着一把旧青铜钥匙逼近一步，李清芳双手捧着深蓝硬壳文件夹沉声回应。",
          materialized: true,
        },
      ],
      genre: "都市悬疑",
      characters: [hero, heroine],
      relationships: [],
      scenes: [scene],
      worldContext,
      analysis: {
        projectName: "走廊交锋测试",
        logline: "夜色质问",
        openingHook: "青铜钥匙现身",
        coreConflict: "黑钱真相",
        pacingArc: "紧张对峙",
        themes: ["悬疑"],
        beats: [],
      },
    });
    const engRes = await runPromptEngineerAgent({
      episodeDrafts: dirRes.episodeDrafts,
      characters: [hero, heroine],
      scenes: [scene],
      worldContext,
    });
    const polishedShot = engRes.episodeDrafts[0].shots[0];
    expect(polishedShot.visualPrompt).toContain("青铜钥匙");
    expect(polishedShot.motionPrompt).toContain("青铜钥匙");
  });

  it("compiles pipeline-noise-free Chinese T2I prompt for Qwen-Image 2512 and shotSpec-rich multi-char edit prompt for Qwen-Edit 2511", () => {
    const hero = buildRichCharacterAsset({
      id: "m1",
      name: "周东飞",
      role: "男主 · 保镖",
      genre: "都市悬疑",
      accentColor: "#38BDF8",
      slotIndex: 0,
    });
    const heroine = buildRichCharacterAsset({
      id: "f1",
      name: "林清芳",
      role: "女主 · 女警",
      genre: "都市悬疑",
      accentColor: "#F43F5E",
      slotIndex: 1,
    });
    const scene: SceneAsset = {
      id: "sc1",
      alias: "心怡走廊",
      name: "心怡酒店走廊",
      environment: "昏暗深木色酒店走廊，尽头玻璃门外可见雨夜霓虹街景",
      lighting: "左侧 3200K 暖金壁灯主光，右侧窗外 5600K 冷蓝街光",
      cameraNotes: "35mm T1.8 浅景深",
      styleTags: "realistic",
      accentColor: "#06B6D4",
    };
    const shotSpec: ShotSpec = {
      id: "s1",
      shotIndex: 1,
      title: "走廊举钥匙对峙",
      shotSize: "中景",
      cameraMove: "推镜",
      sceneAlias: "心怡走廊",
      spatialBlocking: "画面左侧为@周东飞右手高举旧青铜钥匙直指前方，右侧为@林清芳双手紧握深蓝硬壳文件夹严肃迎视",
      environmentDetails: "前景虚化深木门框，中景湿润反光地面，背景玻璃门外雨丝与霓虹散景",
      physicalState: "军绿外套肩部微带雨水湿痕，衬衫领口自然褶皱",
      cameraAngle: "平视三分法双人对称构图",
      lensSpec: "35mm T1.8 电影定焦",
      lightingSpec: "左侧 3200K 暖黄壁灯侧光与门外 5600K 冷蓝雨夜逆光",
      microExpression: "男方眉心竖起川字纹咬肌绷紧，女方薄唇轻抿眼神锐利",
      characterAction: "0-2s举起右手青铜钥匙逼近；2-5s愤怒开口质问",
      visualPrompt: "@周东飞 与 @林清芳 在 #心怡走廊 对峙",
      motionPrompt: "男方举起旧青铜钥匙逼近一步开口质问，女方目光下移扫视钥匙再冷峻回应",
      dialogue: "这把钥匙你怎么解释！",
      emotion: "愤怒",
      characterAliases: ["周东飞", "林清芳"],
      estimatedDurationSec: 6,
    };

    const qwenShot = compileShotT2IPromptForQwenImage({
      rawChinesePrompt: shotSpec.visualPrompt,
      matchedAssets: [hero, heroine],
      resolvedOutfits: {
        周东飞: hero.outfits![1],
        林清芳: heroine.outfits![0],
      },
      matchedScenes: [scene],
      shotSpec,
      continuityAnchor: "承接上镜冷暖对比光影",
      emotion: "愤怒",
    });
    expect(qwenShot.prompt).not.toContain("| Style Lock:");
    expect(qwenShot.prompt).toContain("右手高举旧青铜钥匙");
    expect(qwenShot.prompt).toContain("深蓝硬壳文件夹");
    expect(qwenShot.prompt).toContain(hero.outfits![1].name);
    expect(qwenShot.prompt).toContain("3200K 暖黄壁灯");
    expect(qwenShot.prompt.length).toBeLessThan(850);
    expect(qwenShot.prompt).not.toMatch(/分屏|拼贴|ARRI|摄影机|[@#]/);
    expect(qwenShot.prompt.indexOf("心怡酒店走廊")).toBeLessThan(
      qwenShot.prompt.indexOf("左侧")
    );

    const editCompiled = compileMultiCharacterEditPrompt({
      rawChinesePrompt: shotSpec.visualPrompt,
      characters: [
        { asset: hero, outfit: hero.outfits![1], imageSlot: 1 },
        { asset: heroine, outfit: heroine.outfits![0], imageSlot: 2 },
      ],
      scene,
      sceneImageSlot: 3,
      shotSpec,
      emotion: "愤怒",
    });
    expect(editCompiled.prompt).toContain("图1");
    expect(editCompiled.prompt).toContain("图2");
    expect(editCompiled.prompt).toContain("参考图3");
    expect(editCompiled.prompt).toContain("旧青铜钥匙");
    expect(editCompiled.prompt).toContain("深蓝硬壳文件夹");
    expect(editCompiled.prompt).not.toMatch(/分屏|拼贴|ARRI|摄影机|[@#]/);
  });

  it("preserves full Chinese actions/props in Wan I2V prompt (zero CJK stripping) and keeps Flux & LTX-2 pure English", async () => {
    const hero = buildRichCharacterAsset({
      id: "m1",
      name: "周东飞",
      role: "男主",
      genre: "都市",
      accentColor: "#38BDF8",
      slotIndex: 0,
    });
    const shotSpec: ShotSpec = {
      id: "s1",
      shotIndex: 1,
      title: "举钥匙逼近",
      shotSize: "近景",
      cameraMove: "推镜",
      spatialBlocking: "左侧男性右手举起旧青铜钥匙指向镜头右侧",
      environmentDetails: "酒店走廊暖黄壁灯，窗外冷蓝雨夜霓虹与雨丝",
      physicalState: "外套肩部微湿带雨水反光",
      microExpression: "紧皱眉头咬肌绷紧，愤怒质问",
      characterAction: "0-2s举起青铜钥匙向前迈步；2-5s愤怒开口说话",
      visualPrompt: "@周东飞 右手举起旧青铜钥匙质问",
      motionPrompt: "男性愤怒举起右手旧青铜钥匙向前逼近一步并大声质问",
      dialogue: "这把青铜钥匙是谁给你的？",
      emotion: "愤怒",
      characterAliases: ["周东飞"],
      estimatedDurationSec: 5,
    };

    const wanPrompt = compileI2VMotionPrompt({
      rawPrompt: shotSpec.motionPrompt!,
      cameraMove: "推镜",
      emotion: "愤怒",
      matchedAssets: [hero],
      shotSpec,
      dialogue: shotSpec.dialogue,
      isLtx2: false,
      hasDialogue: true,
    });
    // Wan I2V MUST preserve exact Chinese props, blocking & action (never strip CJK!)
    expect(wanPrompt).toContain("旧青铜钥匙");
    expect(wanPrompt).toContain("向前逼近一步");
    expect(wanPrompt).toContain("嘴唇与下颌随语义清晰开合");

    const ltxPrompt = compileI2VMotionPrompt({
      rawPrompt: shotSpec.motionPrompt!,
      cameraMove: "推镜",
      emotion: "愤怒",
      matchedAssets: [hero],
      shotSpec,
      isLtx2: true,
      hasDialogue: true,
    });
    expect(/[\u4e00-\u9fa5]/.test(ltxPrompt)).toBe(false);
    expect(ltxPrompt).toContain("tarnished bronze key");
    expect(ltxPrompt).toContain("dolly push-in");

    const fluxShot = await compileShotT2IPromptForFlux({
      rawChinesePrompt: shotSpec.visualPrompt,
      compiledPrompt: shotSpec.visualPrompt,
      matchedAssets: [hero],
      resolvedOutfits: { 周东飞: hero.outfits![1] },
      matchedScenes: [],
      shotSpec,
    });
    expect(/[\u4e00-\u9fa5]/.test(fluxShot.prompt)).toBe(false);
    expect(fluxShot.prompt).toContain("holding an old tarnished bronze key");
  });

  it("enables Qwen-Edit 8-step Lightning LoRA, detects Wan distill LoRAs, and restores Wan CFG=5.0/20 steps if distill LoRA is missing", () => {
    expect(canUseQwenEdit8StepLora(MOCK_INV)).toBe(true);
    expect(findBestWanDistillLora(MOCK_INV, "wan22")).toBe("wan22_lightning_4step.safetensors");
    expect(findBestWanDistillLora(MOCK_INV, "wan21")).toBe(
      "Wan21_I2V_14B_lightx2v_cfg_step_distill_lora_rank64.safetensors"
    );

    const wf8 = buildQwenImageEditMultiRefWorkflow({
      image1: "char1.png",
      prompt: "test prompt",
      width: 768,
      height: 1024,
      seed: 42,
      use8StepLora: true,
    });
    expect((wf8["1b"] as { inputs: Record<string, unknown> }).inputs.lora_name).toBe(
      "Qwen-Image-Edit-2511-Lightning-8steps-V1.0-bf16.safetensors"
    );
    expect((wf8["6"] as { inputs: Record<string, unknown> }).inputs.steps).toBe(8);

    // If Wan distill LoRA is missing from inventory, reconciler MUST restore CFG 5.0 & 20 steps instead of leaving CFG=1.0 @ 4 steps!
    const invNoWanLora: ComfyInstalledInventory = {
      ...MOCK_INV,
      loras: [],
    };
    const flfWithMissingLora = injectComfyTemplate(WAN21_FLF2V_COMFY_TEMPLATE, {
      PROMPT: "motion test",
      NEGATIVE_PROMPT: "blurry",
      SEED: 10,
      STEPS: 4,
      CFG: 1.0,
      LORA_NAME: "wan21_missing_lightning.safetensors",
      LORA_STRENGTH: 1.0,
      WIDTH: 480,
      HEIGHT: 640,
      INPUT_IMAGE: "a.png",
      END_IMAGE: "b.png",
      FRAMES: 17,
      FPS: 16,
    });
    const reconciled = reconcileComfyWorkflowWithInventory(flfWithMissingLora, invNoWanLora);
    const ksampler = reconciled.workflow["16"] as { inputs: Record<string, unknown> };
    expect(ksampler.inputs.cfg).toBe(5.0);
    expect(ksampler.inputs.steps).toBe(20);
  });
});
