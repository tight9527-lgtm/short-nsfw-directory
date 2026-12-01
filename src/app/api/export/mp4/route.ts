import { NextRequest, NextResponse } from "next/server";
import {
  renderTimelineToMp4,
  type ColorGradePresetId,
  type ExportTransition,
  type SubtitleStyle,
} from "@/lib/export/ffmpeg";
import type { TimelineClip } from "@/types/workflow";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      projectTitle?: string;
      clips?: TimelineClip[];
      aspectRatio?: "9:16" | "16:9";
      burnSubtitles?: boolean;
      subtitleStyle?: SubtitleStyle;
      mixBgm?: boolean;
      customBgmUrl?: string;
      transition?: ExportTransition;
      colorGrade?: ColorGradePresetId;
      directorStyleId?: string;
      enableSfx?: boolean;
      enableAudioBridge?: boolean;
      useHierarchicalBlocks?: boolean;
      includeTitleCard?: boolean;
      includeOutroCard?: boolean;
    };
    const result = await renderTimelineToMp4({
      projectTitle: body.projectTitle || "dramaflow_short",
      clips: body.clips ?? [],
      aspectRatio: body.aspectRatio,
      burnSubtitles: body.burnSubtitles,
      subtitleStyle: body.subtitleStyle,
      mixBgm: body.mixBgm,
      customBgmUrl: body.customBgmUrl,
      transition: body.transition,
      colorGrade: body.colorGrade,
      directorStyleId: body.directorStyleId,
      enableSfx: body.enableSfx,
      enableAudioBridge: body.enableAudioBridge,
      useHierarchicalBlocks: body.useHierarchicalBlocks,
      includeTitleCard: body.includeTitleCard,
      includeOutroCard: body.includeOutroCard,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "FFmpeg 合成失败" },
      { status: 400 }
    );
  }
}
