import type {
  AgentStageTrace,
  CharacterAsset,
  ContinuityAuditReport,
  DramaSeasonPlan,
  PipelineAgentId,
  SceneAsset,
} from "@/types/workflow";
import { evaluateSafetyGuardrail } from "@/lib/engine/guardrail";
import {
  ALL_PIPELINE_AGENT_IDS,
  createInitialAgentTraces,
  normalizePipelineConfig,
  type CharacterRelationship,
  type EpisodeStoryboardDraft,
  type MultiAgentPipelineParams,
  type MultiAgentPipelineResult,
  type StoryAnalysisReport,
} from "./types";
import {
  buildDeterministicWorldContext,
  runScriptAnalystAgent,
} from "./agents/scriptAnalyst";
import {
  extractCastFromText,
  runCharacterAnalystAgent,
} from "./agents/characterAnalyst";
import {
  extractDeterministicScenes,
  runSceneAnalystAgent,
} from "./agents/sceneAnalyst";
import { runStoryboardDirectorAgent } from "./agents/storyboardDirector";
import { runDialogueCoachAgent } from "./agents/dialogueCoach";
import { runPromptEngineerAgent } from "./agents/promptEngineer";
import { runContinuityProducerAgent } from "./agents/continuityProducer";
import {
  getDirectorPreset,
  mergeWorldContextWithDirector,
} from "@/lib/directors/presets";

function appendDirectorNote(base: string, note?: string): string {
  const clean = note?.trim();
  if (!clean) return base;
  return `${base}\n\n【导演定向返工修改意见】${clean}`;
}

/**
 * Executes the Composable 7-Agent Script-to-Film Polishing Pipeline:
 * 1. Script Analyst -> 2. Character Analyst -> 3. Scene Analyst ->
 * 4. Storyboard Director -> 5. Dialogue & LipSync Coach ->
 * 6. AI Prompt Engineer -> 7. Continuity & Production QC Producer.
 *
 * v0.28:
 * - Supports `startFromAgent` partial rerun (preserving upstream outputs/traces without redoing them).
 * - Supports per-agent `directorNotes` revision directives injected into each targeted specialist agent.
 * - Supports `previousEpisodeSummary` cross-episode continuity memory for multi-episode / Harness runs.
 */
