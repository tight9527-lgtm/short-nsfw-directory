import { describe, expect, it } from "vitest";
import {
  exportStoryboardToCsv,
  exportStoryboardToMarkdown,
} from "@/lib/export/storyboard";
import { executeWorkflowDAG } from "@/lib/engine/executor";
import {
  DIRECTOR_STYLE_PRESETS,
  getDirectorPreset,
} from "@/lib/directors/presets";
import type {
  CharacterAsset,
  ExecutionSSEEvent,
  RuntimeSettings,
  ShotSpec,
  WorkflowNode,
  WorldContextBible,
} from "@/types/workflow";

const SANDBOX_SETTINGS: RuntimeSettings = {
  mode: "sandbox",
  llm: { baseUrl: "", apiKey: "", model: "" },
  comfyui: { serverUrl: "http://127.0.0.1:8188", enabled: false },
  tts: {
    provider: "local-speech",
    baseUrl: "",
    apiKey: "",
    voice: "zh-CN",
    enabled: false,
  },
  cloudVideo: {
    provider: "generic",
    baseUrl: "",
    apiKey: "",
    model: "",
    enabled: false,
  },
};

const SAMPLE_SHOTS: ShotSpec[] = [
  {
    id: "shot_1",
    shotIndex: 1,
    title: "雨夜霓虹对峙",
    estimatedDurationSec: 8,
    shotSize: "近景",
    cameraMove: "推镜",
    emotion: "冷静",
    characterAliases: ["林风", "苏晚"],
    sceneAlias: "霓虹天台",
    sceneSetting: "暴雨倾盆的摩天大楼天台，湿滑水泥地映出红蓝霓虹",
    cameraAngle: "低机位仰拍 15 度，三分法构图",
    lensSpec: "35mm 变形宽银幕，f/2.0 浅景深",
    lightingSpec: "冷青主光 + 洋红霓虹轮廓光，雨丝高光反光",
    microExpression: "眉头紧锁，眼神凌厉克制，下颌微紧",
    characterAction: "0-3s 转身举伞；3-6s 压低重心逼近一步；6-8s 定格凝视对方",
    dialogue: '你以为，"真相"就藏在雨里吗？',
    soundDesign: "暴雨声 + 远处雷鸣 + 低频合成器心跳重音",
    visualPrompt: "rainy neon rooftop, @林风 faces @苏晚, cinematic 35mm film still",
    motionPrompt: "slow dolly in, raindrops falling, wind blowing trench coat",
    needsLipSync: true,
    transitionToNext: "fadeblack",
  },
  {
    id: "shot_2",
    shotIndex: 2,
    title: "沉默回望空镜",
    estimatedDurationSec: 6,
    shotSize: "全景",
    cameraMove: "固定",
    emotion: "悲伤",
    characterAliases: ["苏晚"],
    sceneAlias: "霓虹天台",
    sceneSetting: "霓虹天台边缘，城市车流光斑在远景拉成虚化光带",
    dialogue: "",
    visualPrompt: "wide shot silhouette of @苏晚 overlooking rainy megacity",
    needsLipSync: false,
    transitionToNext: "dissolve",
  },
];

const SAMPLE_WORLD: WorldContextBible = {
  era: "近未来新中式霓虹都市",
  atmosphere: "潮湿压抑与高密度悬疑张力",
  visualStyle: "王家卫式抽帧霓虹胶片质感",
  colorPalette: "翡翠绿、霓虹洋红、暗琥珀黄",
  narrativeTone: "克制而锋利的情感暗涌",
  dialogueStyle: "短促凌厉、留白潜台词",
  soundscape: "雨夜底噪、老式电台电流声",
  directorStyleId: "wong_kar_wai",
  directorStyleName: "王家卫",
};

