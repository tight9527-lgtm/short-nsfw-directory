import { NextRequest, NextResponse } from "next/server";
import { runMultiAgentPipeline } from "@/lib/agent/pipeline/orchestrator";
import type {
  AgentStageTrace,
  CharacterAsset,
  MultiAgentPipelineConfig,
  PipelineAgentId,
  RuntimeSettings,
  SceneAsset,
  ShotSpec,
  WorldContextBible,
} from "@/types/workflow";

export const runtime = "nodejs";

/**
 * Standalone Multi-Agent Script Polishing Pipeline API.
 * Used by canvas ScriptNode ("多 Agent 精修拆解" / "从本工种续跑") to run all or a partial
 * suffix of the 7 specialist agents with optional per-agent director revision notes.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      title?: string;
      storyInput?: string;
      genre?: string;
      shotCount?: number;
      directorStyleId?: string;
      targetEpisodeDurationSec?: number;
      pipelineConfig?: Partial<MultiAgentPipelineConfig>;
      startFromAgent?: PipelineAgentId;
      directorNotes?: Partial<Record<PipelineAgentId, string>>;
      previousEpisodeSummary?: string;
      existingShots?: ShotSpec[];
      previousTraces?: AgentStageTrace[];
      existingCharacters?: CharacterAsset[];
      existingScenes?: SceneAsset[];
      existingWorldContext?: WorldContextBible | null;
      settings?: RuntimeSettings;
    };

    const storyInput = (body.storyInput ?? "").trim();
    if (storyInput.length < 10) {
      return NextResponse.json(
        { error: "请提供至少 10 个字的剧本大纲或小说正文" },
        { status: 400 }
      );
    }

    const shotCount = Math.max(2, Math.min(12, Number(body.shotCount) || 4));
    const targetDur = Math.max(
      20,
      Math.min(180, Number(body.targetEpisodeDurationSec) || shotCount * 9)
    );

    const res = await runMultiAgentPipeline({
      title: body.title,
      novelText: storyInput,
      genre: body.genre || "都市动作悬疑微短剧",
      directorStyleId: body.directorStyleId,
      episodeCount: 1,
      shotsPerEpisode: shotCount,
      maxMaterializedEpisodes: 1,
      targetEpisodeDurationSec: targetDur,
      preferredCharacters: body.existingCharacters,
      existingScenes: body.existingScenes,
      existingWorldContext: body.existingWorldContext,
      pipelineConfig: body.pipelineConfig,
      startFromAgent: body.startFromAgent,
      directorNotes: body.directorNotes,
      previousEpisodeSummary: body.previousEpisodeSummary,
      seedState:
        body.existingShots || body.previousTraces
          ? {
              shots: body.existingShots,
              previousTraces: body.previousTraces,
            }
          : undefined,
      settings: body.settings,
    });

    const shots = res.episodeDrafts[0]?.shots ?? [];

    return NextResponse.json({
      mode: res.mode,
      projectName: res.projectName,
      logline: res.logline,
      shots,
      characters: res.characters,
      relationships: res.relationships,
      scenes: res.scenes,
      worldContext: res.worldContext,
      analysis: res.analysis,
      auditReport: res.audit,
      agentTraces: res.traces,
      pipelineConfig: res.pipelineConfig,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "多 Agent 剧本精修流水线执行失败",
      },
      { status: 400 }
    );
  }
}
