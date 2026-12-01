import { describe, expect, it } from "vitest";
import fs from "fs/promises";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { buildShotContinuityPrompt } from "@/lib/engine/continuity";
import { buildEmotionActingInstruct } from "@/lib/engine/adapters/tts";
import { renderTimelineToMp4 } from "@/lib/export/ffmpeg";
import type { WorkflowNode } from "@/types/workflow";

const execFileAsync = promisify(execFile);

describe("v0.17 Cinema Quality: Emotional Voice Acting, Plot Continuity & Smooth Transitions", () => {
  it("builds dialogue-aware emotional acting instructions for Qwen3-TTS", () => {
    const angry = buildEmotionActingInstruct(
      "愤怒",
      "male_deep",
      "退后！谁敢动她一根汗毛，我让你们走不出这扇门！"
    );
    expect(angry).toContain("感叹处加强重音");
    expect(angry).toContain("压迫感");

    const questionPause = buildEmotionActingInstruct(
      "惊愕",
      "female_crisp",
      "周东飞……你到底是什么人？"
    );
    expect(questionPause).toContain("疑问句尾自然上扬");
    expect(questionPause).toContain("半拍真实停顿");
  });

  it("compiles plot-grounded cross-shot continuity prompts linking Shot k-1, emotion cues, and camera directives", () => {
    const allNodes: WorkflowNode[] = [
      {
        id: "script_1",
        type: "script",
        position: { x: 0, y: 0 },
        data: {
          label: "剧本",
          nodeType: "script",
          status: "succeeded",
          progress: 100,
          genre: "都市动作微短剧",
          storyInput: "雨夜心怡酒店大堂，保镖周东飞挡在大小姐李清芳身前直面张达围堵。",
          shotCount: 2,
        },
      },
      {
        id: "t2i_1",
        type: "t2i",
        position: { x: 200, y: 0 },
        data: {
          label: "S1 关键帧",
          nodeType: "t2i",
          status: "succeeded",
          progress: 100,
          shotIndex: 1,
          prompt: "心怡酒店大堂雨夜灯光下，@周东飞身穿黑色夹克拦在旋转门前",
          negativePrompt: "blurry",
          model: "flux-dev",
          aspectRatio: "9:16",
          seed: 1,
          steps: 20,
          loraStrength: 0.8,
        },
      },
      {
        id: "tts_2",
        type: "tts",
        position: { x: 200, y: 300 },
        data: {
          label: "S2 配音",
          nodeType: "tts",
          status: "succeeded",
          progress: 100,
          shotIndex: 2,
          dialogue: "大小姐，退后一步，这里交给我！",
          speakerAlias: "周东飞",
          emotion: "愤怒",
          speed: 1.0,
          provider: "comfy-qwen3-tts",
        },
      },
      {
        id: "i2v_2",
        type: "i2v",
        position: { x: 400, y: 300 },
        data: {
          label: "S2 视频",
          nodeType: "i2v",
          status: "idle",
          progress: 0,
          shotIndex: 2,
          prompt: "@周东飞眼神冷冽迈前一步护住@李清芳",
          model: "comfy-wan22-14b",
          cameraMove: "推镜",
          durationSec: 4,
          fps: 24,
          seed: 2,
          useLightningLora: true,
        },
      },
    ];

    const res = buildShotContinuityPrompt({
      node: allNodes[3],
      compiledBasePrompt: "@周东飞眼神冷冽迈前一步护住@李清芳",
      allNodes,
    });

    expect(res.plotBeatSummary).toContain("愤怒");
    expect(res.continuityAnchor).toContain("S1");
    expect(res.enhancedPrompt).toContain("seamless shot-to-shot continuity");
    expect(res.enhancedPrompt).toContain("dolly push-in");
    expect(res.enhancedPrompt).toContain("clenched jaw");
  });

  it("renders silky xfade dissolve with exact ffprobe durations without falling back to abrupt hard cuts", async () => {
    const genDir = path.join(process.cwd(), "public", "generated");
    await fs.mkdir(genDir, { recursive: true });
    const v1 = path.join(genDir, "_v017_clip1.mp4");
    const v2 = path.join(genDir, "_v017_clip2.mp4");
    // Deliberately create clips with real duration 2.2s while clip metadata claims 4.0s
    await Promise.all([
      execFileAsync("ffmpeg", [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=#1e293b:s=540x960:r=24:d=2.2",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=44100:cl=stereo",
        "-t",
        "2.2",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        v1,
      ]),
      execFileAsync("ffmpeg", [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=#312e81:s=540x960:r=24:d=2.2",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=44100:cl=stereo",
        "-t",
        "2.2",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        v2,
      ]),
    ]);

    try {
      const out = await renderTimelineToMp4({
        projectTitle: "v017_smooth_test",
        transition: "fade",
        burnSubtitles: true,
        mixBgm: true,
        clips: [
          {
            id: "c1",
            nodeId: "n1",
            shotIndex: 1,
            title: "S1",
            videoUrl: "/api/media/_v017_clip1.mp4",
            dialogue: "雨夜大堂，杀气渐近。",
            durationSec: 4.0, // intentionally mismatched metadata!
            isWinner: true,
          },
          {
            id: "c2",
            nodeId: "n2",
            shotIndex: 2,
            title: "S2",
            videoUrl: "/api/media/_v017_clip2.mp4",
            dialogue: "大小姐，退后一步！",
            durationSec: 4.0, // intentionally mismatched metadata!
            isWinner: true,
          },
        ],
      });

      // Because renderTimelineToMp4 probes REAL duration (2.2s), xfade succeeds cleanly instead of falling back to "cut"!
      expect(out.transition).toBe("fade");
      expect(out.totalDurationSec).toBeGreaterThan(3.5);
      expect(out.totalDurationSec).toBeLessThan(4.3);
    } finally {
      await fs.unlink(v1).catch(() => {});
      await fs.unlink(v2).catch(() => {});
    }
  });
});
