import { describe, expect, it } from "vitest";
import {
  detectFaceLockStrategy,
  FLUX_IMG2IMG_REF_COMFY_TEMPLATE,
  FLUX_PULID_T2I_COMFY_TEMPLATE,
  injectComfyTemplate,
} from "@/lib/engine/adapters/comfyui-templates";
import {
  buildEmotionActingInstruct,
  CHARACTER_VOICE_OPTIONS,
} from "@/lib/engine/adapters/tts";
import { runMultiAgentPipeline } from "@/lib/agent/pipeline/orchestrator";
import { materializeEpisodeWithBookContext } from "@/lib/agent/novelAdapter";
import type { PlannedEpisodeOutline, ScriptNodeData } from "@/types/workflow";

const SAMPLE_TEXT = `深秋雨夜，心怡酒店顶层天台积水映出霓虹。沈青鸢撑伞冷冷看着顾沉舟：“三年前那份加密协议，你到底藏在哪里？”顾沉舟低声回应：“协议一直在我手里，白薇已经封锁了电梯，跟我走！”`;

describe("v0.28 Production Mastery (Face-Lock, Partial Agent Rerun, Lazy 7-Agent Sync, Director TTS)", () => {
  it("detects optimal zero-training visual face-lock strategy and injects reference portrait cleanly", () => {
    expect(
      detectFaceLockStrategy({
        ApplyPulidFlux: true,
        PulidFluxModelLoader: true,
        PulidFluxInsightFaceLoader: true,
        LoadImage: true,
        VAEEncode: true,
      })
    ).toBe("pulid_flux");

    expect(
      detectFaceLockStrategy({
        LoadImage: true,
        VAEEncode: true,
      })
    ).toBe("img2img_ref");

    expect(detectFaceLockStrategy({})).toBe("text_only");

    const pulidWf = injectComfyTemplate(FLUX_PULID_T2I_COMFY_TEMPLATE, {
      PROMPT: "cinematic portrait of @林风",
      NEGATIVE_PROMPT: "blurry",
      SEED: 12345,
      STEPS: 20,
      WIDTH: 768,
      HEIGHT: 1344,
      LORA_NAME: "none",
      LORA_STRENGTH: 0.8,
      FACE_REF_IMAGE: "linfeng_portrait.png",
      FACE_LOCK_WEIGHT: 0.82,
    }) as Record<string, { inputs: Record<string, unknown> }>;
    expect(pulidWf["9"].inputs.image).toBe("linfeng_portrait.png");
    expect(pulidWf["13"].inputs.weight).toBe(0.82);

    const refWf = injectComfyTemplate(FLUX_IMG2IMG_REF_COMFY_TEMPLATE, {
      PROMPT: "cinematic portrait of @林风",
      NEGATIVE_PROMPT: "blurry",
      SEED: 12345,
      STEPS: 20,
      WIDTH: 768,
      HEIGHT: 1344,
      LORA_NAME: "none",
      LORA_STRENGTH: 0.8,
      FACE_REF_IMAGE: "linfeng_portrait.png",
      DENOISE_STRENGTH: 0.78,
    }) as Record<string, { inputs: Record<string, unknown> }>;
    expect(refWf["9"].inputs.image).toBe("linfeng_portrait.png");
    expect(refWf["6"].inputs.denoise).toBe(0.78);
  });

  it("supports partial Multi-Agent rerun from a mid-pipeline agent with per-agent director revision notes", async () => {
    const firstPass = await runMultiAgentPipeline({
      title: "雨夜契约",
      novelText: SAMPLE_TEXT,
      genre: "都市悬疑微短剧",
      episodeCount: 1,
      shotsPerEpisode: 3,
    });

    const firstShots = firstPass.episodeDrafts[0].shots;
    expect(firstShots).toHaveLength(3);

    const rerunEvents: string[] = [];
    const secondPass = await runMultiAgentPipeline({
      title: "雨夜契约",
      novelText: SAMPLE_TEXT,
      genre: "都市悬疑微短剧",
      episodeCount: 1,
      shotsPerEpisode: 3,
      preferredCharacters: firstPass.characters,
      existingScenes: firstPass.scenes,
      existingWorldContext: firstPass.worldContext,
      startFromAgent: "prompt_engineer",
      directorNotes: {
        prompt_engineer: "加强冷青暴雨霓虹反光与极浅景深特写",
      },
      seedState: {
        shots: firstShots,
        previousTraces: firstPass.traces,
      },
      onTraceUpdate: (_all, active) => {
        if (active.status === "running") rerunEvents.push(active.agentId);
      },
    });

    // Only prompt_engineer and continuity_producer should actually execute!
    expect(rerunEvents).toEqual(["prompt_engineer", "continuity_producer"]);
    const updatedShots = secondPass.episodeDrafts[0].shots;
    expect(updatedShots[0].visualPrompt).toContain("加强冷青暴雨霓虹反光与极浅景深特写");
    expect(
      secondPass.traces
        .find((t) => t.agentId === "prompt_engineer")
        ?.highlights?.some((h) => h.includes("导演修改意见"))
    ).toBe(true);
  });

  it("runs full 7-Agent pipeline + cross-episode memory when lazily materializing subsequent episodes", async () => {
    const outline: PlannedEpisodeOutline = {
      id: "season_01_ep_02",
      seasonId: "season_01",
      seasonNumber: 1,
      seasonCode: "S01",
      code: "S01E02",
      title: "暗红走廊突围",
      synopsis: "白薇封锁顶层电梯，沈青鸢与顾沉舟破窗潜入暴雨夜巷",
      cliffhanger: "芯片突然启动十秒倒计时",
      targetDurationSec: 36,
      recommendedShots: 3,
      sourceExcerpt: SAMPLE_TEXT,
      materialized: false,
    };

    const ep2 = await materializeEpisodeWithBookContext({
      outline,
      genre: "都市悬疑动作微短剧",
      aspectRatio: "9:16",
      characters: [],
      scenes: [],
      enableLipSync: true,
      enableUpscale: false,
      directorStyleId: "bi_gan",
      previousEpisodeSummary: "上一集 S01E01 结尾：白薇带安保冲出电梯封锁天台",
    });

    const scriptNode = ep2.nodes.find((n) => n.data.nodeType === "script");
    expect(scriptNode).toBeDefined();
    const sd = scriptNode!.data as ScriptNodeData;
    expect(sd.agentTraces).toHaveLength(7);
    expect(sd.auditReport?.score).toBeGreaterThanOrEqual(85);
    expect(sd.storyboardShots?.length).toBe(3);
  });

  it("exposes all 9 Qwen3-TTS voice options and injects Master Director acoustic style into TTS acting instruct", () => {
    expect(CHARACTER_VOICE_OPTIONS.length).toBe(9);
    const biGanInstruct = buildEmotionActingInstruct(
      "低语",
      "male_deep",
      "雨还没停，你真的要走吗？",
      "bi_gan"
    );
    expect(biGanInstruct).toContain("毕赣");
    expect(biGanInstruct).toContain("低沉有磁性");

    const wanInstruct = buildEmotionActingInstruct(
      "惊愕",
      "female_crisp",
      "门后面有人！",
      "james_wan"
    );
    expect(wanInstruct).toContain("温子仁");
  });
});
