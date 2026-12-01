import fs from "fs/promises";
import path from "path";
import { createHash } from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";
import type { TimelineClip } from "@/types/workflow";
import { resolveLocalMediaPath } from "@/lib/engine/cache";
import {
  resolveColorGradePreset,
  resolveFfmpegColorFilter,
  type ColorGradePresetId,
} from "./colorGrading";

const execFileAsync = promisify(execFile);

export interface SceneBlockClipGroup {
  blockId: string;
  clips: TimelineClip[];
}

export interface AudioBridgeTimingEntry {
  clipIndex: number;
  bridgeType: "none" | "j_cut" | "l_cut";
  videoStartSec: number;
  audioDelayMs: number;
  audioTrimEndSec?: number;
}

/**
 * Groups an arbitrarily long timeline of clips into bounded Scene Blocks
 * (each at most `maxClipsPerBlock`, respecting `clip.sceneBlockId` boundaries)
 * so FFmpeg filter graphs stay O(1) memory and support infinite total runtime.
 */
export function groupClipsIntoSceneBlocks(
  clips: TimelineClip[],
  maxClipsPerBlock = 10
): SceneBlockClipGroup[] {
  if (clips.length === 0) return [];
  const cap = Math.max(2, maxClipsPerBlock);
  const groups: SceneBlockClipGroup[] = [];

  let currentId = clips[0].sceneBlockId || "__default__";
  let bucket: TimelineClip[] = [];
  let partCounter = 1;

  for (const clip of clips) {
    const cid = clip.sceneBlockId || "__default__";
    if (cid !== currentId || bucket.length >= cap) {
      if (bucket.length > 0) {
        const suffix = cid === currentId && bucket.length >= cap ? `_p${partCounter++}` : "";
        groups.push({
          blockId: `${currentId}${suffix}`,
          clips: bucket,
        });
      }
      if (cid !== currentId) {
        partCounter = 1;
        currentId = cid;
      }
      bucket = [clip];
    } else {
      bucket.push(clip);
    }
  }
  if (bucket.length > 0) {
    groups.push({
      blockId: partCounter > 1 ? `${currentId}_p${partCounter}` : currentId,
      clips: bucket,
    });
  }
  return groups;
}

/**
 * Computes sample-accurate J-Cut / L-Cut audio bridge offsets across sequential clips:
 * - `j_cut` on clip N: audio of clip N enters `bridgeSec` BEFORE the video cut point (`adelay` pulled forward)
 * - `l_cut` on clip N-1: audio of clip N-1 trails `bridgeSec` AFTER clip N starts (clip N dialogue yields gracefully)
 */
export function computeAudioBridgeTimings(params: {
  clips: TimelineClip[];
  segmentDurations: number[];
  overlapSec?: number;
  enableAudioBridge?: boolean;
}): AudioBridgeTimingEntry[] {
  const { clips, segmentDurations, overlapSec = 0, enableAudioBridge = true } = params;
  const entries: AudioBridgeTimingEntry[] = [];
  let cursor = 0;

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const segDur = segmentDurations[i] ?? Math.max(1, clip.durationSec || 5);
    const rawBridge = clip.audioBridge ?? "none";
    const bridgeSec =
      enableAudioBridge && rawBridge !== "none"
        ? Math.min(0.6, Math.max(0.18, clip.audioBridgeSec ?? 0.35))
        : 0;

    let audioStartSec = cursor;
    if (enableAudioBridge && i > 0 && rawBridge === "j_cut") {
      // Pull next clip's voice/audio slightly ahead of the visual cut
      audioStartSec = Math.max(0, cursor - bridgeSec);
    } else if (
      enableAudioBridge &&
      i > 0 &&
      clips[i - 1]?.audioBridge === "l_cut"
    ) {
      const prevBridge = Math.min(
        0.6,
        Math.max(0.18, clips[i - 1]?.audioBridgeSec ?? 0.35)
      );
      // Let previous clip's trailing line breathe 0.25s into the incoming reaction shot
      audioStartSec = cursor + Math.min(0.28, prevBridge * 0.75);
    }

    entries.push({
      clipIndex: i,
      bridgeType: enableAudioBridge ? rawBridge : "none",
      videoStartSec: Number(cursor.toFixed(3)),
      audioDelayMs: Math.max(0, Math.round(audioStartSec * 1000)),
    });

    cursor += segDur;
    if (overlapSec > 0 && i < clips.length - 1) {
      cursor = Math.max(0.2, cursor - overlapSec);
    }
  }

  return entries;
}