describe("v0.25 Studio Upgrades", () => {
  it("exports UTF-8 BOM CSV with escaped quotes/commas and full 20-column shooting fields", () => {
    const csv = exportStoryboardToCsv(SAMPLE_SHOTS);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines.length).toBe(3);
    expect(lines[0]).toContain("镜号,分镜标题,时长(s),景别,运镜,情绪,出场角色,口型同步");
    expect(lines[1]).toContain("S1,雨夜霓虹对峙,8,近景,推镜,冷静,@林风 / @苏晚,是 (LatentSync)");
    expect(lines[1]).toContain('"你以为，""真相""就藏在雨里吗？"');
    expect(lines[2]).toContain("S2,沉默回望空镜,6,全景,固定,悲伤,@苏晚,否");
  });

  it("exports studio Markdown shooting sheet with Master Director header and per-shot breakdown", () => {
    const md = exportStoryboardToMarkdown({
      title: "霓虹雨夜追凶",
      genre: "都市悬疑",
      shots: SAMPLE_SHOTS,
      worldContext: SAMPLE_WORLD,
    });
    expect(md).toContain("# 霓虹雨夜追凶 · 剧组 5–15s 工业级分镜拍摄单");
    expect(md).toContain("大师导演风格定向**：王家卫");
    expect(md).toContain("预估总时长 **14.0s** · 口型同步镜头 **1** 个");
    expect(md).toContain("| S1 | 雨夜霓虹对峙 | 8s | 近景 / 推镜 | 冷静 | @林风、@苏晚 | ✓ |");
    expect(md).toContain("### S1 · 雨夜霓虹对峙");
    expect(md).toContain("Flux 关键帧 Prompt");
    expect(md).toContain("Wan 2.2 动态运镜 Prompt");
  });

  it("maps every Master Director preset preferredTransition to a valid TimelineDrawer transition", () => {
    const valid = new Set([
      "cut",
      "fade",
      "dissolve",
      "smoothleft",
      "smoothright",
      "fadeblack",
      "fadewhite",
    ]);
    expect(DIRECTOR_STYLE_PRESETS.length).toBeGreaterThanOrEqual(8);
    for (const preset of DIRECTOR_STYLE_PRESETS) {
      expect(getDirectorPreset(preset.id)).toBeDefined();
      expect(valid.has(preset.preferredTransition)).toBe(true);
    }
  });

  it("runs character node cleanly and respects AbortSignal cancellation", async () => {
    const charAsset: CharacterAsset = {
      id: "asset_test_1",
      name: "林风",
      alias: "林风",
      role: "冷面保镖",
      personality: "寡言敏锐、警觉克制",
      personalityAnchors: "微蹙浓眉、微垂视线扫描四周、指节紧绷",
      signatureProps: "左腕磨损精钢机械表",
      appearance: "28岁东亚青年男性，立体下颌线，短寸黑发",
      outfit: "深炭灰防水风衣内搭高领黑针织衫",
      styleTags: "35mm live-action film still",
      loraName: "linfeng_v1.safetensors",
      voiceId: "cosy_male_01",
      accentColor: "#F59E0B",
      referenceImages: [],
      syntheticOnly: true,
    };
    const charNode: WorkflowNode = {
      id: "char_1",
      type: "character",
      position: { x: 0, y: 0 },
      data: {
        label: "角色圣经 · @林风",
        nodeType: "character",
        status: "idle",
        progress: 0,
        assetId: charAsset.id,
        name: charAsset.name,
        alias: charAsset.alias,
        role: charAsset.role,
        personality: charAsset.personality,
        personalityAnchors: charAsset.personalityAnchors,
        signatureProps: charAsset.signatureProps,
        appearance: charAsset.appearance,
        outfit: charAsset.outfit,
        styleTags: charAsset.styleTags,
        loraName: charAsset.loraName,
        voiceId: charAsset.voiceId,
        accentColor: charAsset.accentColor,
      },
    };

    // 1. Pre-aborted signal must reject immediately without executing nodes
    const controller = new AbortController();
    controller.abort();
    const abortEvents: ExecutionSSEEvent[] = [];
    await expect(
      executeWorkflowDAG({
        nodes: [charNode],
        edges: [],
        assets: [charAsset],
        worldContext: SAMPLE_WORLD,
        scope: "single",
        targetNodeId: "char_1",
        forceRefresh: true,
        settings: SANDBOX_SETTINGS,
        signal: controller.signal,
        onEvent: (ev: ExecutionSSEEvent) => abortEvents.push(ev),
      })
    ).rejects.toThrow("中断");
    expect(abortEvents.some((e) => e.type === "node:succeeded")).toBe(false);

    // 2. Normal sandbox execution produces portrait imageUrl
    const okEvents: ExecutionSSEEvent[] = [];
    await executeWorkflowDAG({
      nodes: [charNode],
      edges: [],
      assets: [charAsset],
      worldContext: SAMPLE_WORLD,
      scope: "single",
      targetNodeId: "char_1",
      forceRefresh: true,
      settings: SANDBOX_SETTINGS,
      onEvent: (ev: ExecutionSSEEvent) => okEvents.push(ev),
    });
    const succeeded = okEvents.find((e) => e.type === "node:succeeded");
    expect(succeeded?.output?.imageUrl).toBeTruthy();
  });
});
