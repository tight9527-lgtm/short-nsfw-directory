import { describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { adaptNovelToProject } from "@/lib/agent/novelAdapter";
import { runSandboxI2V, runSandboxTTS } from "@/lib/engine/adapters/sandbox";
import {
  AsyncSemaphore,
  executeWithProviderFallback,
  withRetryBackoff,
} from "@/lib/engine/resilience";
import { renderTimelineToMp4 } from "@/lib/export/ffmpeg";
import { resolveLocalMediaPath } from "@/lib/engine/cache";
import { buildWebhookBody } from "@/lib/harness/webhook";
import { dispatchMcpTool, MCP_TOOLS } from "@/lib/harness/mcpTools";
import { loadGlobalLibrary } from "@/lib/storage/library";

const execFileAsync = promisify(execFile);

describe("v0.9 Production Polish (FFmpeg FX, GPU Resilience, Global Cast, Webhook, HTTP MCP)", () => {
  it("renders cinematic MP4 with fadeblack xfade, Douyin safe-zone subtitles, SFX, and intro/outro cards", async () => {
    const tts1 = await runSandboxTTS(
      {
        label: "S1 配音",
        nodeType: "tts",
        status: "idle",
        progress: 0,
        shotIndex: 1,
        dialogue: "三年前的账，今晚必须算清楚！",
        speakerAlias: "沈青鸢",
        emotion: "冷静",
        speed: 1.0,
        provider: "sandbox-wav",
      },
      "v09_tts_1"
    );
    const v1 = await runSandboxI2V({
      data: {
        label: "S1 视频",
        nodeType: "i2v",
        status: "idle",
        progress: 0,
        shotIndex: 1,
        prompt: "雨夜天台特写",
        model: "sandbox-wan22",
        cameraMove: "推镜",
        durationSec: 2.5,
        fps: 24,
        seed: 101,
        useLightningLora: true,
      },
      compiledPrompt: "雨夜天台特写",
      matchedAliases: ["沈青鸢"],
      loras: [],
      audioUrl: tts1.audioUrl,
      audioDurationSec: 2.5,
      contentHash: "v09_i2v_1",
    });
    const v2 = await runSandboxI2V({
      data: {
        label: "S2 视频",
        nodeType: "i2v",
        status: "idle",
        progress: 0,
        shotIndex: 2,
        prompt: "反转对峙近景",
        model: "sandbox-wan22",
        cameraMove: "环绕",
        durationSec: 2.5,
        fps: 24,
        seed: 202,
        useLightningLora: true,
      },
      compiledPrompt: "反转对峙近景",
      matchedAliases: ["顾沉舟"],
      loras: [],
      audioUrl: tts1.audioUrl,
      audioDurationSec: 2.5,
      contentHash: "v09_i2v_2",
    });

    const rendered = await renderTimelineToMp4({
      projectTitle: "v09_post_fx_test",
      clips: [
        {
          id: "c1",
          nodeId: "n1",
          shotIndex: 1,
          title: "S1",
          videoUrl: v1.videoUrl!,
          durationSec: 2.5,
          dialogue: "三年前的账，今晚必须算清楚！",
          isWinner: true,
        },
        {
          id: "c2",
          nodeId: "n2",
          shotIndex: 2,
          title: "S2",
          videoUrl: v2.videoUrl!,
          durationSec: 2.5,
          dialogue: "你确定，真的想知道真相吗？",
          isWinner: true,
        },
      ],
      burnSubtitles: true,
      subtitleStyle: "douyin_safe",
      mixBgm: true,
      transition: "fadeblack",
      enableSfx: true,
      includeTitleCard: true,
      includeOutroCard: true,
    });

    expect(rendered.fileUrl).toMatch(/^\/api\/media\/exports\/.*\.mp4$/);
    expect(rendered.sfxMixed).toBe(true);
    expect(rendered.subtitleStyle).toBe("douyin_safe");
    expect(rendered.cardsAdded).toEqual({ title: true, outro: true });

    const local = resolveLocalMediaPath(rendered.fileUrl)!;
    const { stdout } = await execFileAsync("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      local,
    ]);
    expect(Number(stdout.trim())).toBeGreaterThan(5.0);
  }, 30_000);

  it("enforces AsyncSemaphore(1) GPU concurrency and executes provider fallback chain cleanly", async () => {
    const sem = new AsyncSemaphore(1);
    let running = 0;
    let peak = 0;

    await Promise.all(
      [1, 2, 3].map(() =>
        sem.run(async () => {
          running++;
          peak = Math.max(peak, running);
          await new Promise((r) => setTimeout(r, 25));
          running--;
        })
      )
    );
    expect(peak).toBe(1);

    let retries = 0;
    const val = await withRetryBackoff(
      async (attempt) => {
        if (attempt === 1) throw new Error("HTTP 429 rate limit");
        return "ok";
      },
      {
        maxRetries: 1,
        baseDelayMs: 50,
        onRetry: () => {
          retries++;
        },
      }
    );
    expect(val).toBe("ok");
    expect(retries).toBe(1);

    const fb = await executeWithProviderFallback(
      [
        {
          name: "comfyui-wan22",
          run: async () => {
            throw new Error("CUDA OOM");
          },
        },
        {
          name: "sandbox-wan22",
          run: async () => ({ ok: true }),
        },
      ],
      { enableFallback: true }
    );
    expect(fb.fallbackUsed).toBe(true);
    expect(fb.providerUsed).toBe("sandbox-wan22");
  });

  it("injects preferred global cast characters into novel adaptation while preserving LoRA bindings", async () => {
    const lib = await loadGlobalLibrary();
    const shenmo = lib.characters.find((c) => c.alias === "沈墨")!;

    const res = await adaptNovelToProject({
      title: "剑尊归来",
      novelText: "雷云压城，绝巅古殿之上，剑光破空而出。众人惊呼：“那是失踪百年的剑尊！”",
      genre: "古风仙侠权谋短剧",
      episodeCount: 1,
      shotsPerEpisode: 2,
      aspectRatio: "9:16",
      enableLipSync: false,
      enableUpscale: false,
      preferredCharacters: [
        {
          id: `asset_${shenmo.id}`,
          name: shenmo.name,
          alias: shenmo.alias,
          role: shenmo.role,
          appearance: shenmo.appearance,
          outfit: shenmo.outfit,
          styleTags: shenmo.styleTags,
          loraName: shenmo.loraName,
          voiceId: shenmo.voiceId,
          accentColor: shenmo.accentColor,
          referenceImages: shenmo.referenceImages,
          syntheticOnly: true,
        },
      ],
    });

    const cast = res.project.assets.find((a) => a.alias === "沈墨");
    expect(cast).toBeDefined();
    expect(cast?.loraName).toBe(shenmo.loraName);
  });

  it("formats Webhook payloads for Feishu, DingTalk, Slack, and generic JSON endpoints", () => {
    const base = {
      event: "waiting_gate" as const,
      runId: "hrun_1",
      projectName: "测试短剧",
      title: "门禁待审批",
      message: "EP01 首轮渲染已完成",
      spentCny: 0.18,
    };

    const feishu = buildWebhookBody(
      "https://open.feishu.cn/open-apis/bot/v2/hook/abc",
      base
    );
    expect(feishu.msg_type).toBe("text");

    const ding = buildWebhookBody(
      "https://oapi.dingtalk.com/robot/send?access_token=xyz",
      base
    );
    expect(ding.msgtype).toBe("markdown");

    const slack = buildWebhookBody("https://hooks.slack.com/services/a/b/c", base);
    expect(typeof slack.text).toBe("string");
  });

  it("exposes 9 tools on the remote HTTP MCP dispatcher and handles dramaflow_library", async () => {
    expect(MCP_TOOLS.length).toBe(9);
    const res = (await dispatchMcpTool("dramaflow_library", {
      action: "list",
      query: "霓虹",
    })) as { library: { loras: unknown[]; cameraPresets: unknown[] } };
    expect(res.library.loras.length).toBeGreaterThanOrEqual(1);
    expect(res.library.cameraPresets.length).toBeGreaterThanOrEqual(1);
  });
});