/**
 * Builds an FFmpeg stereo `amix` filter chain placing each clip's audio stream onto the
 * unified block timeline via `adelay` so J-Cut / L-Cut audio overlaps are smooth and lossless.
 */
export function buildAudioBridgeFilterGraph(params: {
  audioLabels: string[];
  timings: AudioBridgeTimingEntry[];
  totalDurationSec: number;
  segmentDurations: number[];
}): { filter: string; outLabel: string } {
  const { audioLabels, timings, totalDurationSec, segmentDurations } = params;
  if (audioLabels.length === 1) {
    return {
      filter: `${audioLabels[0]}apad=whole_dur=${totalDurationSec.toFixed(2)},atrim=0:${totalDurationSec.toFixed(2)}[cat_a]`,
      outLabel: "[cat_a]",
    };
  }

  const delayedParts: string[] = [];
  const mixInputs: string[] = [];
  audioLabels.forEach((lbl, idx) => {
    const t = timings[idx];
    const segDur = segmentDurations[idx] ?? 5;
    const delayMs = t?.audioDelayMs ?? 0;
    const fadeOutSt = Math.max(0.05, segDur - 0.08).toFixed(2);
    const outLbl = `[ba${idx}]`;
    delayedParts.push(
      `${lbl}afade=t=in:st=0:d=0.05,afade=t=out:st=${fadeOutSt}:d=0.07,adelay=${delayMs}|${delayMs}${outLbl}`
    );
    mixInputs.push(outLbl);
  });

  const filter = `${delayedParts.join(";")};${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=longest:normalize=0,apad=whole_dur=${totalDurationSec.toFixed(2)},atrim=0:${totalDurationSec.toFixed(2)}[cat_a]`;
  return { filter, outLabel: "[cat_a]" };
}

function escapeFfmpegConcatPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/'/g, "'\\''");
}

function escapeFfmpegFilterPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

async function probeDurationSafe(filePath: string, fallback: number): Promise<number> {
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
    if (Number.isFinite(parsed) && parsed > 0.25) return Number(parsed.toFixed(2));
  } catch {
    // fallback
  }
  return fallback;
}

