import { describe, expect, it } from "vitest";
import {
  cancelOneClickProduction,
  getOneClickProduction,
  listOneClickProductions,
  startOneClickProduction,
} from "@/lib/engine/productionManager";
import type { RuntimeSettings } from "@/types/workflow";

const SANDBOX_SETTINGS: RuntimeSettings = {
  mode: "sandbox",
  llm: { baseUrl: "", apiKey: "", model: "gpt-4o-mini" },
  comfyui: { serverUrl: "http://127.0.0.1:8188", enabled: false },
  tts: {
    provider: "local-speech",
    baseUrl: "",
    apiKey: "",
    voice: "",
    enabled: false,
  },
  cloudVideo: {
    provider: "ark-seedance",
    baseUrl: "",
    apiKey: "",
    model: "",
    enabled: false,
  },
  resilience: {
    comfyMaxConcurrency: 1,
    enableFallbackChain: true,
    webhookUrl: "",
  },
};

describe("v0.23 Durable One-Click Import-to-Film Production Persistence", () => {
  it("runs a durable one-click production on the server, survives project query & re-entry, and persists completed state", async () => {
    const started = startOneClickProduction({
      title: "持久化一键成片测试",
      novelText:
        "暴雨夜的街头，周东飞站在心怡酒店门口拦下寻衅闹事的恶徒。李清芳大步走近质问：“这些人到底是谁派来的？”周东飞沉声回答：“幕后的人，今晚跑不掉。”",
      genre: "都市动作悬疑微短剧",
      directorStyleId: "david_fincher",
      targetEpisodeDurationSec: 24,
      episodeCount: 1,
      shotsPerEpisode: 2,
      aspectRatio: "9:16",
      enableLipSync: false,
      enableUpscale: false,
      autoProduceMp4: false,
      settings: SANDBOX_SETTINGS,
    });

    expect(started.productionId).toMatch(/^prod_/);
    expect(started.status).toBe("running");

    // Poll until completed (simulating refresh / project switch re-entry queries)
    let latest = await getOneClickProduction(started.productionId);
    for (let i = 0; i < 40 && latest?.status === "running"; i++) {
      await new Promise((r) => setTimeout(r, 150));
      latest = await getOneClickProduction(started.productionId);
    }

    expect(latest?.status).toBe("completed");
    expect(latest?.projectId).toBeTruthy();
    expect(latest?.progress).toBe(100);
    expect(latest?.summary?.episodeCount).toBe(1);

    // Simulating switching back into that project -> listOneClickProductions(projectId) finds it!
    const byProj = await listOneClickProductions(latest!.projectId!);
    expect(byProj.some((p) => p.productionId === started.productionId)).toBe(true);
  });

  it("supports cancelling an active durable one-click production and persists cancelled status", async () => {
    const started = startOneClickProduction({
      title: "持久化中断测试",
      novelText:
        "深秋雨夜，金融塔顶层霓虹闪烁。沈青鸢举起加密芯片：“三年前那份失踪的协议，今晚必须有个结果。”顾沉舟低声道：“跟我走，电梯已经封锁。”",
      genre: "都市悬疑情感微短剧",
      targetEpisodeDurationSec: 30,
      episodeCount: 1,
      shotsPerEpisode: 2,
      aspectRatio: "9:16",
      enableLipSync: true,
      enableUpscale: false,
      autoProduceMp4: true,
      settings: SANDBOX_SETTINGS,
    });

    const cancelRes = await cancelOneClickProduction(started.productionId);
    expect(cancelRes.cancelled).toBe(true);
    expect(cancelRes.production?.status).toBe("cancelled");

    const fetched = await getOneClickProduction(started.productionId);
    expect(fetched?.status).toBe("cancelled");
  });
});
