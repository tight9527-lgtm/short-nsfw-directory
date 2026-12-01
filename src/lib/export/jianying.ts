import fs from "fs/promises";
import path from "path";
import JSZip from "jszip";
import type { TimelineClip } from "@/types/workflow";
import { resolveLocalMediaPath } from "@/lib/engine/cache";

export interface JianyingDraftBundle {
  draft_meta_info: {
    draft_id: string;
    draft_name: string;
    tm_draft_create: number;
    tm_duration: number;
    generator: string;
  };
  draft_content: {
    version: number;
    canvas_config: {
      width: number;
      height: number;
      ratio: string;
    };
    fps: number;
    duration: number;
    materials: {
      videos: Array<{
        id: string;
        material_name: string;
        path: string;
        duration: number;
        width: number;
        height: number;
      }>;
      audios: Array<{
        id: string;
        name: string;
        path: string;
        duration: number;
      }>;
      texts: Array<{
        id: string;
        content: string;
        type: "subtitle";
      }>;
    };
    tracks: Array<{
      id: string;
      type: "video" | "audio" | "text";
      segments: Array<{
        id: string;
        material_id: string;
        source_timerange: { start: number; duration: number };
        target_timerange: { start: number; duration: number };
      }>;
    }>;
  };
}

const US_PER_SEC = 1_000_000;

export function buildJianyingDraft(params: {
  projectId: string;
  projectTitle: string;
  resolution?: "1080x1920" | "1920x1080";
  fps?: number;
  clips: TimelineClip[];
  pathMode?: "placeholder" | "relative";
  customBgmFilename?: string;
}): JianyingDraftBundle {
  const [wStr, hStr] = (params.resolution ?? "1080x1920").split("x");
  const width = Number(wStr) || 1080;
  const height = Number(hStr) || 1920;
  const fps = params.fps ?? 24;
  const useRelative = params.pathMode === "relative";

  const sortedClips = [...params.clips].sort((a, b) => a.shotIndex - b.shotIndex);

  const videos: JianyingDraftBundle["draft_content"]["materials"]["videos"] = [];
  const audios: JianyingDraftBundle["draft_content"]["materials"]["audios"] = [];
  const texts: JianyingDraftBundle["draft_content"]["materials"]["texts"] = [];

  const videoSegments: JianyingDraftBundle["draft_content"]["tracks"][number]["segments"] = [];
  const audioSegments: JianyingDraftBundle["draft_content"]["tracks"][number]["segments"] = [];
  const textSegments: JianyingDraftBundle["draft_content"]["tracks"][number]["segments"] = [];

  let cursorUs = 0;

  sortedClips.forEach((clip, idx) => {
    const durUs = Math.round(Math.max(0.5, clip.durationSec) * US_PER_SEC);
    const vMatId = `vmat_${clip.id}`;
    const vRel = `materials/videos/shot_${String(idx + 1).padStart(2, "0")}.mp4`;
    videos.push({
      id: vMatId,
      material_name: clip.title,
      path: useRelative
        ? `##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##/${vRel}`
        : `##_draftpath_placeholder_##${clip.videoUrl}`,
      duration: durUs,
      width,
      height,
    });
    videoSegments.push({
      id: `vseg_${clip.id}`,
      material_id: vMatId,
      source_timerange: { start: 0, duration: durUs },
      target_timerange: { start: cursorUs, duration: durUs },
    });

    if (clip.audioUrl) {
      const aMatId = `amat_${clip.id}`;
      const ext = path.extname(clip.audioUrl) || ".wav";
      const aRel = `materials/audios/voice_${String(idx + 1).padStart(2, "0")}${ext}`;
      audios.push({
        id: aMatId,
        name: `${clip.title}_voice`,
        path: useRelative
          ? `##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##/${aRel}`
          : `##_draftpath_placeholder_##${clip.audioUrl}`,
        duration: durUs,
      });
      audioSegments.push({
        id: `aseg_${clip.id}`,
        material_id: aMatId,
        source_timerange: { start: 0, duration: durUs },
        target_timerange: { start: cursorUs, duration: durUs },
      });
    }

    if (clip.dialogue && clip.dialogue.trim()) {
      const tMatId = `tmat_${clip.id}`;
      texts.push({
        id: tMatId,
        content: clip.dialogue.trim(),
        type: "subtitle",
      });
      textSegments.push({
        id: `tseg_${clip.id}`,
        material_id: tMatId,
        source_timerange: { start: 0, duration: durUs },
        target_timerange: { start: cursorUs, duration: durUs },
      });
    }

    cursorUs += durUs;
  });

  if (params.customBgmFilename && cursorUs > 0) {
    const bgmId = "amat_custom_bgm";
    audios.push({
      id: bgmId,
      name: params.customBgmFilename,
      path: `##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##/materials/audios/${params.customBgmFilename}`,
      duration: cursorUs,
    });
    audioSegments.push({
      id: "aseg_custom_bgm",
      material_id: bgmId,
      source_timerange: { start: 0, duration: cursorUs },
      target_timerange: { start: 0, duration: cursorUs },
    });
  }

  return {
    draft_meta_info: {
      draft_id: params.projectId,
      draft_name: params.projectTitle,
      tm_draft_create: Date.now(),
      tm_duration: cursorUs,
      generator: "DramaFlow Studio v0.5",
    },
    draft_content: {
      version: 360000,
      canvas_config: {
        width,
        height,
        ratio: width < height ? "9:16" : "16:9",
      },
      fps,
      duration: cursorUs,
      materials: { videos, audios, texts },
      tracks: [
        { id: "track_video_main", type: "video", segments: videoSegments },
        { id: "track_audio_voice", type: "audio", segments: audioSegments },
        { id: "track_text_sub", type: "text", segments: textSegments },
      ],
    },
  };
}

