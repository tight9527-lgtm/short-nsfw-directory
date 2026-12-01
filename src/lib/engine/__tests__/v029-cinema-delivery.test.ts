import { describe, it, expect, afterAll } from "vitest";
import fs from "fs/promises";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { DIRECTOR_STYLE_PRESETS } from "@/lib/directors/presets";
import {
  COLOR_GRADE_PRESETS,
  DIRECTOR_TO_GRADE,
  resolveColorGradePreset,
  resolveFfmpegColorFilter,
} from "@/lib/export/colorGrading";
import {
  buildAssSubtitles,
  renderTimelineToMp4,
} from "@/lib/export/ffmpeg";
import {
  exportProjectBibleToMarkdown,
  exportTimelineToSrt,
} from "@/lib/export/storyboard";
import type { TimelineClip } from "@/types/workflow";

const execFileAsync = promisify(execFile);

async function probeDimensions(filePath: string): Promise<{ width: number; height: number }> {
  const { stdout } = await execFileAsync(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height",
      "-of",
      "csv=p=0:s=x",
      filePath,
    ],
    { timeout: 10_000, windowsHide: true }
  );
  const [w, h] = stdout.trim().split("x").map((v) => Number(v));
  return { width: w, height: h };
}

describe("v0.29 cinema delivery: 23-director color grading, 16:9/9:16 export, SRT & Bible MD", () => {
  const createdFiles: string[] = [];

  afterAll(async () => {
    for (const f of createdFiles) {
      await fs.unlink(f).catch(() => {});
    }
  });

  it("maps every one of the 23 Master Directors to a valid non-empty FFmpeg color filter", () => {
    expect(DIRECTOR_STYLE_PRESETS.length).toBe(23);
    expect(COLOR_GRADE_PRESETS.length).toBeGreaterThanOrEqual(11);

    for (const director of DIRECTOR_STYLE_PRESETS) {
      const mappedId = DIRECTOR_TO_GRADE[director.id];
      expect(mappedId, `Director ${director.id} should be mapped`).toBeTruthy();

      const preset = resolveColorGradePreset("director_auto", director.id);
      expect(preset).not.toBeNull();
      expect(preset!.id).toBe(mappedId);

      const filter = resolveFfmpegColorFilter("director_auto", director.id);
      expect(filter.length).toBeGreaterThan(5);
      // Ensure filter only uses safe built-in FFmpeg video filters
      expect(filter).toMatch(/^(eq|colorbalance|vignette|noise|hue)/);
    }

    expect(resolveFfmpegColorFilter("none", "wong_kar_wai")).toBe("");
    expect(resolveFfmpegColorFilter("director_auto", undefined)).toBe("");
  });

  it("builds adaptive ASS subtitles for 16:9 landscape and 9:16 vertical", () => {
    const sampleClips: TimelineClip[] = [
      {
        id: "c1",
        nodeId: "n1",
        title: "镜1",
        shotIndex: 1,
        videoUrl: "/api/media/fake1.mp4",
        durationSec: 2.5,
        dialogue: "雨夜霓虹下的最后一次抉择",
        isWinner: true,
      },
    ];

    const wideAss = buildAssSubtitles(sampleClips, { aspectRatio: "16:9" });
    expect(wideAss).toContain("PlayResX: 960");
    expect(wideAss).toContain("PlayResY: 540");

    const verticalAss = buildAssSubtitles(sampleClips, {
      aspectRatio: "9:16",
      subtitleStyle: "douyin_safe",
    });
    expect(verticalAss).toContain("PlayResX: 540");
    expect(verticalAss).toContain("PlayResY: 960");
  });

  it("renders real FFmpeg MP4 in 16:9 (960x540) and 9:16 (540x960) with director color grading", async () => {
    const generatedDir = path.join(process.cwd(), "public", "generated");
    await fs.mkdir(generatedDir, { recursive: true });
    const stamp = Date.now();
    const srcWideName = `test_v029_src_wide_${stamp}.mp4`;
    const srcWidePath = path.join(generatedDir, srcWideName);
    createdFiles.push(srcWidePath);

    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=640x360:rate=24:duration=1.6",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=44100:cl=stereo",
        "-t",
        "1.6",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-shortest",
        srcWidePath,
      ],
      { timeout: 15_000, windowsHide: true }
    );

    const clips: TimelineClip[] = [
      {
        id: "clip_1",
        nodeId: "i2v_1",
        title: "雨夜开场",
        shotIndex: 1,
        videoUrl: `/api/media/${srcWideName}`,
        durationSec: 1.6,
        dialogue: "如果记忆也是一个罐头。",
        isWinner: true,
      },
    ];

    const wideRes = await renderTimelineToMp4({
      projectTitle: "v029_wide_test",
      clips,
      aspectRatio: "16:9",
      colorGrade: "director_auto",
      directorStyleId: "wong_kar_wai",
      burnSubtitles: true,
      transition: "cut",
      mixBgm: false,
      enableSfx: false,
    });
    expect(wideRes.aspectRatio).toBe("16:9");
    expect(wideRes.colorGradeApplied).toBe("wkw_emerald");
    const wideFileName = decodeURIComponent(wideRes.fileUrl.split("/").pop()!);
    const wideDiskPath = path.join(generatedDir, "exports", wideFileName);
    createdFiles.push(wideDiskPath);
    createdFiles.push(wideDiskPath.replace(/\.mp4$/, ".ass"));
    const wideDims = await probeDimensions(wideDiskPath);
    expect(wideDims).toEqual({ width: 960, height: 540 });

    const vertRes = await renderTimelineToMp4({
      projectTitle: "v029_vert_test",
      clips,
      aspectRatio: "9:16",
      colorGrade: "director_auto",
      directorStyleId: "bi_gan",
      burnSubtitles: false,
      transition: "cut",
      mixBgm: false,
      enableSfx: false,
    });
    expect(vertRes.aspectRatio).toBe("9:16");
    expect(vertRes.colorGradeApplied).toBe("bigan_humid");
    const vertFileName = decodeURIComponent(vertRes.fileUrl.split("/").pop()!);
    const vertDiskPath = path.join(generatedDir, "exports", vertFileName);
    createdFiles.push(vertDiskPath);
    const vertDims = await probeDimensions(vertDiskPath);
    expect(vertDims).toEqual({ width: 540, height: 960 });
  }, 30_000);

  it("exports valid sequential SRT subtitles and 3-in-1 Project Bible Markdown", () => {
    const srt = exportTimelineToSrt([
      {
        id: "c1",
        nodeId: "n1",
        title: "镜1",
        shotIndex: 1,
        videoUrl: "/api/media/a.mp4",
        durationSec: 2.5,
        dialogue: "第一句台词",
        isWinner: true,
      },
      {
        id: "c2",
        nodeId: "n2",
        title: "镜2",
        shotIndex: 2,
        videoUrl: "/api/media/b.mp4",
        durationSec: 3.0,
        dialogue: "",
        isWinner: true,
      },
      {
        id: "c3",
        nodeId: "n3",
        title: "镜3",
        shotIndex: 3,
        videoUrl: "/api/media/c.mp4",
        durationSec: 2.0,
        dialogue: "第二句对白",
        isWinner: true,
      },
    ]);

    expect(srt).toContain("1\r\n00:00:00,000 --> 00:00:02,500\r\n第一句台词");
    expect(srt).toContain("2\r\n00:00:05,500 --> 00:00:07,500\r\n第二句对白");

    const md = exportProjectBibleToMarkdown({
      projectName: "凯里雨夜测试剧",
      description: "南方湿雾乡村悬疑短片",
      worldContext: {
        era: "2000年代初黔东南县城",
        atmosphere: "湿润雨雾与老旧砖房",
        visualStyle: "胶片颗粒长镜头",
        colorPalette: "青苔绿与暖白炽灯",
        narrativeTone: "克制诗意",
        dialogueStyle: "含蓄方言感",
        soundscape: "雨滴与远处火车汽笛",
        directorStyleId: "bi_gan",
        directorStyleName: "毕赣",
      },
      characters: [
        {
          id: "char_1",
          name: "陈升",
          alias: "陈升",
          role: "诊所医生",
          appearance: "四十岁清瘦面容，微湿短发",
          outfit: "旧军绿色外套",
          styleTags: "35mm film grain",
          loraName: "chensheng_v1.safetensors",
          voiceId: "cosy_male_deep",
          accentColor: "#14B8A6",
          referenceImages: [],
          syntheticOnly: true,
        },
      ],
      scenes: [
        {
          id: "sc_1",
          name: "雨夜老车站",
          alias: "雨夜老车站",
          environment: "剥落绿漆的县城候车室",
          lighting: "一盏忽明忽暗的旧日光灯",
          cameraNotes: "缓慢跟拍长镜头",
          styleTags: "misty atmosphere",
          accentColor: "#06B6D4",
        },
      ],
      shots: [
        {
          id: "sh_1",
          shotIndex: 1,
          title: "候车室长镜头",
          shotSize: "中景",
          visualPrompt: "雨夜老车站，@陈升 提着旧布包缓步走过长椅",
          dialogue: "这趟车，还要等多久。",
          cameraMove: "推镜",
          emotion: "低语",
          estimatedDurationSec: 6,
          characterAliases: ["陈升"],
          sceneAlias: "雨夜老车站",
        },
      ],
    });

    expect(md).toContain("# 《凯里雨夜测试剧》· 全剧三合一制片圣经与拍摄手册");
    expect(md).toContain("毕赣");
    expect(md).toContain("### @陈升 · 陈升（诊所医生）");
    expect(md).toContain("### #雨夜老车站 · 雨夜老车站");
    expect(md).toContain("候车室长镜头");
  });
});
