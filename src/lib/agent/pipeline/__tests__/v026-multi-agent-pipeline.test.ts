import { describe, expect, it } from "vitest";
import { runMultiAgentPipeline } from "../orchestrator";
import {
  ALL_PIPELINE_AGENT_IDS,
  PIPELINE_PRESETS,
  normalizePipelineConfig,
} from "../types";
import { adaptNovelToProject } from "../../novelAdapter";
import {
  getOneClickProduction,
  startOneClickProduction,
} from "@/lib/engine/productionManager";
import type { AgentStageTrace, RuntimeSettings } from "@/types/workflow";

const SAMPLE_NOVEL = `《暴雨契约》第一章：霓虹天台对峙

深秋暴雨倾盆而下，金融塔顶层心怡酒店天台积水映出红蓝霓虹。沈青鸢撑着黑伞站在风口，冷冽目光锁住缓缓走来的顾沉舟。

顾沉舟解开黑色羊绒大衣的扣子，低声笑道：“三年了，青鸢，你还是喜欢挑下雨的夜晚和我算账。”

沈青鸢举起加密芯片，在雨幕闪烁的霓虹反光下微微眯眼：“三年前地下拍卖厅那份失踪的协议，今晚必须有个结果。顾沉舟，你以为改了名字就能抹掉一切？”

电光掠过二人面庞，顾沉舟迈前一步，声音低沉克制：“如果我说，那份协议是我当年亲手藏起来保护你的，你信吗？”

电梯门突然滑开，白薇带着保镖陆沉冲出暗红走廊，举起终端厉声道：“顾沉舟，董事会已经下令封锁顶层，把芯片交出来！”`;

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

describe("v0.26 Composable 7-Agent Script-to-Film Pipeline", () => {
  it("runs all 7 specialist agents in sequence and enriches characters, scenes, 5-15s shots, dual prompts & audit score", async () => {
    const progressEvents: AgentStageTrace[] = [];

    const res = await runMultiAgentPipeline({
      title: "暴雨契约",
      novelText: SAMPLE_NOVEL,
      genre: "都市悬疑动作微短剧",
      directorStyleId: "wong_kar_wai",
      targetEpisodeDurationSec: 45,
      episodeCount: 1,
      shotsPerEpisode: 4,
      pipelineConfig: PIPELINE_PRESETS.director_full,
      onTraceUpdate: (_all, active) => {
        if (active.status === "completed") progressEvents.push(active);
      },
    });

    expect(res.traces).toHaveLength(7);
    expect(res.traces.every((t) => t.status === "completed")).toBe(true);
    expect(progressEvents.map((e) => e.agentId)).toEqual(ALL_PIPELINE_AGENT_IDS);

    // Character Analyst should discover all named cast (not capped at 3)
    const aliases = res.characters.map((c) => c.alias);
    expect(aliases).toContain("沈青鸢");
    expect(aliases).toContain("顾沉舟");
    expect(aliases).toContain("白薇");
    expect(res.characters.every((c) => Boolean(c.personalityAnchors && c.appearance))).toBe(
      true
    );
    expect(res.relationships.length).toBeGreaterThanOrEqual(2);

    // Scene Analyst should discover physical scenes
    expect(res.scenes.length).toBeGreaterThanOrEqual(2);

    // Storyboard + Dialogue + Prompt Engineer + Continuity Producer outputs
    const shots = res.episodeDrafts[0]?.shots ?? [];
    expect(shots).toHaveLength(4);
    for (const sh of shots) {
      expect(sh.estimatedDurationSec).toBeGreaterThanOrEqual(5);
      expect(sh.estimatedDurationSec).toBeLessThanOrEqual(15);
      expect(sh.visualPrompt).toContain("#");
      expect(sh.visualPrompt).toContain("@");
      expect(sh.motionPrompt).toBeTruthy();
      expect(sh.microExpression).toBeTruthy();
      expect(sh.soundDesign).toContain("Ambient:");
      if (sh.dialogue.trim()) {
        expect(sh.needsLipSync).toBe(true);
      }
    }

    // Continuity audit score
    expect(res.audit.score).toBeGreaterThanOrEqual(85);
    expect(res.audit.passed).toBe(true);
  });

  it("supports custom composable subsets & fast 4-agent preset cleanly marking skipped agents", async () => {
    const cfg = normalizePipelineConfig({
      preset: "custom",
      enabledAgents: ["script_analyst", "character_analyst", "storyboard_director"],
    });
    expect(cfg.preset).toBe("custom");
    expect(cfg.enabledAgents).toEqual([
      "script_analyst",
      "character_analyst",
      "storyboard_director",
    ]);

    const adapted = await adaptNovelToProject({
      title: "极速组合测试",
      novelText: SAMPLE_NOVEL,
      genre: "都市悬疑微短剧",
      targetEpisodeDurationSec: 36,
      episodeCount: 1,
      shotsPerEpisode: 3,
      aspectRatio: "9:16",
      enableLipSync: true,
      enableUpscale: false,
      pipelineConfig: PIPELINE_PRESETS.fast,
    });

    const skippedIds = adapted.agentTraces
      .filter((t) => t.status === "skipped")
      .map((t) => t.agentId);
    expect(skippedIds).toEqual([
      "dialogue_coach",
      "prompt_engineer",
      "continuity_producer",
    ]);
    expect(adapted.project.nodes.some((n) => n.type === "script")).toBe(true);
    const scriptNode = adapted.project.nodes.find((n) => n.type === "script");
    expect(
      scriptNode?.data.nodeType === "script" &&
        scriptNode.data.agentTraces?.length === 7
    ).toBe(true);
  });

  it("aborts immediately between agents when AbortSignal is triggered", async () => {
    const controller = new AbortController();
    let completedCount = 0;

    await expect(
      runMultiAgentPipeline({
        title: "中断测试",
        novelText: SAMPLE_NOVEL,
        genre: "都市悬疑",
        episodeCount: 1,
        shotsPerEpisode: 3,
        signal: controller.signal,
        onTraceUpdate: (_all, active) => {
          if (active.status === "completed") {
            completedCount++;
            if (active.agentId === "character_analyst") {
              controller.abort("user_stop");
            }
          }
        },
      })
    ).rejects.toThrow("__MANUAL_CANCEL__");

    expect(completedCount).toBe(2);
  });

  it("persists real-time per-agent traces & audit score inside durable One-Click Production records", async () => {
    const rec = startOneClickProduction({
      title: "多Agent一键成片持久测试",
      novelText: SAMPLE_NOVEL,
      genre: "都市悬疑动作微短剧",
      directorStyleId: "david_fincher",
      targetEpisodeDurationSec: 30,
      episodeCount: 1,
      shotsPerEpisode: 2,
      aspectRatio: "9:16",
      enableLipSync: true,
      enableUpscale: false,
      autoProduceMp4: false, // fast adaptation-only check for persistence
      pipelineConfig: PIPELINE_PRESETS.director_full,
      settings: SANDBOX_SETTINGS,
    });

    expect(rec.agentTraces).toHaveLength(7);

    // Wait up to 5s for completion
    let latest = rec;
    for (let i = 0; i < 50; i++) {
      const polled = await getOneClickProduction(rec.productionId);
      if (polled) latest = polled;
      if (latest.status !== "running") break;
      await new Promise((r) => setTimeout(r, 100));
    }

    expect(latest.status).toBe("completed");
    expect(latest.projectId).toBeTruthy();
    expect(latest.agentTraces?.every((t) => t.status === "completed")).toBe(true);
    expect(latest.auditReport?.score).toBeGreaterThanOrEqual(85);
  });
});