/**
 * Packages a complete Jianying Pro draft folder (.zip) containing draft_content.json,
 * draft_meta_info.json, and all real local MP4/WAV media assets under materials/.
 */
export async function buildJianyingZipBuffer(params: {
  projectId: string;
  projectTitle: string;
  resolution?: "1080x1920" | "1920x1080";
  fps?: number;
  clips: TimelineClip[];
  customBgmUrl?: string;
}): Promise<{ buffer: Buffer; filename: string; packagedFiles: number }> {
  if (params.clips.length === 0) {
    throw new Error("时间线中没有可打包的视频片段，请先运行工作流");
  }

  const safeFolder =
    params.projectTitle.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 36) ||
    "DramaFlow_Draft";

  const sortedClips = [...params.clips].sort((a, b) => a.shotIndex - b.shotIndex);

  let bgmFilename: string | undefined;
  const bgmLocalPath = resolveLocalMediaPath(params.customBgmUrl);
  if (bgmLocalPath) {
    bgmFilename = `bgm${path.extname(bgmLocalPath) || ".mp3"}`;
  }

  const bundle = buildJianyingDraft({
    ...params,
    clips: sortedClips,
    pathMode: "relative",
    customBgmFilename: bgmFilename,
  });

  const zip = new JSZip();
  const root = zip.folder(safeFolder)!;

  root.file("draft_content.json", JSON.stringify(bundle.draft_content, null, 2));
  root.file("draft_meta_info.json", JSON.stringify(bundle.draft_meta_info, null, 2));
  root.file(
    "README_导入剪映说明.txt",
    `DramaFlow Studio v0.5 剪映专业版完整草稿包\n` +
      `=========================================\n` +
      `1. 将解压后的「${safeFolder}」整个文件夹复制到剪映专业版草稿目录：\n` +
      `   - Windows: C:\\Users\\<用户名>\\AppData\\Local\\JianyingPro\\User Data\\Projects\\com.lveditor.draft\\\n` +
      `   - macOS:   ~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft/\n` +
      `2. 重启剪映专业版，即可在首页草稿列表中直接打开并精修！\n`
  );

  let packagedFiles = 3;

  for (let idx = 0; idx < sortedClips.length; idx++) {
    const clip = sortedClips[idx];
    const vPath = resolveLocalMediaPath(clip.videoUrl);
    if (vPath) {
      try {
        const bytes = await fs.readFile(vPath);
        root.file(
          `materials/videos/shot_${String(idx + 1).padStart(2, "0")}.mp4`,
          bytes
        );
        packagedFiles++;
      } catch {
        // skip missing file gracefully
      }
    }

    const aPath = resolveLocalMediaPath(clip.audioUrl);
    if (aPath) {
      try {
        const bytes = await fs.readFile(aPath);
        const ext = path.extname(aPath) || ".wav";
        root.file(
          `materials/audios/voice_${String(idx + 1).padStart(2, "0")}${ext}`,
          bytes
        );
        packagedFiles++;
      } catch {
        // skip
      }
    }
  }

  if (bgmLocalPath && bgmFilename) {
    try {
      const bytes = await fs.readFile(bgmLocalPath);
      root.file(`materials/audios/${bgmFilename}`, bytes);
      packagedFiles++;
    } catch {
      // skip
    }
  }

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 5 },
  });

  return {
    buffer,
    filename: `${safeFolder}_jianying_draft.zip`,
    packagedFiles,
  };
}
