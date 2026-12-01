import fs from "fs/promises";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import type { TimelineClip } from "@/types/workflow";
import { resolveLocalMediaPath } from "@/lib/engine/cache";
import {
  resolveColorGradePreset,
  resolveFfmpegColorFilter,
  type ColorGradePresetId,
} from "./colorGrading";
import {
  buildAudioBridgeFilterGraph,
  computeAudioBridgeTimings,
  renderHierarchicalInfiniteMp4,
} from "./sceneBlockRenderer";

export type { ColorGradePresetId };

const execFileAsync = promisify(execFile);

export type ExportTransition =
  | "cut"
  | "fade"
  | "dissolve"
  | "smoothleft"
  | "smoothright"
  | "fadeblack"
  | "fadewhite";
export type SubtitleStyle = "douyin_safe" | "classic";

async function probeFileDuration(
  filePath: string,
  fallbackSec: number
): Promise<number> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { timeout: 8000, windowsHide: true }
    );
    const parsed = parseFloat(stdout.trim());
    if (Number.isFinite(parsed) && parsed > 0.25) {
      return Number(parsed.toFixed(2));
    }
  } catch {
    // fallback
  }
  return fallbackSec;
}

async function hasAudioStream(filePath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "a",
        "-show_entries",
        "stream=index",
        "-of",
        "csv=p=0",
        filePath,
      ],
      { timeout: 6000, windowsHide: true }
    );
    return stdout.trim().length > 0;
  } catch {
    return true;
  }
}

function formatAssTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

export function buildAssSubtitles(
  clips: TimelineClip[],
  opts?: {
    subtitleStyle?: SubtitleStyle;
    aspectRatio?: "9:16" | "16:9";
    leadOffsetSec?: number;
    overlapSec?: number;
    segmentDurations?: number[];
  }
): string {
  const styleMode = opts?.subtitleStyle ?? "douyin_safe";
  const isWide = opts?.aspectRatio === "16:9";
  const playResX = isWide ? 960 : 540;
  const playResY = isWide ? 540 : 960;
  const fontSize = isWide ? 24 : styleMode === "douyin_safe" ? 28 : 25;
  // MarginV=175 clears Douyin/Hongguo bottom caption + progress bar safe zone on 540x960;
  // 16:9 landscape uses clean cinema lower-third margin.
  const marginV = isWide ? 36 : styleMode === "douyin_safe" ? 175 : 82;
  const marginL = isWide ? 40 : 28;
  const marginR = isWide ? 40 : styleMode === "douyin_safe" ? 68 : 28;
  const outline = styleMode === "douyin_safe" && !isWide ? 3 : 2;

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${playResX}
PlayResY: ${playResY}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: DramaSub,Microsoft YaHei,${fontSize},&H00FFFFFF,&H0000FFFF,&H0012121A,&H96000000,-1,0,0,0,100,100,0,0,3,${outline},0,2,${marginL},${marginR},${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const overlap = Math.max(0, opts?.overlapSec ?? 0);
  let cursor = Math.max(0, opts?.leadOffsetSec ?? 0);
  const lines: string[] = [];
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const start = cursor;
    const dur = Math.max(0.5, opts?.segmentDurations?.[i] ?? clip.durationSec);
    const end = start + dur;
    if (clip.dialogue && clip.dialogue.trim()) {
      const clean = clip.dialogue.replace(/\r?\n/g, "\\N").trim();
      lines.push(
        `Dialogue: 0,${formatAssTime(start)},${formatAssTime(end)},DramaSub,,0,0,0,,${clean}`
      );
    }
    cursor = Math.max(0, end - (i < clips.length - 1 ? overlap : 0));
  }

  return `${header}${lines.join("\n")}\n`;
}

function escapeFfmpegFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'");
}

