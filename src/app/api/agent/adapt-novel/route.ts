import { NextRequest, NextResponse } from "next/server";
import { adaptNovelToProject } from "@/lib/agent/novelAdapter";
import { planDramaStructure } from "@/lib/agent/seasonPlanner";
import { listProjects, saveProject } from "@/lib/storage/projects";
import {
  incrementGlobalLibraryUsage,
  loadGlobalLibrary,
} from "@/lib/storage/library";
import type {
  CharacterAsset,
  MultiAgentPipelineConfig,
  RuntimeSettings,
} from "@/types/workflow";

export const runtime = "nodejs";

interface AdaptNovelBody {
  title?: string;
  novelText: string;
  genre?: string;
  directorStyleId?: string;
  /** Target duration per episode in seconds (default 60s). Agent decides total seasons & episodes */
  targetEpisodeDurationSec?: number;
  /** Optional explicit override — omit to let Agent decide dynamically */
  episodeCount?: number;
  shotsPerEpisode?: number;
  aspectRatio?: "9:16" | "16:9";
  enableLipSync?: boolean;
  enableUpscale?: boolean;
  globalCharacterIds?: string[];
  pipelineConfig?: Partial<MultiAgentPipelineConfig>;
  previewOnly?: boolean;
  settings?: RuntimeSettings;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as AdaptNovelBody;
    if (!body.novelText || body.novelText.trim().length < 10) {
      return NextResponse.json(
        { error: "请提供至少 10 个字的小说文本、章节节选或故事大纲" },
        { status: 400 }
      );
    }

    const targetEpisodeDurationSec = body.targetEpisodeDurationSec ?? 60;

    // Fast preview mode: return Agent's autonomous Season & Episode plan without creating a project yet
    if (body.previewOnly) {
      const seasonPlan = await planDramaStructure({
        novelText: body.novelText,
        genre: body.genre || "都市悬疑情感微短剧",
        targetEpisodeDurationSec,
        episodeCountOverride: body.episodeCount,
        shotsPerEpisodeOverride: body.shotsPerEpisode,
        settings: body.settings,
      });
      return NextResponse.json({ seasonPlan });
    }

    let preferredCharacters: CharacterAsset[] | undefined;
    if (
      Array.isArray(body.globalCharacterIds) &&
      body.globalCharacterIds.length > 0
    ) {
      const lib = await loadGlobalLibrary();
      const selected = lib.characters.filter((c) =>
        body.globalCharacterIds!.includes(c.id)
      );
      preferredCharacters = selected.map((c) => ({
        id: `asset_${c.id}`,
        name: c.name,
        alias: c.alias,
        role: c.role,
        appearance: c.appearance,
        outfit: c.outfit,
        styleTags: c.styleTags,
        loraName: c.loraName,
        voiceId: c.voiceId,
        accentColor: c.accentColor,
        referenceImages: c.referenceImages,
        syntheticOnly: true,
      }));
      for (const c of selected) {
        await incrementGlobalLibraryUsage("characters", c.id).catch(() => {});
      }
    }

    const adapted = await adaptNovelToProject({
      title: body.title,
      novelText: body.novelText,
      genre: body.genre || "都市悬疑情感微短剧",
      directorStyleId: body.directorStyleId,
      targetEpisodeDurationSec,
      episodeCount: body.episodeCount,
      shotsPerEpisode: body.shotsPerEpisode,
      aspectRatio: body.aspectRatio ?? "9:16",
      enableLipSync: Boolean(body.enableLipSync),
      enableUpscale: Boolean(body.enableUpscale),
      preferredCharacters,
      pipelineConfig: body.pipelineConfig,
      settings: body.settings,
    });

    const saved = await saveProject(adapted.project);
    const projects = await listProjects();

    return NextResponse.json({
      project: saved,
      projects,
      mode: adapted.mode,
      seasonPlan: adapted.seasonPlan,
      agentTraces: adapted.agentTraces,
      auditReport: adapted.auditReport,
      pipelineConfig: adapted.pipelineConfig,
      summary: adapted.summary,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "小说改编与建图失败" },
      { status: 400 }
    );
  }
}
