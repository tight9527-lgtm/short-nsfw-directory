import { describe, expect, it } from "vitest";
import {
  buildDeterministicCharacterProfile,
  buildRichCharacterAsset,
} from "@/lib/agent/characterProfiler";
import { resolveAssetContext } from "@/lib/assets/resolver";
import { runSandboxScript } from "@/lib/engine/adapters/sandbox";
import { buildShotContinuityPrompt } from "@/lib/engine/continuity";
import { adaptNovelToProject } from "@/lib/agent/novelAdapter";
import type { ScriptNodeData, WorkflowNode } from "@/types/workflow";

describe("v0.20 Mainstream Character Bible (Personality -> Visual Anchors) & Detailed Storyboard Prompts", () => {
  it("generates 10-dimension film-grade character profiles with personality, visual anchors & signature props", () => {
    const novelCtx =
      "周东飞在心怡酒店当服务生，平时笑眯眯漫不经心，实则退伍保镖身手凌厉；李清芳是基层派出所女指导员，正气果断嫉恶如仇；张达是微胖圆滑阴险的中年所长。";

    const male = buildDeterministicCharacterProfile({
      name: "周东飞",
      genre: "都市动作悬疑微短剧",
      novelContext: novelCtx,
      slotIndex: 0,
    });
    const female = buildDeterministicCharacterProfile({
      name: "李清芳",
      genre: "都市动作悬疑微短剧",
      novelContext: novelCtx,
      slotIndex: 1,
    });
    const villain = buildDeterministicCharacterProfile({
      name: "张达",
      genre: "都市动作悬疑微短剧",
      novelContext: novelCtx,
      slotIndex: 2,
    });

    for (const p of [male, female, villain]) {
      expect(p.appearance.length).toBeGreaterThanOrEqual(80);
      expect(p.personality.length).toBeGreaterThanOrEqual(25);
      expect(p.personalityAnchors.length).toBeGreaterThanOrEqual(45);
      expect(p.signatureProps.length).toBeGreaterThanOrEqual(12);
      expect(p.outfit.length).toBeGreaterThanOrEqual(30);
    }

    // Novel personality cues should be translated into concrete visual camera anchors
    expect(male.personalityAnchors).toMatch(/眼神|重心|嘴角|眉峰/);
    expect(female.personalityAnchors).toMatch(/脊背|直视|薄唇|眼神/);
    expect(villain.personalityAnchors).toMatch(/眼尾|眯|余光|打量/);
    expect(male.appearance).not.toBe(villain.appearance);
  });

  it("injects personality visual anchors & signature props into compiled prompt & assetDigest", () => {
    const char = buildRichCharacterAsset({
      id: "char_1",
      name: "周东飞",
      genre: "都市动作悬疑微短剧",
      novelContext: "周东飞在酒店做服务生，平时漫不经心，关键时刻冷静狠辣。",
      accentColor: "#F59E0B",
      slotIndex: 0,
    });

    const resolved1 = resolveAssetContext({
      prompt: "@周东飞 站在走廊尽头抬眸审视前方",
      vaultAssets: [char],
    });
    expect(resolved1.compiledPrompt).toContain("性格视觉锚点:");
    expect(resolved1.compiledPrompt).toContain("随身细节:");

    const mutated = {
      ...char,
      personalityAnchors: "眼神阴鸷冰冷，双肩微耸透出强烈压迫感",
    };
    const resolved2 = resolveAssetContext({
      prompt: "@周东飞 站在走廊尽头抬眸审视前方",
      vaultAssets: [mutated],
    });
    expect(resolved2.assetDigest).not.toBe(resolved1.assetDigest);
  });

  it("produces mainstream 5-section storyboard specs (cameraAngle, lensSpec, lightingSpec, microExpression, phased action, motionPrompt) and feeds them into T2I/I2V continuity prompts", async () => {
    const char1 = buildRichCharacterAsset({
      id: "c1",
      name: "周东飞",
      genre: "都市动作悬疑微短剧",
      novelContext: "周东飞在酒店当服务生，实则是身手凌厉的退伍保镖。",
      accentColor: "#F59E0B",
      slotIndex: 0,
    });
    const char2 = buildRichCharacterAsset({
      id: "c2",
      name: "李清芳",
      genre: "都市动作悬疑微短剧",
      novelContext: "李清芳是基层女指导员，正气果断。",
      accentColor: "#EC4899",
      slotIndex: 1,
    });

    const scriptData: ScriptNodeData = {
      label: "第一集剧本",
      nodeType: "script",
      status: "idle",
      progress: 0,
      genre: "都市动作悬疑微短剧",
      storyInput:
        "暴雨夜，周东飞在酒店门口拦下寻衅闹事的恶徒，李清芳赶到现场与他眼神交锋并亮明身份。",
      shotCount: 4,
    };

    const res = await runSandboxScript(scriptData, [char1, char2]);
    expect(res.shots?.length).toBe(4);
    for (const shot of res.shots ?? []) {
      expect(shot.estimatedDurationSec).toBeGreaterThanOrEqual(5);
      expect(shot.estimatedDurationSec).toBeLessThanOrEqual(15);
      expect(shot.cameraAngle?.length ?? 0).toBeGreaterThan(8);
      expect(shot.lensSpec?.length ?? 0).toBeGreaterThan(8);
      expect(shot.lightingSpec?.length ?? 0).toBeGreaterThan(15);
      expect(shot.microExpression?.length ?? 0).toBeGreaterThan(15);
      expect(shot.characterAction).toMatch(/0-\d/);
      expect(shot.motionPrompt?.length ?? 0).toBeGreaterThan(20);
    }

    // Verify buildShotContinuityPrompt compiles Flux details for T2I & Wan2.2 motionPrompt for I2V
    const scriptNode: WorkflowNode = {
      id: "script_1",
      type: "script",
      position: { x: 0, y: 0 },
      data: {
        ...scriptData,
        storyboardShots: res.shots,
      },
    };
    const i2vNode: WorkflowNode = {
      id: "i2v_1",
      type: "i2v",
      position: { x: 400, y: 0 },
      data: {
        label: "S1 视频",
        nodeType: "i2v",
        status: "idle",
        progress: 0,
        shotIndex: 1,
        prompt: res.shots![0].visualPrompt,
        model: "sandbox-wan22",
        cameraMove: "推镜",
        durationSec: 8,
        fps: 24,
        seed: 1001,
        useLightningLora: true,
      },
    };
    const continuity = buildShotContinuityPrompt({
      node: i2vNode,
      compiledBasePrompt: res.shots![0].visualPrompt,
      allNodes: [scriptNode, i2vNode],
    });
    expect(continuity.enhancedPrompt).toContain("camera & lens:");
    expect(continuity.enhancedPrompt).toContain("lighting & color grade:");
    expect(continuity.enhancedPrompt).toContain("facial micro-expression & character acting:");
    expect(continuity.enhancedPrompt).toContain("dynamic video motion:");

    // Also verify novel adaptation populates full mainstream fields end-to-end
    const adapted = await adaptNovelToProject({
      title: "暗夜护卫测试",
      novelText:
        "暴雨夜的街头，周东飞身着酒店马甲独自挡在门口，神情冷静。李清芳大步走近质问：“这伙人到底是谁派来的？”周东飞沉声回应：“你查的那条线，今晚就要收网了。”",
      genre: "都市动作悬疑微短剧",
      targetEpisodeDurationSec: 36,
      episodeCount: 1,
      shotsPerEpisode: 4,
      aspectRatio: "9:16",
      enableLipSync: true,
      enableUpscale: false,
    });
    const ep1Script = adapted.project.episodes![0].nodes.find(
      (n) => n.data.nodeType === "script"
    )?.data as ScriptNodeData;
    expect(ep1Script.storyboardShots?.[0]?.cameraAngle).toBeTruthy();
    expect(ep1Script.storyboardShots?.[0]?.lensSpec).toBeTruthy();
    expect(ep1Script.storyboardShots?.[0]?.lightingSpec).toBeTruthy();
    expect(ep1Script.storyboardShots?.[0]?.microExpression).toBeTruthy();
    expect(ep1Script.storyboardShots?.[0]?.motionPrompt).toBeTruthy();
    expect(adapted.project.assets[0]?.personalityAnchors).toBeTruthy();
  });
});
