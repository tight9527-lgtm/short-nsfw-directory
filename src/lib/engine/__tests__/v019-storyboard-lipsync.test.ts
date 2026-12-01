import { describe, expect, it } from "vitest";
import fs from "fs/promises";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { runSandboxScript } from "@/lib/engine/adapters/sandbox";
import { adaptNovelToProject } from "@/lib/agent/novelAdapter";
import { alignVideoToAudioDuration, probeAudioDuration } from "@/lib/engine/adapters/tts";
import { resolveLocalMediaPath } from "@/lib/engine/cache";
import type { ScriptNodeData } from "@/types/workflow";

const execFileAsync = promisify(execFile);

describe("v0.19 Detailed 5-15s Storyboard & Full-Dialogue Lip-Sync Pipeline", () => {
  it("generates detailed 5-15s storyboard shots containing scene, action, dialogue, sound design, camera notes, and lip-sync flags", async () => {
    const scriptData: ScriptNodeData = {
      label: "第一集剧本",
      nodeType: "script",
      status: "idle",
      progress: 0,
      genre: "都市动作悬疑微短剧",
      storyInput:
        "暴雨夜心怡酒店大堂，特战退役保镖周东飞挡在大小姐李清芳身前，直面嚣张少爷张达带人围堵，一场激烈对峙与反转一触即发。",
      shotCount: 4,
    };

    const res = await runSandboxScript(scriptData, []);
    const shots = res.shots ?? [];
    expect(shots.length).toBe(4);
    for (const s of shots) {
      expect(s.estimatedDurationSec).toBeGreaterThanOrEqual(5);
      expect(s.estimatedDurationSec).toBeLessThanOrEqual(15);
      expect(s.sceneSetting && s.sceneSetting.length > 6).toBe(true);
      expect(s.characterAction && s.characterAction.length > 6).toBe(true);
      expect(s.soundDesign && s.soundDesign.length > 4).toBe(true);
      expect(s.cameraNotes && s.cameraNotes.length > 4).toBe(true);
      expect(s.dialogue.length > 6).toBe(true);
      expect(s.needsLipSync).toBe(true);
    }
  });

  it("wires a LipSync (comfy-latentsync) node onto EVERY speaking shot in adapted novel episodes (not just S1)", async () => {
    const res = await adaptNovelToProject({
      title: "雨夜暗局测试",
      novelText:
        "第一章 雨夜心怡酒店\n暴雨如注，心怡酒店大堂灯光晃动。周东飞缓步挡在李清芳身前冷声道：“大小姐，退后一步，这里交给我。”李清芳微蹙眉头说道：“张达带了这么多人来，你一个人顶得住吗？”张达冷笑道：“周东飞，今天你别想走出这扇门！”周东飞抬手护住身侧，眼神锐利如刀。",
      genre: "都市动作微短剧",
      targetEpisodeDurationSec: 45,
      episodeCount: 1,
      shotsPerEpisode: 4,
      aspectRatio: "9:16",
      enableLipSync: true,
      enableUpscale: false,
    });

    const ep = res.project.episodes?.[0];
    expect(ep).toBeDefined();
    const scriptNode = ep!.nodes.find((n) => n.type === "script");
    const i2vNodes = ep!.nodes.filter((n) => n.type === "i2v");
    const lipNodes = ep!.nodes.filter((n) => n.type === "lipsync");

    expect(i2vNodes.length).toBe(4);
    // ALL 4 speaking shots must have their own LipSync node wired to both I2V video + TTS audio!
    expect(lipNodes.length).toBe(4);
    for (const ln of lipNodes) {
      expect(ln.data.nodeType === "lipsync" && ln.data.model).toBe("comfy-latentsync");
      const inVid = ep!.edges.some((e) => e.target === ln.id && e.targetHandle === "in_video");
      const inAud = ep!.edges.some((e) => e.target === ln.id && e.targetHandle === "in_audio");
      expect(inVid).toBe(true);
      expect(inAud).toBe(true);
    }

    // Script node carries editable 5-15s detailed storyboardShots
    const sbShots =
      scriptNode?.data.nodeType === "script" ? scriptNode.data.storyboardShots ?? [] : [];
    expect(sbShots.length).toBe(4);
    for (const s of sbShots) {
      expect(s.estimatedDurationSec).toBeGreaterThanOrEqual(5);
      expect(s.estimatedDurationSec).toBeLessThanOrEqual(15);
    }
  });

  it("seamlessly extends and aligns a short 2.2s GPU clip to a 6.0s speech track at 25fps for full-duration Lip-Sync", async () => {
    const genDir = path.join(process.cwd(), "public", "generated");
    await fs.mkdir(genDir, { recursive: true });
    const shortVid = path.join(genDir, "_v019_short.mp4");
    const longAud = path.join(genDir, "_v019_speech.wav");

    await Promise.all([
      execFileAsync("ffmpeg", [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=#1e293b:s=540x960:r=24:d=2.2",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        shortVid,
      ]),
      execFileAsync("ffmpeg", [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=220:duration=6.0",
        "-ar",
        "24000",
        "-ac",
        "1",
        longAud,
      ]),
    ]);

    try {
      const aligned = await alignVideoToAudioDuration({
        videoUrl: "/api/media/_v019_short.mp4",
        audioUrl: "/api/media/_v019_speech.wav",
        targetFps: 25,
        contentHash: "v019align6sec",
      });

      expect(aligned.durationSec).toBeGreaterThanOrEqual(6.0);
      const outPath = resolveLocalMediaPath(aligned.videoUrl);
      expect(outPath).toBeTruthy();
      const probed = await probeAudioDuration(outPath!, 0);
      expect(probed).toBeGreaterThanOrEqual(5.9);
      await fs.unlink(outPath!).catch(() => {});
    } finally {
      await fs.unlink(shortVid).catch(() => {});
      await fs.unlink(longAud).catch(() => {});
    }
  });
});