async function hasAudioSafe(filePath: string): Promise<boolean> {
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

async function computeBlockCacheHash(params: {
  block: SceneBlockClipGroup;
  aspectRatio: "9:16" | "16:9";
  colorGrade: ColorGradePresetId;
  directorStyleId?: string;
  transition: string;
  burnSubtitles: boolean;
  subtitleStyle: string;
  enableAudioBridge: boolean;
}): Promise<string> {
  const clipFingerprints = await Promise.all(
    params.block.clips.map(async (c) => {
      const vp = resolveLocalMediaPath(c.videoUrl);
      const ap = resolveLocalMediaPath(c.audioUrl);
      let vStat = "";
      let aStat = "";
      if (vp) {
        const st = await fs.stat(vp).catch(() => null);
        vStat = st ? `${st.size}:${Math.round(st.mtimeMs)}` : "missing";
      }
      if (ap) {
        const st = await fs.stat(ap).catch(() => null);
        aStat = st ? `${st.size}:${Math.round(st.mtimeMs)}` : "missing";
      }
      return {
        v: c.videoUrl,
        vStat,
        a: c.audioUrl ?? "",
        aStat,
        d: c.dialogue ?? "",
        dur: c.durationSec,
        ab: c.audioBridge ?? "none",
        abs: c.audioBridgeSec ?? 0.35,
      };
    })
  );
  return createHash("sha256")
    .update(
      JSON.stringify({
        ver: 1,
        aspectRatio: params.aspectRatio,
        colorGrade: params.colorGrade,
        directorStyleId: params.directorStyleId ?? "",
        transition: params.transition,
        burnSubtitles: params.burnSubtitles,
        subtitleStyle: params.subtitleStyle,
        enableAudioBridge: params.enableAudioBridge,
        clips: clipFingerprints,
      })
    )
    .digest("hex")
    .slice(0, 18);
}

/**
 * Hierarchical Scene-Block Export Engine for Unbounded Plot-Driven Runtime:
 * 1) Renders each Scene Block (<= 10 clips) independently with J-Cut / L-Cut audio bridges,
 *    director color grade, and subtitles into content-hashed cached `.mp4` masters.
 * 2) Reuses unchanged Scene Block masters immediately from disk (`cachedBlocks`).
 * 3) Stitches all block masters losslessly via FFmpeg `concat demuxer` (`-c copy`)
 *    so assembling a 2-minute or 2-hour movie uses constant memory and takes milliseconds.
 */
export async function renderHierarchicalInfiniteMp4(params: {
  projectTitle: string;
  clips: TimelineClip[];
  aspectRatio?: "9:16" | "16:9";
  colorGrade?: ColorGradePresetId;
  directorStyleId?: string;
  burnSubtitles?: boolean;
  subtitleStyle?: "douyin_safe" | "classic";
  mixBgm?: boolean;
  customBgmUrl?: string;
  transition?: "cut" | "fade" | "dissolve" | "smoothleft" | "smoothright" | "fadeblack" | "fadewhite";
  enableSfx?: boolean;
  enableAudioBridge?: boolean;
  buildAssSubtitlesFn: (
    clips: TimelineClip[],
    opts?: {
      subtitleStyle?: "douyin_safe" | "classic";
      aspectRatio?: "9:16" | "16:9";
      leadOffsetSec?: number;
      overlapSec?: number;
      segmentDurations?: number[];
    }
  ) => string;
}): Promise<{
  fileUrl: string;
  totalDurationSec: number;
  clipCount: number;
  aspectRatio: "9:16" | "16:9";
  colorGradeApplied: ColorGradePresetId;
  colorGradeLabel: string;
  subtitlesBurned: boolean;
  subtitleStyle: "douyin_safe" | "classic";
  bgmMixed: boolean;
  sfxMixed: boolean;
  transition: "cut" | "fade" | "dissolve" | "smoothleft" | "smoothright" | "fadeblack" | "fadewhite";
  cardsAdded: { title: boolean; outro: boolean };
  blockCount: number;
  cachedBlocks: number;
  renderedBlocks: number;
  audioBridgeApplied: boolean;
}> {
  const aspectRatio: "9:16" | "16:9" =
    params.aspectRatio === "16:9" ? "16:9" : "9:16";
  const outW = aspectRatio === "16:9" ? 960 : 540;
  const outH = aspectRatio === "16:9" ? 540 : 960;
  const colorGrade = params.colorGrade ?? "director_auto";
  const resolvedGrade = resolveColorGradePreset(colorGrade, params.directorStyleId);
  const colorFilter = resolveFfmpegColorFilter(colorGrade, params.directorStyleId);
  const subtitleStyle = params.subtitleStyle ?? "douyin_safe";
  const burnSubtitles = params.burnSubtitles !== false;
  const requestedTransition = params.transition ?? "cut";
  const enableAudioBridge = params.enableAudioBridge !== false;

  const publicDir = path.join(process.cwd(), "public");
  const exportsDir = path.join(publicDir, "generated", "exports");
  const blocksDir = path.join(exportsDir, "blocks");
  await fs.mkdir(blocksDir, { recursive: true });

  const blocks = groupClipsIntoSceneBlocks(params.clips, 10);
  const blockPaths: string[] = [];
  const blockDurations: number[] = [];
  let cachedBlocks = 0;
  let renderedBlocks = 0;
  let subtitlesBurnedAny = false;
  let audioBridgeApplied = false;

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const block = blocks[bIdx];
    const blockHash = await computeBlockCacheHash({
      block,
      aspectRatio,
      colorGrade,
      directorStyleId: params.directorStyleId,
      transition: requestedTransition,
      burnSubtitles,
      subtitleStyle,
      enableAudioBridge,
    });
    const blockOutPath = path.join(blocksDir, `block_${blockHash}.mp4`);

    const existingStat = await fs.stat(blockOutPath).catch(() => null);
    if (existingStat && existingStat.size > 1024) {
      cachedBlocks++;
      blockPaths.push(blockOutPath);
      blockDurations.push(await probeDurationSafe(blockOutPath, block.clips.length * 5));
      if (burnSubtitles && block.clips.some((c) => Boolean(c.dialogue?.trim()))) {
        subtitlesBurnedAny = true;
      }
      if (enableAudioBridge && block.clips.some((c) => c.audioBridge && c.audioBridge !== "none")) {
        audioBridgeApplied = true;
      }
      continue;
    }

    const segPaths: string[] = [];
    const segAudPaths: Array<string | null> = [];
    const segHasOwnAudio: boolean[] = [];
    const segDurations: number[] = [];

    for (const clip of block.clips) {
      const localV = resolveLocalMediaPath(clip.videoUrl);
      if (!localV) {
        throw new Error(`片段 S${clip.shotIndex} 缺少本地媒体文件：${clip.videoUrl}`);
      }
      await fs.access(localV);
      const localA = clip.audioUrl ? resolveLocalMediaPath(clip.audioUrl) : null;
      let validA: string | null = null;
      if (localA) {
        try {
          await fs.access(localA);
          validA = localA;
        } catch {
          validA = null;
        }
      }
      const vDur = await probeDurationSafe(localV, Math.max(2, clip.durationSec || 5));
      const aDur = validA ? await probeDurationSafe(validA, vDur) : 0;
      const finalDur = Number(Math.max(vDur, aDur, 0.8).toFixed(2));
      segPaths.push(localV);
      segAudPaths.push(validA);
      segHasOwnAudio.push(await hasAudioSafe(localV));
      segDurations.push(finalDur);
    }

    const minDur = Math.min(...segDurations);
    const canXfade = requestedTransition !== "cut" && segPaths.length >= 2 && minDur >= 1.2;
    const xfadeDur = canXfade
      ? Number(Math.min(0.55, Math.max(0.25, minDur * 0.35)).toFixed(2))
      : 0;
    const rawTotal = segDurations.reduce((a, b) => a + b, 0);
    const blockTotalSec = Number(
      Math.max(
        0.5,
        canXfade ? rawTotal - xfadeDur * (segPaths.length - 1) : rawTotal
      ).toFixed(2)
    );

    const inputs: string[] = ["-y"];
    const filterParts: string[] = [];
    const audioLabels: string[] = [];
    let inIdx = 0;

    segPaths.forEach((p, idx) => {
      const d = segDurations[idx];
      const vIdx = inIdx++;
      inputs.push("-i", p);
      filterParts.push(
        `[${vIdx}:v]scale=${outW}:${outH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2,fps=24,tpad=stop_mode=clone:stop_duration=4,trim=0:${d.toFixed(2)},setsar=1,settb=AVTB,setpts=PTS-STARTPTS[v${idx}]`
      );
      const extA = segAudPaths[idx];
      if (extA) {
        const aIdx = inIdx++;
        inputs.push("-i", extA);
        filterParts.push(
          `[${aIdx}:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=${d.toFixed(2)},atrim=0:${d.toFixed(2)},asetpts=PTS-STARTPTS[a${idx}]`
        );
      } else if (segHasOwnAudio[idx]) {
        filterParts.push(
          `[${vIdx}:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=${d.toFixed(2)},atrim=0:${d.toFixed(2)},asetpts=PTS-STARTPTS[a${idx}]`
        );
      } else {
        const nIdx = inIdx++;
        inputs.push("-f", "lavfi", "-t", d.toFixed(2), "-i", "anullsrc=r=44100:cl=stereo");
        filterParts.push(
          `[${nIdx}:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:${d.toFixed(2)},asetpts=PTS-STARTPTS[a${idx}]`
        );
      }
      audioLabels.push(`[a${idx}]`);
    });

    // Video graph (concat or xfade)
    if (!canXfade || segPaths.length === 1) {
      const vRefs = segPaths.map((_, i) => `[v${i}]`).join("");
      filterParts.push(`${vRefs}concat=n=${segPaths.length}:v=1:a=0[catv_raw]`);
    } else {
      let curV = "[v0]";
      let offset = segDurations[0] - xfadeDur;
      for (let i = 1; i < segPaths.length; i++) {
        const isLast = i === segPaths.length - 1;
        const outV = isLast ? "[catv_raw]" : `[xv${i}]`;
        filterParts.push(
          `${curV}[v${i}]xfade=transition=${requestedTransition}:duration=${xfadeDur}:offset=${Math.max(0.2, offset).toFixed(3)}${outV}`
        );
        curV = outV;
        offset += segDurations[i] - xfadeDur;
      }
    }

    // Audio bridge graph (J-Cut / L-Cut overlap on unified stereo bus)
    const hasBridge =
      enableAudioBridge &&
      block.clips.some((c) => c.audioBridge && c.audioBridge !== "none");
    if (hasBridge) audioBridgeApplied = true;
    const bridgeTimings = computeAudioBridgeTimings({
      clips: block.clips,
      segmentDurations: segDurations,
      overlapSec: canXfade ? xfadeDur : 0,
      enableAudioBridge,
    });
    const bridgeGraph = buildAudioBridgeFilterGraph({
      audioLabels,
      timings: bridgeTimings,
      totalDurationSec: blockTotalSec,
      segmentDurations: segDurations,
    });
    filterParts.push(bridgeGraph.filter);

    const gradeChain = colorFilter ? `${colorFilter},` : "";
    const assPath = path.join(blocksDir, `block_${blockHash}.ass`);
    const hasSubs =
      burnSubtitles && block.clips.some((c) => Boolean(c.dialogue?.trim()));
    if (hasSubs) {
      await fs.writeFile(
        assPath,
        params.buildAssSubtitlesFn(block.clips, {
          subtitleStyle,
          aspectRatio,
          leadOffsetSec: 0,
          overlapSec: canXfade ? xfadeDur : 0,
          segmentDurations: segDurations,
        }),
        "utf-8"
      );
      filterParts.push(
        `[catv_raw]${gradeChain}ass='${escapeFfmpegFilterPath(assPath)}'[outv]`
      );
      subtitlesBurnedAny = true;
    } else {
      filterParts.push(`[catv_raw]${gradeChain}null[outv]`);
    }

    const tmpBlockOut = `${blockOutPath}.${process.pid}.${Date.now()}.tmp.mp4`;
    try {
      await execFileAsync(
        "ffmpeg",
        [
          ...inputs,
          "-filter_complex",
          filterParts.join(";"),
          "-map",
          "[outv]",
          "-map",
          bridgeGraph.outLabel,
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-r",
          "24",
          "-c:a",
          "aac",
          "-b:a",
          "128k",
          "-ar",
          "44100",
          "-ac",
          "2",
          "-movflags",
          "+faststart",
          tmpBlockOut,
        ],
        { timeout: 120_000, windowsHide: true }
      );
      await fs.rename(tmpBlockOut, blockOutPath);
    } finally {
      await fs.unlink(tmpBlockOut).catch(() => {});
      await fs.unlink(assPath).catch(() => {});
    }

    renderedBlocks++;
    blockPaths.push(blockOutPath);
    blockDurations.push(await probeDurationSafe(blockOutPath, blockTotalSec));
  }

  // Stitch all Scene Block masters losslessly via concat demuxer (-c copy)
  const stamp = Date.now();
  const safeName =
    params.projectTitle.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 32) ||
    "dramaflow";
  const outputFile = `${safeName}_${stamp}.mp4`;
  const outputPath = path.join(exportsDir, outputFile);
  const concatListPath = path.join(exportsDir, `${safeName}_${stamp}_concat.txt`);

  try {
    if (blockPaths.length === 1) {
      await fs.copyFile(blockPaths[0], outputPath);
    } else {
      const listContent = blockPaths
        .map((p) => `file '${escapeFfmpegConcatPath(p)}'`)
        .join("\n");
      await fs.writeFile(concatListPath, listContent, "utf-8");
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-f",
          "concat",
          "-safe",
          "0",
          "-i",
          concatListPath,
          "-c",
          "copy",
          "-movflags",
          "+faststart",
          outputPath,
        ],
        { timeout: 60_000, windowsHide: true }
      );
    }
  } finally {
    await fs.unlink(concatListPath).catch(() => {});
  }

  const totalDurationSec = Number(
    (await probeDurationSafe(
      outputPath,
      blockDurations.reduce((a, b) => a + b, 0)
    )).toFixed(1)
  );

  return {
    fileUrl: `/api/media/exports/${encodeURIComponent(outputFile)}`,
    totalDurationSec,
    clipCount: params.clips.length,
    aspectRatio,
    colorGradeApplied: colorFilter && resolvedGrade ? resolvedGrade.id : "none",
    colorGradeLabel:
      !colorFilter || !resolvedGrade
        ? "原片直出"
        : resolvedGrade.label.replace(/^调色：/, ""),
    subtitlesBurned: subtitlesBurnedAny,
    subtitleStyle,
    bgmMixed: false,
    sfxMixed: false,
    transition: requestedTransition,
    cardsAdded: { title: false, outro: false },
    blockCount: blocks.length,
    cachedBlocks,
    renderedBlocks,
    audioBridgeApplied,
  };
}