async function generateCardClip(params: {
  outputPath: string;
  durationSec: number;
  bgHex: string;
  width?: number;
  height?: number;
}): Promise<string> {
  const w = params.width ?? 540;
  const h = params.height ?? 960;
  await execFileAsync(
    "ffmpeg",
    [
      "-y",
      "-f",
      "lavfi",
      "-i",
      `color=c=${params.bgHex}:s=${w}x${h}:r=24:d=${params.durationSec}`,
      "-f",
      "lavfi",
      "-i",
      `anullsrc=r=44100:cl=stereo`,
      "-t",
      String(params.durationSec),
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-shortest",
      params.outputPath,
    ],
    { timeout: 15_000, windowsHide: true }
  );
  return params.outputPath;
}

export async function renderTimelineToMp4(params: {
  projectTitle: string;
  clips: TimelineClip[];
  aspectRatio?: "9:16" | "16:9";
  colorGrade?: ColorGradePresetId;
  directorStyleId?: string;
  burnSubtitles?: boolean;
  subtitleStyle?: SubtitleStyle;
  mixBgm?: boolean;
  customBgmUrl?: string;
  transition?: ExportTransition;
  enableSfx?: boolean;
  enableAudioBridge?: boolean;
  useHierarchicalBlocks?: boolean;
  includeTitleCard?: boolean;
  includeOutroCard?: boolean;
}): Promise<{
  fileUrl: string;
  totalDurationSec: number;
  clipCount: number;
  aspectRatio: "9:16" | "16:9";
  colorGradeApplied: ColorGradePresetId;
  colorGradeLabel: string;
  subtitlesBurned: boolean;
  subtitleStyle: SubtitleStyle;
  bgmMixed: boolean;
  sfxMixed: boolean;
  transition: ExportTransition;
  cardsAdded: { title: boolean; outro: boolean };
  blockCount?: number;
  cachedBlocks?: number;
  renderedBlocks?: number;
  audioBridgeApplied?: boolean;
}> {
  if (params.clips.length === 0) {
    throw new Error("时间线中没有可合成的已生成视频片段，请先运行工作流");
  }

  // Automatically route long/multi-block timelines through Hierarchical Scene-Block Export (-c copy concat)
  const distinctBlocks = new Set(
    params.clips.map((c) => c.sceneBlockId).filter(Boolean)
  );
  const shouldUseHierarchical =
    params.useHierarchicalBlocks === true ||
    (params.useHierarchicalBlocks !== false &&
      (params.clips.length > 10 || distinctBlocks.size >= 2) &&
      !params.includeTitleCard &&
      !params.includeOutroCard);

  if (shouldUseHierarchical) {
    return renderHierarchicalInfiniteMp4({
      projectTitle: params.projectTitle,
      clips: params.clips,
      aspectRatio: params.aspectRatio,
      colorGrade: params.colorGrade,
      directorStyleId: params.directorStyleId,
      burnSubtitles: params.burnSubtitles,
      subtitleStyle: params.subtitleStyle,
      mixBgm: params.mixBgm,
      customBgmUrl: params.customBgmUrl,
      transition: params.transition,
      enableSfx: params.enableSfx,
      enableAudioBridge: params.enableAudioBridge,
      buildAssSubtitlesFn: buildAssSubtitles,
    });
  }

  const aspectRatio: "9:16" | "16:9" =
    params.aspectRatio === "16:9" ? "16:9" : "9:16";
  const outW = aspectRatio === "16:9" ? 960 : 540;
  const outH = aspectRatio === "16:9" ? 540 : 960;
  const resolvedGrade = resolveColorGradePreset(
    params.colorGrade ?? "director_auto",
    params.directorStyleId
  );
  const colorFilter = resolveFfmpegColorFilter(
    params.colorGrade ?? "director_auto",
    params.directorStyleId
  );

  const publicDir = path.join(process.cwd(), "public");
  const exportsDir = path.join(publicDir, "generated", "exports");
  await fs.mkdir(exportsDir, { recursive: true });

  const stamp = Date.now();
  const safeName =
    params.projectTitle.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 32) ||
    "dramaflow";
  const outputFile = `${safeName}_${stamp}.mp4`;
  const outputPath = path.join(exportsDir, outputFile);

  const segmentPaths: string[] = [];
  const segmentAudioPaths: Array<string | null> = [];
  const segmentHasOwnAudio: boolean[] = [];
  const segmentDurations: number[] = [];
  const clipActualDurations: number[] = [];
  const tempFiles: string[] = [];

  const titleAdded = Boolean(params.includeTitleCard);
  const outroAdded = Boolean(params.includeOutroCard);
  const cardDuration = 1.2;

  if (titleAdded) {
    const titlePath = path.join(exportsDir, `${safeName}_${stamp}_intro.mp4`);
    await generateCardClip({
      outputPath: titlePath,
      durationSec: cardDuration,
      bgHex: "0x0B0F1A",
      width: outW,
      height: outH,
    });
    segmentPaths.push(titlePath);
    segmentAudioPaths.push(null);
    segmentHasOwnAudio.push(true);
    segmentDurations.push(cardDuration);
    tempFiles.push(titlePath);
  }

  for (const clip of params.clips) {
    const fullPath = resolveLocalMediaPath(clip.videoUrl);
    if (!fullPath) {
      throw new Error(`片段 ${clip.title} 的视频地址不在本地生成目录中`);
    }
    await fs.access(fullPath);

    // Explicitly prefer the real generated TTS speech track (`clip.audioUrl`) if present on disk
    let clipAudioPath: string | null = null;
    if (clip.audioUrl) {
      const candidateAudio = resolveLocalMediaPath(clip.audioUrl);
      if (candidateAudio) {
        try {
          await fs.access(candidateAudio);
          clipAudioPath = candidateAudio;
        } catch {
          clipAudioPath = null;
        }
      }
    }

    // Probe REAL media durations so xfade offsets are mathematically exact and speech is never clipped!
    const [realVidDur, realAudDur, ownAudio] = await Promise.all([
      probeFileDuration(fullPath, Math.max(1.5, clip.durationSec || 4.0)),
      clipAudioPath ? probeFileDuration(clipAudioPath, 0) : Promise.resolve(0),
      clipAudioPath ? Promise.resolve(true) : hasAudioStream(fullPath),
    ]);
    const exactDur = Number(
      Math.max(1.4, realVidDur, realAudDur > 0 ? realAudDur + 0.18 : 0).toFixed(2)
    );

    segmentPaths.push(fullPath);
    segmentAudioPaths.push(clipAudioPath);
    segmentHasOwnAudio.push(ownAudio);
    segmentDurations.push(exactDur);
    clipActualDurations.push(exactDur);
  }

  if (outroAdded) {
    const outroPath = path.join(exportsDir, `${safeName}_${stamp}_outro.mp4`);
    await generateCardClip({
      outputPath: outroPath,
      durationSec: cardDuration,
      bgHex: "0x120B1E",
      width: outW,
      height: outH,
    });
    segmentPaths.push(outroPath);
    segmentAudioPaths.push(null);
    segmentHasOwnAudio.push(true);
    segmentDurations.push(cardDuration);
    tempFiles.push(outroPath);
  }

  const requestedTransition: ExportTransition = params.transition ?? "fade";
  const enableAudioBridge = params.enableAudioBridge !== false;
  const hasExplicitAudioBridge =
    enableAudioBridge &&
    params.clips.some((c) => c.audioBridge && c.audioBridge !== "none");
  const minDur = Math.min(...segmentDurations);
  const canUseXfade =
    requestedTransition !== "cut" && segmentPaths.length >= 2 && minDur >= 1.2;
  // Silky cinema dissolve duration (0.55s–0.65s) clamped safely below half of the shortest clip
  const baseTransitionDur =
    requestedTransition === "smoothleft" || requestedTransition === "smoothright"
      ? 0.55
      : requestedTransition === "fadewhite"
        ? 0.5
        : 0.6;
  const xfadeDur = Number(
    Math.min(baseTransitionDur, Math.max(0.28, minDur * 0.35)).toFixed(2)
  );
  const effectiveTransition: ExportTransition = canUseXfade
    ? requestedTransition
    : "cut";

  const rawTotalSec = segmentDurations.reduce((a, b) => a + b, 0);
  const totalDurationSec = Number(
    Math.max(
      0.5,
      canUseXfade
        ? rawTotalSec - xfadeDur * (segmentPaths.length - 1)
        : rawTotalSec
    ).toFixed(1)
  );

  const inputs: string[] = ["-y"];
  const filterSegments: string[] = [];
  let nextInputIdx = 0;

  segmentPaths.forEach((p, idx) => {
    const segDur = segmentDurations[idx];
    const fadeOutStart = Math.max(0.05, segDur - 0.08).toFixed(2);
    const vidIdx = nextInputIdx++;
    inputs.push("-i", p);
    // Normalize resolution/fps/timebase AND clone-pad end if speech is slightly longer than video so xfade never drifts!
    filterSegments.push(
      `[${vidIdx}:v]scale=${outW}:${outH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2,fps=24,tpad=stop_mode=clone:stop_duration=4,trim=0:${segDur.toFixed(2)},setsar=1,settb=AVTB,setpts=PTS-STARTPTS[v${idx}]`
    );

    const extAudioPath = segmentAudioPaths[idx];
    if (extAudioPath) {
      const audIdx = nextInputIdx++;
      inputs.push("-i", extAudioPath);
      filterSegments.push(
        `[${audIdx}:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=${segDur.toFixed(2)},atrim=0:${segDur.toFixed(2)},afade=t=in:st=0:d=0.05,afade=t=out:st=${fadeOutStart}:d=0.07,asetpts=PTS-STARTPTS[a${idx}]`
      );
    } else if (segmentHasOwnAudio[idx]) {
      filterSegments.push(
        `[${vidIdx}:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=${segDur.toFixed(2)},atrim=0:${segDur.toFixed(2)},afade=t=in:st=0:d=0.05,afade=t=out:st=${fadeOutStart}:d=0.07,asetpts=PTS-STARTPTS[a${idx}]`
      );
    } else {
      // Silent video fallback (e.g. ComfyUI I2V without connected TTS)
      const nullAudIdx = nextInputIdx++;
      inputs.push("-f", "lavfi", "-t", segDur.toFixed(2), "-i", "anullsrc=r=44100:cl=stereo");
      filterSegments.push(
        `[${nullAudIdx}:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:${segDur.toFixed(2)},asetpts=PTS-STARTPTS[a${idx}]`
      );
    }
  });

  // Optional BGM & SFX inputs
  const bgmMixed = Boolean(params.mixBgm);
  const sfxMixed = Boolean(params.enableSfx);
  let bgmInputIdx = -1;
  let sfxInputIdx = -1;

  if (bgmMixed) {
    bgmInputIdx = nextInputIdx++;
    const customBgmPath = resolveLocalMediaPath(params.customBgmUrl);
    let useCustomBgm = false;
    if (customBgmPath) {
      try {
        await fs.access(customBgmPath);
        useCustomBgm = true;
      } catch {
        useCustomBgm = false;
      }
    }
    if (useCustomBgm && customBgmPath) {
      inputs.push("-stream_loop", "-1", "-i", customBgmPath);
    } else {
      // Subtle warm atmospheric pad (very low amplitude, strictly supporting dialogue)
      inputs.push(
        "-f",
        "lavfi",
        "-t",
        String(totalDurationSec + 0.8),
        "-i",
        `aevalsrc=0.03*sin(2*PI*110*t)+0.02*sin(2*PI*165*t)+0.015*sin(2*PI*220*t):s=44100:c=stereo`
      );
    }
  }

  if (sfxMixed) {
    sfxInputIdx = nextInputIdx++;
    inputs.push(
      "-f",
      "lavfi",
      "-t",
      String(totalDurationSec + 0.8),
      "-i",
      `aevalsrc=0.08*sin(2*PI*75*t)*sin(PI*t/3.5)*sin(PI*t/3.5)*sin(PI*t/3.5)*sin(PI*t/3.5):s=44100:c=stereo`
    );
  }

  const buildChain = (useXfade: boolean): { videoGraph: string; audioGraph: string } => {
    const audioLabels = segmentPaths.map((_, i) => `[a${i}]`);
    const computeBridgeGraph = (overlap: number) => {
      // Align bridge timings against actual clips (offset by optional title card)
      const lead = titleAdded ? cardDuration : 0;
      const paddedClips: TimelineClip[] = [
        ...(titleAdded
          ? [
              {
                id: "__title__",
                nodeId: "__title__",
                shotIndex: 0,
                title: "",
                videoUrl: "",
                durationSec: cardDuration,
                isWinner: true,
                audioBridge: "none" as const,
              },
            ]
          : []),
        ...params.clips,
        ...(outroAdded
          ? [
              {
                id: "__outro__",
                nodeId: "__outro__",
                shotIndex: 999,
                title: "",
                videoUrl: "",
                durationSec: cardDuration,
                isWinner: true,
                audioBridge: "none" as const,
              },
            ]
          : []),
      ];
      void lead;
      const timings = computeAudioBridgeTimings({
        clips: paddedClips,
        segmentDurations,
        overlapSec: overlap,
        enableAudioBridge: true,
      });
      return buildAudioBridgeFilterGraph({
        audioLabels,
        timings,
        totalDurationSec,
        segmentDurations,
      }).filter;
    };

    if (!useXfade || segmentPaths.length === 1) {
      if (hasExplicitAudioBridge && segmentPaths.length >= 2) {
        const vRefs = segmentPaths.map((_, i) => `[v${i}]`).join("");
        return {
          videoGraph: `${vRefs}concat=n=${segmentPaths.length}:v=1:a=0[catv_raw]`,
          audioGraph: computeBridgeGraph(0),
        };
      }
      const refs = segmentPaths.map((_, i) => `[v${i}][a${i}]`).join("");
      return {
        videoGraph: `${refs}concat=n=${segmentPaths.length}:v=1:a=1[catv_raw][cat_a]`,
        audioGraph: "",
      };
    }

    const vChains: string[] = [];
    const aChains: string[] = [];
    let currentV = "[v0]";
    let currentA = "[a0]";
    let offset = segmentDurations[0] - xfadeDur;

    for (let i = 1; i < segmentPaths.length; i++) {
      const isLast = i === segmentPaths.length - 1;
      const outV = isLast ? "[catv_raw]" : `[xv${i}]`;
      const outA = isLast ? "[cat_a]" : `[xa${i}]`;
      vChains.push(
        `${currentV}[v${i}]xfade=transition=${effectiveTransition}:duration=${xfadeDur}:offset=${Math.max(0.2, offset).toFixed(3)}${outV}`
      );
      if (!hasExplicitAudioBridge) {
        aChains.push(
          `${currentA}[a${i}]acrossfade=d=${xfadeDur}:c1=qsin:c2=qsin${outA}`
        );
      }
      currentV = outV;
      currentA = outA;
      offset += segmentDurations[i] - xfadeDur;
    }

    return {
      videoGraph: vChains.join(";"),
      audioGraph: hasExplicitAudioBridge
        ? computeBridgeGraph(xfadeDur)
        : aChains.join(";"),
    };
  };

  const buildAudioMix = (): string => {
    const outFadeStart = Math.max(0.1, totalDurationSec - 0.35).toFixed(2);
    const mixInputs = ["[voice_boost]"];
    const weights = ["1.35"];
    if (bgmMixed && bgmInputIdx >= 0) {
      mixInputs.push(`[${bgmInputIdx}:a]`);
      weights.push("0.08");
    }
    if (sfxMixed && sfxInputIdx >= 0) {
      mixInputs.push(`[${sfxInputIdx}:a]`);
      weights.push("0.10");
    }
    if (mixInputs.length === 1) {
      return `;[cat_a]volume=1.25,afade=t=out:st=${outFadeStart}:d=0.35[outa]`;
    }
    return `;[cat_a]volume=1.35[voice_boost];${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:weights=${weights.join(" ")}:normalize=0,afade=t=out:st=${outFadeStart}:d=0.35[outa]`;
  };

  const subtitleStyle: SubtitleStyle = params.subtitleStyle ?? "douyin_safe";
  const hasAnyDialogue =
    params.burnSubtitles !== false &&
    params.clips.some((c) => Boolean(c.dialogue?.trim()));

  const assPath = path.join(exportsDir, `${safeName}_${stamp}.ass`);
  if (hasAnyDialogue) {
    await fs.writeFile(
      assPath,
      buildAssSubtitles(params.clips, {
        subtitleStyle,
        aspectRatio,
        leadOffsetSec: titleAdded ? cardDuration : 0,
        overlapSec: canUseXfade ? xfadeDur : 0,
        segmentDurations: clipActualDurations,
      }),
      "utf-8"
    );
  }

  const runEncode = async (
    useXfade: boolean,
    withSubs: boolean,
    withGrade: boolean
  ) => {
    const chain = buildChain(useXfade);
    const parts = [filterSegments.join(";"), chain.videoGraph];
    if (chain.audioGraph) parts.push(chain.audioGraph);

    // Apply subtle director cinema color grading BEFORE fades & hard subtitles so text stays crisp white
    const videoFadeOutStart = Math.max(0.2, totalDurationSec - 0.4).toFixed(2);
    const gradePrefix = withGrade && colorFilter ? `${colorFilter},` : "";
    parts.push(
      `[catv_raw]${gradePrefix}fade=t=in:st=0:d=0.25,fade=t=out:st=${videoFadeOutStart}:d=0.40[catv]`
    );

    if (withSubs) {
      parts.push(`[catv]ass='${escapeFfmpegFilterPath(assPath)}'[outv]`);
    } else {
      parts.push(`[catv]null[outv]`);
    }
    const filterComplex = `${parts.join(";")}${buildAudioMix()}`;

    await execFileAsync(
      "ffmpeg",
      [
        ...inputs,
        "-filter_complex",
        filterComplex,
        "-map",
        "[outv]",
        "-map",
        "[outa]",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        outputPath,
      ],
      { timeout: 60_000, windowsHide: true }
    );
  };

  let subtitlesBurned = false;
  let finalTransition: ExportTransition = effectiveTransition;
  let colorGradeApplied: ColorGradePresetId =
    colorFilter && resolvedGrade ? resolvedGrade.id : "none";

  try {
    if (hasAnyDialogue) {
      try {
        await runEncode(canUseXfade, true, Boolean(colorFilter));
        subtitlesBurned = true;
      } catch {
        // Fallback 1: retry with concat + subtitles + grade if xfade had frame mismatch
        if (canUseXfade) {
          finalTransition = "cut";
          try {
            await runEncode(false, true, Boolean(colorFilter));
            subtitlesBurned = true;
          } catch {
            try {
              colorGradeApplied = "none";
              await runEncode(false, true, false);
              subtitlesBurned = true;
            } catch {
              await runEncode(false, false, false);
            }
          }
        } else {
          try {
            colorGradeApplied = "none";
            await runEncode(false, true, false);
            subtitlesBurned = true;
          } catch {
            await runEncode(false, false, false);
          }
        }
      }
    } else {
      try {
        await runEncode(canUseXfade, false, Boolean(colorFilter));
      } catch {
        finalTransition = "cut";
        try {
          await runEncode(false, false, Boolean(colorFilter));
        } catch {
          colorGradeApplied = "none";
          await runEncode(false, false, false);
        }
      }
    }
  } finally {
    for (const tf of tempFiles) {
      await fs.unlink(tf).catch(() => {});
    }
  }

  return {
    fileUrl: `/api/media/exports/${encodeURIComponent(outputFile)}`,
    totalDurationSec,
    clipCount: params.clips.length,
    aspectRatio,
    colorGradeApplied,
    colorGradeLabel:
      colorGradeApplied === "none" || !resolvedGrade
        ? "原片直出"
        : resolvedGrade.label.replace(/^调色：/, ""),
    subtitlesBurned,
    subtitleStyle,
    bgmMixed,
    sfxMixed,
    transition: finalTransition,
    cardsAdded: { title: titleAdded, outro: outroAdded },
    blockCount: 1,
    cachedBlocks: 0,
    renderedBlocks: 1,
    audioBridgeApplied: hasExplicitAudioBridge,
  };
}
