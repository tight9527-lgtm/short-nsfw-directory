import { describe, expect, it } from "vitest";
import {
  DIRECTOR_CATEGORIES,
  DIRECTOR_STYLE_PRESETS,
  getDirectorPreset,
  mergeWorldContextWithDirector,
} from "@/lib/directors/presets";
import { resolveAssetContext } from "@/lib/assets/resolver";
import { buildShotContinuityPrompt } from "@/lib/engine/continuity";
import { runSandboxScript } from "@/lib/engine/adapters/sandbox";
import { adaptNovelToProject } from "@/lib/agent/novelAdapter";
import { buildRichCharacterAsset } from "@/lib/agent/characterProfiler";
import type { ScriptNodeData, WorkflowNode } from "@/types/workflow";

describe("v0.21–v0.27 Mainstream Master Director Style Direction System (23 Masters)", () => {
  it("provides 23 sharply distinct master director presets across all 8 cinematic genre categories", () => {
    expect(DIRECTOR_STYLE_PRESETS.length).toBe(23);
    const ids = new Set(DIRECTOR_STYLE_PRESETS.map((d) => d.id));
    expect(ids.size).toBe(23);

    // Every category track must have at least 2 distinct master directors
    expect(DIRECTOR_CATEGORIES.length).toBe(8);
    for (const cat of DIRECTOR_CATEGORIES) {
      const inCat = DIRECTOR_STYLE_PRESETS.filter((d) => d.category === cat.id);
      expect(inCat.length).toBeGreaterThanOrEqual(2);
    }

    // Rural Arthouse (乡村文艺) must cover all 4 distinct regional masters
    const ruralNames = DIRECTOR_STYLE_PRESETS.filter(
      (d) => d.category === "rural_arthouse"
    ).map((d) => d.name);
    expect(ruralNames).toEqual(["侯孝贤", "贾樟柯", "毕赣", "李睿珺"]);

    // Verify key additions across comedy, romance, horror, wuxia, action, anime
    const allNames = new Set(DIRECTOR_STYLE_PRESETS.map((d) => d.name));
    for (const name of [
      "王家卫",
      "克里斯托弗·诺兰",
      "丹尼斯·维伦纽瓦",
      "张艺谋",
      "大卫·芬奇",
      "昆汀·塔伦蒂诺",
      "奉俊昊",
      "杜琪峰",
      "岩井俊二",
      "周星驰",
      "温子仁",
      "徐克",
      "查德·斯塔赫斯基",
      "是枝裕和",
      "韦斯·安德森",
      "吉尔莫·德尔·托罗",
      "新海诚",
      "宫崎骏",
      "李安",
      "侯孝贤",
      "贾樟柯",
      "毕赣",
      "李睿珺",
    ]) {
      expect(allNames.has(name)).toBe(true);
    }

    const fluxPrompts = new Set(
      DIRECTOR_STYLE_PRESETS.map((d) => d.fluxStylePrompt)
    );
    const wanPrompts = new Set(
      DIRECTOR_STYLE_PRESETS.map((d) => d.wanMotionPrompt)
    );
    expect(fluxPrompts.size).toBe(23);
    expect(wanPrompts.size).toBe(23);

    for (const d of DIRECTOR_STYLE_PRESETS) {
      expect(d.cameraAngle.length).toBeGreaterThan(10);
      expect(d.lensSpec.length).toBeGreaterThan(10);
      expect(d.lightingSpec.length).toBeGreaterThan(15);
      expect(d.actingGuidance.length).toBeGreaterThan(15);
      expect(d.llmDirective).toContain(d.name);
    }
  });

  it("injects director style tokens into prompt compilation, invalidates assetDigest on switch, and steers T2I/I2V continuity", async () => {
    const char = buildRichCharacterAsset({
      id: "char_d1",
      name: "周东飞",
      genre: "都市动作悬疑微短剧",
      accentColor: "#F59E0B",
      slotIndex: 0,
    });

    const wkw = getDirectorPreset("wong_kar_wai")!;
    const biGan = getDirectorPreset("bi_gan")!;
    const wcWkw = mergeWorldContextWithDirector(null, wkw);
    const wcBiGan = mergeWorldContextWithDirector(null, biGan);

    const resWkw = resolveAssetContext({
      prompt: "@周东飞 站在走廊尽头凝视前方",
      vaultAssets: [char],
      worldContext: wcWkw,
    });
    const resBiGan = resolveAssetContext({
      prompt: "@周东飞 站在走廊尽头凝视前方",
      vaultAssets: [char],
      worldContext: wcBiGan,
    });

    expect(resWkw.compiledPrompt).toContain("Wong Kar-wai");
    expect(resWkw.compiledPrompt).toContain("Christopher Doyle");
    expect(resBiGan.compiledPrompt).toContain("Bi Gan");
    expect(resBiGan.compiledPrompt).toContain("Kaili Blues");
    expect(resWkw.assetDigest).not.toBe(resBiGan.assetDigest);

    // Sandbox script breakdown inherits director camera/lens/lighting/transition
    const scriptData: ScriptNodeData = {
      label: "剧本",
      nodeType: "script",
      status: "idle",
      progress: 0,
      genre: "都市悬疑情感微短剧",
      storyInput: "暴雨夜长廊里，周东飞与神秘女子在霓虹玻璃门前展开无声对峙。",
      shotCount: 3,
    };
    const breakdown = await runSandboxScript(scriptData, [char], wcWkw);
    expect(breakdown.shots?.[0]?.visualPrompt).toContain("王家卫");
    expect(breakdown.shots?.[0]?.cameraAngle).toContain("王家卫");
    expect(breakdown.shots?.[0]?.transitionToNext).toBe("dissolve");

    // I2V continuity injects director Wan 2.2 motion grammar
    const i2vNode: WorkflowNode = {
      id: "i2v_1",
      type: "i2v",
      position: { x: 0, y: 0 },
      data: {
        label: "S1 视频",
        nodeType: "i2v",
        status: "idle",
        progress: 0,
        shotIndex: 1,
        prompt: breakdown.shots![0].visualPrompt,
        model: "sandbox-wan22",
        cameraMove: "推镜",
        durationSec: 8,
        fps: 24,
        seed: 42,
        useLightningLora: true,
      },
    };
    const cont = buildShotContinuityPrompt({
      node: i2vNode,
      compiledBasePrompt: resWkw.compiledPrompt,
      allNodes: [i2vNode],
      worldContext: wcWkw,
    });
    expect(cont.enhancedPrompt).toContain("director signature motion (Wong Kar-wai)");
    expect(cont.enhancedPrompt).toContain("director acting guidance:");
  });

  it("propagates selected director style end-to-end when adapting a novel into a project (including Rural Arthouse)", async () => {
    const adapted = await adaptNovelToProject({
      title: "麦浪归途",
      novelText:
        "西北黄昏的麦田里，马有铁牵着毛驴走在土埂上，远处土坯屋升起炊烟。曹贵英端着热茶站在院门口轻声道：“天黑了，快进屋暖和暖和。”",
      genre: "北方乡村文艺",
      directorStyleId: "li_ruijun",
      targetEpisodeDurationSec: 32,
      episodeCount: 1,
      shotsPerEpisode: 3,
      aspectRatio: "16:9",
      enableLipSync: true,
      enableUpscale: false,
    });

    expect(adapted.project.worldContext?.directorStyleId).toBe("li_ruijun");
    expect(adapted.project.worldContext?.directorStyleName).toContain("李睿珺");
    const ep1Script = adapted.project.episodes![0].nodes.find(
      (n) => n.data.nodeType === "script"
    )?.data as ScriptNodeData;
    expect(ep1Script.storyboardShots?.[0]?.visualPrompt).toContain("李睿珺");
    expect(ep1Script.storyboardShots?.[0]?.motionPrompt).toContain("Li Ruijun");
    expect(ep1Script.storyboardShots?.[0]?.transitionToNext).toBe("fade");
  });
});