export async function runMultiAgentPipeline(
  params: MultiAgentPipelineParams
): Promise<MultiAgentPipelineResult> {
  const isFullBook = Boolean(
    params.bookIndex && params.bookIndex.totalChapters >= 20
  );
  const rawSource = params.bookIndex?.openingSample || params.novelText || "";
  const cleanTextBase = rawSource.trim();
  if (cleanTextBase.length < 10) {
    throw new Error("请输入至少 10 个字的小说段落、章节节选或剧本大纲");
  }

  const cleanText = params.previousEpisodeSummary?.trim()
    ? `【前情提要与角色延续状态】${params.previousEpisodeSummary.trim()}\n\n${cleanTextBase}`
    : cleanTextBase;

  // Safety Guardrail before running any agent
  if (!isFullBook) {
    const guard = evaluateSafetyGuardrail([params.title ?? "", cleanTextBase]);
    if (!guard.allowed) {
      throw new Error(guard.reason ?? "小说/剧本文本触发合规安全护栏拦截");
    }
  } else {
    const titleGuard = evaluateSafetyGuardrail([
      params.title ?? "",
      params.bookIndex?.title ?? "",
    ]);
    if (!titleGuard.allowed) {
      throw new Error(titleGuard.reason ?? "项目标题触发合规安全护栏拦截");
    }
  }

  const config = normalizePipelineConfig(params.pipelineConfig);
  const enabledSet = new Set<PipelineAgentId>(config.enabledAgents);
  if (params.startFromAgent) {
    // Ensure the explicitly targeted re-run agent is enabled
    enabledSet.add(params.startFromAgent);
  }
  const startIndex = params.startFromAgent
    ? Math.max(0, ALL_PIPELINE_AGENT_IDS.indexOf(params.startFromAgent))
    : 0;
  const shouldRunStage = (agentId: PipelineAgentId): boolean =>
    ALL_PIPELINE_AGENT_IDS.indexOf(agentId) >= startIndex;

  const traces: AgentStageTrace[] = createInitialAgentTraces(config);
  // Hydrate previous trace states for preserved upstream stages during partial rerun
  if (startIndex > 0 && params.seedState?.previousTraces?.length) {
    for (let i = 0; i < startIndex; i++) {
      const aid = ALL_PIPELINE_AGENT_IDS[i];
      const prev = params.seedState.previousTraces.find((t) => t.agentId === aid);
      const tIdx = traces.findIndex((t) => t.agentId === aid);
      if (prev && tIdx >= 0) {
        traces[tIdx] = {
          ...prev,
          summary: prev.summary?.includes("已复用")
            ? prev.summary
            : `（已复用上游产物）${prev.summary ?? ""}`,
        };
      }
    }
  }

  const targetDurationSec = Math.max(
    15,
    Math.min(600, Math.round(params.targetEpisodeDurationSec ?? 60))
  );
  const castSample = params.bookIndex?.castSample || cleanTextBase;
  const directorNotes = params.directorNotes ?? {};

  const checkAborted = () => {
    if (params.signal?.aborted) {
      throw new Error("__MANUAL_CANCEL__");
    }
  };

  const emitTrace = (
    agentId: PipelineAgentId,
    patch: Partial<AgentStageTrace>
  ): AgentStageTrace => {
    const idx = traces.findIndex((t) => t.agentId === agentId);
    const updated: AgentStageTrace = {
      ...traces[idx],
      ...patch,
    };
    traces[idx] = updated;
    params.onTraceUpdate?.(
      traces.map((t) => ({ ...t })),
      { ...updated }
    );
    return updated;
  };

  let anyLive = false;

  // =========================================================================
  // Stage 1: Script Analyst Agent
  // =========================================================================
  checkAborted();
  let seasonPlan: DramaSeasonPlan;
  let analysis: StoryAnalysisReport;
  let worldContext =
    params.existingWorldContext ??
    buildDeterministicWorldContext(cleanTextBase, params.genre);
  const activeDirector = getDirectorPreset(params.directorStyleId);
  if (activeDirector && worldContext.directorStyleId !== activeDirector.id) {
    worldContext = mergeWorldContextWithDirector(worldContext, activeDirector);
  }

  if (shouldRunStage("script_analyst")) {
    const t1Start = Date.now();
    emitTrace("script_analyst", {
      status: "running",
      startedAt: new Date(t1Start).toISOString(),
      summary: directorNotes.script_analyst
        ? `按导演意见返工剧本分析：${directorNotes.script_analyst.slice(0, 32)}…`
        : "正在剖析剧本冲突、提炼戏剧节拍并规划动态季集与世界观圣经…",
    });
    const scriptRes = await runScriptAnalystAgent({
      input: params,
      cleanText: appendDirectorNote(cleanText, directorNotes.script_analyst),
      targetDurationSec,
      settings: params.settings,
    });
    seasonPlan = scriptRes.seasonPlan;
    analysis = scriptRes.analysis;
    worldContext = scriptRes.worldContext;
    if (scriptRes.mode === "live") anyLive = true;
    emitTrace("script_analyst", {
      status: "completed",
      mode: scriptRes.mode,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - t1Start,
      summary: `完成剧本解构：${seasonPlan.totalSeasons} 季 × ${seasonPlan.totalEpisodes} 集 · ${analysis.beats.length} 核心节拍`,
      highlights: [
        ...scriptRes.highlights,
        ...(directorNotes.script_analyst
          ? [`已贯彻导演修改意见：${directorNotes.script_analyst}`]
          : []),
      ],
      metrics: {
        季数: seasonPlan.totalSeasons,
        总集数: seasonPlan.totalEpisodes,
        节拍数: analysis.beats.length,
      },
    });
  } else {
    // Hydrate lightweight SeasonPlan & Analysis from existing script context
    const seededShotCount =
      params.seedState?.shots?.length ?? params.shotsPerEpisode ?? 4;
    seasonPlan = {
      targetEpisodeDurationSec: targetDurationSec,
      totalSeasons: 1,
      totalEpisodes: 1,
      estimatedTotalDurationSec: targetDurationSec,
      sourceCharCount: cleanTextBase.length,
      detectedChapters: 1,
      planningMode: "manual-override",
      rationale: "局部工种续跑：复用已有剧本结构与节拍",
      seasons: [
        {
          id: "season_01",
          seasonNumber: 1,
          code: "S01",
          title: params.title || "第一季",
          arcSummary: cleanTextBase.slice(0, 80),
          episodeIds: ["season_01_ep_01"],
        },
      ],
      outlines: [
        {
          id: "season_01_ep_01",
          seasonId: "season_01",
          seasonNumber: 1,
          seasonCode: "S01",
          code: "S01E01",
          title: params.title || "第1集",
          synopsis: cleanTextBase.slice(0, 180),
          cliffhanger: "",
          targetDurationSec: targetDurationSec,
          recommendedShots: seededShotCount,
          sourceExcerpt: cleanTextBase,
          materialized: true,
        },
      ],
    };
    analysis = {
      projectName: params.title || "当前剧本",
      logline: cleanTextBase.slice(0, 60),
      openingHook: cleanTextBase.slice(0, 60),
      coreConflict: "复用上游剧本核心冲突",
      pacingArc: "复用已有分镜结构",
      themes: [params.genre],
      beats: (params.seedState?.shots ?? []).map((sh, i) => ({
        beatIndex: i + 1,
        label: sh.title,
        phase: i === 0 ? "hook" : "escalation",
        summary: sh.dialogue || sh.visualPrompt.slice(0, 60),
        conflict: "延续当前分镜戏剧张力",
        targetEmotion: sh.emotion,
        suggestedShotSize: sh.shotSize,
      })),
    };
    emitTrace("script_analyst", {
      status: "completed",
      summary: "已复用上游剧本分析结果",
    });
  }

  const defaultMaxMat = isFullBook ? 3 : 12;
  const maxMat = Math.max(
    1,
    Math.min(24, params.maxMaterializedEpisodes ?? defaultMaxMat)
  );
  const outlinesToBuild = seasonPlan.outlines.slice(0, maxMat);

  // =========================================================================
  // Stage 2: Character Analyst Agent
  // =========================================================================
  checkAborted();
  let characters: CharacterAsset[] = [];
  let relationships: CharacterRelationship[] = [];

  if (shouldRunStage("character_analyst") && enabledSet.has("character_analyst")) {
    const t2Start = Date.now();
    emitTrace("character_analyst", {
      status: "running",
      startedAt: new Date(t2Start).toISOString(),
      summary: directorNotes.character_analyst
        ? `按导演意见返工角色分析：${directorNotes.character_analyst.slice(0, 32)}…`
        : "正在全员挖掘 3–12 位核心/配角，构建 10 维写实外貌、性格锚点与人物关系…",
    });
    const charRes = await runCharacterAnalystAgent({
      castSample: appendDirectorNote(castSample, directorNotes.character_analyst),
      genre: params.genre,
      analysis,
      worldContext,
      preferredCharacters: params.preferredCharacters,
      directorStyleId: params.directorStyleId,
      settings: params.settings,
    });
    characters = charRes.characters;
    relationships = charRes.relationships;
    if (charRes.mode === "live") anyLive = true;
    emitTrace("character_analyst", {
      status: "completed",
      mode: charRes.mode,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - t2Start,
      summary: `已建档 ${characters.length} 位全员角色与 ${relationships.length} 组人物关系`,
      highlights: [
        ...charRes.highlights,
        ...(directorNotes.character_analyst
          ? [`已贯彻导演修改意见：${directorNotes.character_analyst}`]
          : []),
      ],
      metrics: {
        角色数: characters.length,
        关系数: relationships.length,
      },
    });
  } else {
    characters =
      params.preferredCharacters && params.preferredCharacters.length > 0
        ? [...params.preferredCharacters]
        : extractCastFromText(castSample, params.genre, 6);
    emitTrace("character_analyst", {
      status: shouldRunStage("character_analyst") ? "skipped" : "completed",
      summary: shouldRunStage("character_analyst")
        ? `已按配置跳过深度角色分析（沿用 ${characters.length} 位基础/已有角色）`
        : `已复用上游 ${characters.length} 位角色圣经`,
    });
  }

  // =========================================================================
  // Stage 3: Scene Analyst Agent
  // =========================================================================
  checkAborted();
  let scenes: SceneAsset[] = [];

  if (shouldRunStage("scene_analyst") && enabledSet.has("scene_analyst")) {
    const t3Start = Date.now();
    emitTrace("scene_analyst", {
      status: "running",
      startedAt: new Date(t3Start).toISOString(),
      summary: directorNotes.scene_analyst
        ? `按导演意见返工场景美术：${directorNotes.scene_analyst.slice(0, 32)}…`
        : "正在拆解实景建筑陈设、前景/中景/背景纵深与物理色温光影方案…",
    });
    const sceneRes = await runSceneAnalystAgent({
      sampleText: appendDirectorNote(castSample, directorNotes.scene_analyst),
      genre: params.genre,
      analysis,
      worldContext,
      existingScenes: params.existingScenes,
      directorStyleId: params.directorStyleId,
      settings: params.settings,
    });
    scenes = sceneRes.scenes;
    if (sceneRes.mode === "live") anyLive = true;
    emitTrace("scene_analyst", {
      status: "completed",
      mode: sceneRes.mode,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - t3Start,
      summary: `已构建 ${scenes.length} 组物理光影与空间陈设 #场景圣经`,
      highlights: [
        ...sceneRes.highlights,
        ...(directorNotes.scene_analyst
          ? [`已贯彻导演修改意见：${directorNotes.scene_analyst}`]
          : []),
      ],
      metrics: { 场景数: scenes.length },
    });
  } else {
    scenes =
      params.existingScenes && params.existingScenes.length > 0
        ? [...params.existingScenes]
        : extractDeterministicScenes(castSample, params.genre, params.directorStyleId);
    emitTrace("scene_analyst", {
      status: shouldRunStage("scene_analyst") ? "skipped" : "completed",
      summary: shouldRunStage("scene_analyst")
        ? `已按配置跳过深度场景美术分析（沿用 ${scenes.length} 组基础/已有场景）`
        : `已复用上游 ${scenes.length} 组场景圣经`,
    });
  }

  // =========================================================================
  // Stage 4: Storyboard Director Agent
  // =========================================================================
  checkAborted();
  let episodeDrafts: EpisodeStoryboardDraft[] = [];

  if (
    !shouldRunStage("storyboard_director") &&
    params.seedState?.shots &&
    params.seedState.shots.length > 0
  ) {
    episodeDrafts = [
      {
        outline: outlinesToBuild[0],
        shots: params.seedState.shots.map((s, i) => ({
          ...s,
          id: s.id || `shot_${i + 1}`,
          shotIndex: i + 1,
        })),
      },
    ];
    emitTrace("storyboard_director", {
      status: "completed",
      summary: `已复用现有 ${params.seedState.shots.length} 组 5–15s 分镜骨架`,
    });
  } else {
    const t4Start = Date.now();
    emitTrace("storyboard_director", {
      status: "running",
      startedAt: new Date(t4Start).toISOString(),
      summary: directorNotes.storyboard_director
        ? `按导演意见返工分镜调度：${directorNotes.storyboard_director.slice(0, 32)}…`
        : "正在融合节拍、@角色与 #场景，拆解 5–15s 工业级视听分镜与分时动作调度…",
    });
    const outlinesWithNote = directorNotes.storyboard_director
      ? outlinesToBuild.map((o) => ({
          ...o,
          sourceExcerpt: appendDirectorNote(
            o.sourceExcerpt || o.synopsis,
            directorNotes.storyboard_director
          ),
        }))
      : outlinesToBuild;
    const sbRes = await runStoryboardDirectorAgent({
      outlines: outlinesWithNote,
      bookId: params.bookIndex?.bookId,
      genre: params.genre,
      characters,
      relationships,
      scenes,
      worldContext,
      analysis,
      directorStyleId: params.directorStyleId,
      settings: params.settings,
      signal: params.signal,
    });
    episodeDrafts = sbRes.episodeDrafts;
    if (sbRes.mode === "live") anyLive = true;
    const rawShotTotal = episodeDrafts.reduce((s, e) => s + e.shots.length, 0);
    emitTrace("storyboard_director", {
      status: "completed",
      mode: sbRes.mode,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - t4Start,
      summary: `已编排 ${episodeDrafts.length} 集共 ${rawShotTotal} 组 5–15s 分镜骨架`,
      highlights: [
        ...sbRes.highlights,
        ...(directorNotes.storyboard_director
          ? [`已贯彻导演修改意见：${directorNotes.storyboard_director}`]
          : []),
      ],
      metrics: { 集数: episodeDrafts.length, 分镜数: rawShotTotal },
    });
  }

  const rawShotTotal = episodeDrafts.reduce((s, e) => s + e.shots.length, 0);

  // =========================================================================
  // Stage 5: Dialogue & LipSync Coach Agent
  // =========================================================================
  checkAborted();
  if (shouldRunStage("dialogue_coach") && enabledSet.has("dialogue_coach")) {
    const t5Start = Date.now();
    emitTrace("dialogue_coach", {
      status: "running",
      startedAt: new Date(t5Start).toISOString(),
      summary: directorNotes.dialogue_coach
        ? `按导演意见返工台词与口型：${directorNotes.dialogue_coach.slice(0, 32)}…`
        : "正在精修短剧张力台词、物理校准语速时长、微表情表演与 LatentSync 口型标记…",
    });
    const dlgWorld = directorNotes.dialogue_coach
      ? {
          ...worldContext,
          dialogueStyle: `${worldContext.dialogueStyle}；导演专项要求：${directorNotes.dialogue_coach}`,
        }
      : worldContext;
    const dlgRes = await runDialogueCoachAgent({
      episodeDrafts,
      characters,
      worldContext: dlgWorld,
      directorStyleId: params.directorStyleId,
      settings: params.settings,
      signal: params.signal,
    });
    episodeDrafts = dlgRes.episodeDrafts;
    if (dlgRes.mode === "live") anyLive = true;
    emitTrace("dialogue_coach", {
      status: "completed",
      mode: dlgRes.mode,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - t5Start,
      summary: `已完成 ${rawShotTotal} 镜台词张力打磨、语速时长对齐与口型同步锁定`,
      highlights: [
        ...dlgRes.highlights,
        ...(directorNotes.dialogue_coach
          ? [`已贯彻导演修改意见：${directorNotes.dialogue_coach}`]
          : []),
      ],
    });
  } else {
    emitTrace("dialogue_coach", {
      status: shouldRunStage("dialogue_coach") ? "skipped" : "completed",
      summary: shouldRunStage("dialogue_coach")
        ? "已按配置跳过台词与口型二次精修"
        : "已复用上游台词与口型精修结果",
    });
  }

  // =========================================================================
  // Stage 6: AI Prompt Engineer Agent
  // =========================================================================
  checkAborted();
  if (shouldRunStage("prompt_engineer") && enabledSet.has("prompt_engineer")) {
    const t6Start = Date.now();
    emitTrace("prompt_engineer", {
      status: "running",
      startedAt: new Date(t6Start).toISOString(),
      summary: directorNotes.prompt_engineer
        ? `按导演意见返工提示词：${directorNotes.prompt_engineer.slice(0, 32)}…`
        : "正在编译 Flux 关键帧 + Wan 2.2 动态运镜双轨提示词并注入导演胶片肌理…",
    });
    const promptWorld = directorNotes.prompt_engineer
      ? {
          ...worldContext,
          visualStyle: `${worldContext.visualStyle}；导演视觉补充：${directorNotes.prompt_engineer}`,
        }
      : worldContext;
    const promptRes = await runPromptEngineerAgent({
      episodeDrafts,
      characters,
      scenes,
      worldContext: promptWorld,
      directorStyleId: params.directorStyleId,
      settings: params.settings,
      signal: params.signal,
    });
    episodeDrafts = promptRes.episodeDrafts.map((draft) =>
      directorNotes.prompt_engineer
        ? {
            ...draft,
            shots: draft.shots.map((sh) => ({
              ...sh,
              visualPrompt: sh.visualPrompt.includes(directorNotes.prompt_engineer!)
                ? sh.visualPrompt
                : `${sh.visualPrompt}；导演补充：${directorNotes.prompt_engineer}`,
            })),
          }
        : draft
    );
    if (promptRes.mode === "live") anyLive = true;
    emitTrace("prompt_engineer", {
      status: "completed",
      mode: promptRes.mode,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - t6Start,
      summary: `已完成 ${rawShotTotal} 镜 Flux + Wan 2.2 双轨工业级 Prompt 精炼`,
      highlights: [
        ...promptRes.highlights,
        ...(directorNotes.prompt_engineer
          ? [`已贯彻导演修改意见：${directorNotes.prompt_engineer}`]
          : []),
      ],
    });
  } else {
    emitTrace("prompt_engineer", {
      status: shouldRunStage("prompt_engineer") ? "skipped" : "completed",
      summary: shouldRunStage("prompt_engineer")
        ? "已按配置跳过双轨提示词二次精炼"
        : "已复用上游提示词精炼结果",
    });
  }

  // =========================================================================
  // Stage 7: Continuity & Production QC Producer Agent
  // =========================================================================
  checkAborted();
  let audit: ContinuityAuditReport;
  if (
    shouldRunStage("continuity_producer") &&
    enabledSet.has("continuity_producer")
  ) {
    const t7Start = Date.now();
    emitTrace("continuity_producer", {
      status: "running",
      startedAt: new Date(t7Start).toISOString(),
      summary: "正在执行 @/# 断链自愈、防跳切核验、5–15s 时长与口型覆写终审…",
    });
    const auditRes = runContinuityProducerAgent({
      episodeDrafts,
      characters,
      scenes,
      genre: params.genre,
      novelContext: castSample,
      directorStyleId: params.directorStyleId,
    });
    episodeDrafts = auditRes.episodeDrafts;
    characters = auditRes.characters;
    scenes = auditRes.scenes;
    audit = auditRes.audit;
    emitTrace("continuity_producer", {
      status: "completed",
      mode: "sandbox",
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - t7Start,
      summary: `制片终审完成：就绪评分 ${audit.score}/100 · 自动自愈 ${audit.autoFixes.length} 项`,
      highlights: [
        ...auditRes.highlights,
        ...(directorNotes.continuity_producer
          ? [`已记录导演复核关注点：${directorNotes.continuity_producer}`]
          : []),
      ],
      metrics: {
        就绪分: audit.score,
        自愈数: audit.autoFixes.length,
        口型镜数: audit.lipSyncShotCount,
      },
    });
  } else {
    const allShots = episodeDrafts.flatMap((d) => d.shots);
    audit = {
      score: 88,
      passed: true,
      autoFixes: [],
      warnings: [],
      shotCount: allShots.length,
      lipSyncShotCount: allShots.filter(
        (s) => s.needsLipSync !== false && Boolean(s.dialogue?.trim())
      ).length,
      totalDurationSec: Number(
        allShots
          .reduce((acc, s) => acc + (Number(s.estimatedDurationSec) || 8), 0)
          .toFixed(1)
      ),
    };
    emitTrace("continuity_producer", {
      status: "skipped",
      summary: "已按配置跳过制片连续性终审",
    });
  }

  return {
    projectName: analysis.projectName,
    logline: analysis.logline,
    seasonPlan,
    worldContext,
    characters,
    relationships,
    scenes,
    episodeDrafts,
    analysis,
    audit,
    traces,
    pipelineConfig: config,
    mode: anyLive ? "live" : "sandbox",
  };
}
