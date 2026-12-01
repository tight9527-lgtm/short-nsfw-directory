import { z } from "zod";
import type {
  DramaSeasonPlan,
  PlannedEpisodeOutline,
  RuntimeSettings,
  SeasonPlan,
} from "@/types/workflow";
import { callOpenAICompatibleJSON } from "@/lib/engine/adapters/llm";
import {
  isStrictChapterHeading,
  isStrictVolumeHeading,
  type BookIndexMeta,
} from "./bookIndexer";

export interface PlanDramaStructureParams {
  novelText: string;
  genre: string;
  /** Desired duration per episode in seconds (e.g., 30, 60, 90, 120, 180) */
  targetEpisodeDurationSec: number;
  /** Optional indexed full-book metadata (for multi-hundred / multi-thousand chapter novels) */
  bookIndex?: BookIndexMeta;
  /** Optional explicit override — omitted when Agent decides freely */
  maxSeasonsOverride?: number;
  episodeCountOverride?: number;
  shotsPerEpisodeOverride?: number;
  settings?: RuntimeSettings;
}

const LiveSeasonPlanSchema = z.object({
  rationale: z.string().min(1),
  seasons: z
    .array(
      z.object({
        seasonNumber: z.number().int().min(1),
        title: z.string().min(1),
        arcSummary: z.string().default(""),
        episodes: z
          .array(
            z.object({
              title: z.string().min(1),
              synopsis: z.string().default(""),
              cliffhanger: z.string().default(""),
              recommendedShots: z.number().int().min(2).max(8).optional(),
            })
          )
          .min(1),
      })
    )
    .min(1),
});

interface TextSection {
  heading?: string;
  isVolume: boolean;
  body: string;
}

const CHAPTER_HEADING_RE =
  /^(?:第[一二三四五六七八九十百千0-9]+[章节回集]|(?:Chapter|Episode|Ep\.?)\s*\d+)(.*)$/i;

const SEASON_ARC_NAMES = [
  "暗潮初现 · 破局入场",
  "风暴升级 · 真相撕裂",
  "巅峰对峙 · 宿命反杀",
  "余烬重燃 · 终局清算",
  "龙潜都市 · 锋芒初露",
  "各方云动 · 铁血护道",
  "暗网杀局 · 绝境翻盘",
  "纵横四海 · 终极对决",
];

function splitIntoSections(cleanText: string): {
  sections: TextSection[];
  volumeCount: number;
  chapterCount: number;
} {
  const lines = cleanText.split(/\r?\n/);
  const sections: TextSection[] = [];
  let currentHeading: string | undefined;
  let currentIsVolume = false;
  let buf: string[] = [];
  let volumeCount = 0;
  let chapterCount = 0;

  const flush = () => {
    const body = buf.join("\n").trim();
    if (body || currentHeading) {
      sections.push({
        heading: currentHeading,
        isVolume: currentIsVolume,
        body: body || currentHeading || "",
      });
    }
    buf = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (isStrictVolumeHeading(line)) {
      flush();
      volumeCount++;
      currentHeading = line;
      currentIsVolume = true;
      continue;
    }
    if (isStrictChapterHeading(line)) {
      flush();
      chapterCount++;
      currentHeading = line;
      currentIsVolume = false;
      continue;
    }
    buf.push(line);
  }
  flush();

  return {
    sections: sections.length > 0 ? sections : [{ isVolume: false, body: cleanText }],
    volumeCount,
    chapterCount,
  };
}

function sliceTextEvenly(text: string, count: number): string[] {
  if (count <= 1) return [text];
  const sentences = text
    .split(/(?<=[。！？!?\n])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (sentences.length >= count) {
    const chunks: string[] = [];
    const per = sentences.length / count;
    for (let i = 0; i < count; i++) {
      const start = Math.floor(i * per);
      const end = i === count - 1 ? sentences.length : Math.floor((i + 1) * per);
      chunks.push(sentences.slice(start, Math.max(start + 1, end)).join(""));
    }
    return chunks;
  }

  const step = Math.max(1, Math.ceil(text.length / count));
  const chunks: string[] = [];
  for (let i = 0; i < count; i++) {
    chunks.push(text.slice(i * step, (i + 1) * step) || text.slice(0, step));
  }
  return chunks;
}

function computeRecommendedShots(
  targetEpisodeDurationSec: number,
  override?: number
): number {
  if (typeof override === "number" && override >= 2) {
    return Math.min(8, Math.max(2, Math.round(override)));
  }
  // Micro-drama pacing: average ~15–22s per hero narrative shot-group on DAG canvas,
  // yielding 2 shots (~30s), 3 shots (~60s), 4 shots (~90s), 5 shots (~120s), 6 shots (~180s+)
  if (targetEpisodeDurationSec <= 35) return 2;
  if (targetEpisodeDurationSec <= 70) return 3;
  if (targetEpisodeDurationSec <= 105) return 4;
  if (targetEpisodeDurationSec <= 150) return 5;
  return 6;
}

function buildFullBookSeasonPlan(
  bookIndex: BookIndexMeta,
  targetDur: number,
  params: PlanDramaStructureParams
): DramaSeasonPlan {
  const chapters = bookIndex.chapters;
  const totalChapters = chapters.length;
  const recommendedShots = computeRecommendedShots(
    targetDur,
    params.shotsPerEpisodeOverride
  );

  // Industry short-drama pacing calibration for full-length web novels (~2,800–3,500 chars/chapter):
  // 30s -> ~1.0 chapter/ep, 60s -> ~1.5 ch/ep, 90s -> ~2.0 ch/ep, 120s -> ~3.0 ch/ep, 180s -> ~4.5 ch/ep
  const chaptersPerEpisode =
    targetDur <= 35
      ? 1.0
      : targetDur <= 65
        ? 1.5
        : targetDur <= 95
          ? 2.0
          : targetDur <= 135
            ? 3.0
            : 4.5;

  const naturalEpisodes = Math.max(1, Math.round(totalChapters / chaptersPerEpisode));
  const totalEpisodes =
    typeof params.episodeCountOverride === "number" && params.episodeCountOverride >= 1
      ? Math.max(1, Math.round(params.episodeCountOverride))
      : naturalEpisodes;

  // Standard micro-drama season block: ~60 eps/season for 30-90s, ~45 eps/season for 120s+,
  // or explicit volume structure when >= 2 clean volumes exist
  const targetEpsPerSeason =
    targetDur <= 45 ? 60 : targetDur <= 95 ? 60 : targetDur <= 135 ? 45 : 30;

  let totalSeasons: number;
  if (
    typeof params.maxSeasonsOverride === "number" &&
    params.maxSeasonsOverride >= 1
  ) {
    totalSeasons = Math.min(totalEpisodes, Math.round(params.maxSeasonsOverride));
  } else if (
    bookIndex.detectedVolumes >= 2 &&
    bookIndex.detectedVolumes <= 30 &&
    totalEpisodes / bookIndex.detectedVolumes <= targetEpsPerSeason * 1.5
  ) {
    totalSeasons = Math.min(totalEpisodes, bookIndex.detectedVolumes);
  } else {
    totalSeasons = Math.max(1, Math.ceil(totalEpisodes / targetEpsPerSeason));
  }

  const seasons: SeasonPlan[] = [];
  const outlines: PlannedEpisodeOutline[] = [];

  const basePerSeason = Math.floor(totalEpisodes / totalSeasons);
  const remainder = totalEpisodes % totalSeasons;
  let globalEpCursor = 0;

  for (let sIdx = 0; sIdx < totalSeasons; sIdx++) {
    const sNum = sIdx + 1;
    const seasonId = `season_${String(sNum).padStart(2, "0")}`;
    const seasonCode = `S${String(sNum).padStart(2, "0")}`;
    const epCountInSeason = basePerSeason + (sIdx < remainder ? 1 : 0);
    const volTitle = bookIndex.volumeTitles[sIdx];
    const seasonTitle =
      volTitle && volTitle.length <= 28
        ? volTitle
        : `第${sNum}季 · ${SEASON_ARC_NAMES[sIdx % SEASON_ARC_NAMES.length]}`;

    const seasonStartCh = Math.min(
      totalChapters,
      Math.floor((globalEpCursor / totalEpisodes) * totalChapters) + 1
    );
    const seasonEndCh = Math.min(
      totalChapters,
      Math.max(
        seasonStartCh,
        Math.floor(((globalEpCursor + epCountInSeason) / totalEpisodes) * totalChapters)
      )
    );

    const epIds: string[] = [];
    for (let eIdx = 0; eIdx < epCountInSeason; eIdx++) {
      const epNum = eIdx + 1;
      const epId = `${seasonId}_ep_${String(epNum).padStart(2, "0")}`;
      const code = `${seasonCode}E${String(epNum).padStart(2, "0")}`;

      const startCh = Math.min(
        totalChapters,
        Math.floor((globalEpCursor / totalEpisodes) * totalChapters) + 1
      );
      const endCh = Math.min(
        totalChapters,
        Math.max(
          startCh,
          Math.floor(((globalEpCursor + 1) / totalEpisodes) * totalChapters)
        )
      );

      const firstCh = chapters[startCh - 1];
      const lastCh = chapters[endCh - 1] ?? firstCh;
      const epTitle = firstCh?.title || `第${epNum}集`;
      const rangeLabel =
        startCh === endCh ? `第${startCh}章` : `第${startCh}-${endCh}章`;
      const synopsis = `[${rangeLabel}] ${firstCh?.excerpt || epTitle}`.slice(0, 140);
      const cliffhanger =
        lastCh && lastCh !== firstCh
          ? `接续「${lastCh.title}」高能反转待下集揭晓`
          : `「${epTitle}」冲突升级，悬念留待下集揭晓`;

      epIds.push(epId);
      outlines.push({
        id: epId,
        seasonId,
        seasonNumber: sNum,
        seasonCode,
        code,
        title: epTitle,
        synopsis,
        cliffhanger,
        targetDurationSec: targetDur,
        recommendedShots,
        // Keep compact in project.json; full chapter prose loads on-demand via bookId + chapterRange
        sourceExcerpt: firstCh?.excerpt || synopsis,
        chapterRange: [startCh, endCh],
        bookId: bookIndex.bookId,
        materialized: false,
      });

      globalEpCursor++;
    }

    seasons.push({
      id: seasonId,
      seasonNumber: sNum,
      code: seasonCode,
      title: seasonTitle,
      arcSummary: `${seasonTitle}（覆盖第 ${seasonStartCh}-${seasonEndCh} 章 · ${epCountInSeason} 集 · 约 ${Math.round((epCountInSeason * targetDur) / 60)} 分钟）`,
      episodeIds: epIds,
    });
  }

  const totalHours = ((totalEpisodes * targetDur) / 3600).toFixed(1);
  const totalWanChars = (bookIndex.totalChars / 10000).toFixed(1);
  const rationale = params.episodeCountOverride
    ? `全书索引完成（${totalWanChars} 万字 / ${totalChapters} 章，编码 ${bookIndex.encoding.toUpperCase()}），按用户覆盖编排为 ${totalSeasons} 季 × ${totalEpisodes} 集（每集 ${targetDur}s）。`
    : `Agent 解析完整长篇原著《${bookIndex.title}》（共 ${totalWanChars} 万字 · ${totalChapters} 章 · ${bookIndex.encoding.toUpperCase()} 自动解码），按每集 ${targetDur}s 微短剧节奏（约 ${chaptersPerEpisode} 章/集）自主规划全剧为「${totalSeasons} 季 × 共 ${totalEpisodes} 集」（每集 ${recommendedShots} 组核心分镜，全剧总成片约 ${totalHours} 小时），并启用按需物化与本地书库索引零膨胀存储。`;

  return {
    targetEpisodeDurationSec: targetDur,
    totalSeasons,
    totalEpisodes,
    estimatedTotalDurationSec: totalEpisodes * targetDur,
    sourceCharCount: bookIndex.totalChars,
    detectedChapters: totalChapters,
    planningMode: params.episodeCountOverride ? "manual-override" : "auto-agent",
    rationale,
    bookId: bookIndex.bookId,
    sourceEncoding: bookIndex.encoding,
    totalBookChapters: totalChapters,
    chaptersPerEpisode,
    seasons,
    outlines,
  };
}

/**
 * Autonomously determines how many Seasons and how many Episodes a novel or script
 * should be adapted into, driven by story volume/chapter structure, dialogue & plot density,
 * and the requested `targetEpisodeDurationSec`.
 */
export async function planDramaStructure(
  params: PlanDramaStructureParams
): Promise<DramaSeasonPlan> {
  const targetDur = Math.max(15, Math.min(600, Math.round(params.targetEpisodeDurationSec || 60)));

  // Fast full-book path for large multi-chapter novels (e.g. 50 ~ 5,000+ chapters)
  if (
    params.bookIndex &&
    (params.bookIndex.totalChapters >= 20 || params.bookIndex.totalChars >= 40000)
  ) {
    return buildFullBookSeasonPlan(params.bookIndex, targetDur, params);
  }

  const cleanText = params.novelText.trim();
  const charCount = cleanText.replace(/\s+/g, "").length;
  const { sections, volumeCount, chapterCount } = splitIntoSections(cleanText);
  const dialogueMatches = cleanText.match(/[“"「][^”"」]{2,120}[”"」]/g) ?? [];
  const dialogueCount = dialogueMatches.length;

  // 1) Try Live LLM autonomous planner if configured
  if (
    params.settings?.mode === "live" &&
    params.settings.llm.baseUrl &&
    params.settings.llm.apiKey &&
    !params.episodeCountOverride
  ) {
    try {
      const llmPlan = await callOpenAICompatibleJSON({
        settings: params.settings.llm,
        schema: LiveSeasonPlanSchema,
        systemPrompt: `你是资深短剧总编剧与制片 Harness Agent。请根据输入的小说/剧本字数、章回体量、对话冲突密度以及每集目标时长（${targetDur} 秒），自主决定这部剧最合理的「总季数」与「每季分集数」以及每集标题、大纲、集尾悬念钩子和推荐分镜数（2~6）。严格只输出 JSON：{"rationale":"简述为何这样分季分集","seasons":[{"seasonNumber":1,"title":"第1季标题","arcSummary":"本季主线","episodes":[{"title":"分集标题","synopsis":"剧情概要","cliffhanger":"结尾悬念","recommendedShots":3}]}]}`,
        userPrompt: `题材：${params.genre}\n原文有效字数：${charCount} 字，检测到卷/部：${volumeCount}，章/集：${chapterCount}，对话句数：${dialogueCount}。\n每集目标时长：${targetDur} 秒。\n\n原文节选：\n${cleanText.slice(0, 7000)}`,
      });

      const chunks = sliceTextEvenly(
        cleanText,
        llmPlan.seasons.reduce((s, se) => s + se.episodes.length, 0)
      );
      let chunkIdx = 0;
      const seasons: SeasonPlan[] = [];
      const outlines: PlannedEpisodeOutline[] = [];

      for (const se of llmPlan.seasons) {
        const sNum = se.seasonNumber;
        const seasonId = `season_${String(sNum).padStart(2, "0")}`;
        const seasonCode = `S${String(sNum).padStart(2, "0")}`;
        const epIds: string[] = [];

        se.episodes.forEach((ep, idx) => {
          const epNum = idx + 1;
          const epId = `${seasonId}_ep_${String(epNum).padStart(2, "0")}`;
          const code = `${seasonCode}E${String(epNum).padStart(2, "0")}`;
          epIds.push(epId);
          outlines.push({
            id: epId,
            seasonId,
            seasonNumber: sNum,
            seasonCode,
            code,
            title: ep.title,
            synopsis: ep.synopsis || (chunks[chunkIdx] ?? "").slice(0, 120),
            cliffhanger: ep.cliffhanger || "结尾悬念待下集揭晓",
            targetDurationSec: targetDur,
            recommendedShots: computeRecommendedShots(
              targetDur,
              params.shotsPerEpisodeOverride ?? ep.recommendedShots
            ),
            sourceExcerpt: chunks[chunkIdx++] ?? cleanText.slice(0, 200),
            materialized: false,
          });
        });

        seasons.push({
          id: seasonId,
          seasonNumber: sNum,
          code: seasonCode,
          title: se.title,
          arcSummary: se.arcSummary,
          episodeIds: epIds,
        });
      }

      return {
        targetEpisodeDurationSec: targetDur,
        totalSeasons: seasons.length,
        totalEpisodes: outlines.length,
        estimatedTotalDurationSec: outlines.length * targetDur,
        sourceCharCount: charCount,
        detectedChapters: Math.max(chapterCount, sections.length),
        planningMode: "auto-agent",
        rationale: llmPlan.rationale,
        seasons,
        outlines,
      };
    } catch {
      // Fallback to deterministic pacing planner below
    }
  }

  // 2) Deterministic Agent Story-Pacing & Multi-Season Planner
  // Screen-time estimation calibrated for short-drama adaptation:
  // ~4.2 Chinese chars/sec visual+dialogue narrative speed + ~4s per dialogue beat + ~12s per chapter transition
  const narrativeSec =
    charCount / 4.2 + dialogueCount * 4.0 + Math.max(0, chapterCount - 1) * 12;

  const naturalEpisodes = Math.max(
    1,
    Math.min(60, Math.round(narrativeSec / targetDur))
  );

  // If multiple explicit chapters exist and naturalEpisodes < chapterCount for short durations,
  // honor chapter boundaries cleanly
  const chapterAwareEpisodes =
    chapterCount >= 2 && targetDur <= 75
      ? Math.min(60, Math.max(naturalEpisodes, chapterCount))
      : naturalEpisodes;

  const totalEpisodes =
    typeof params.episodeCountOverride === "number" && params.episodeCountOverride >= 1
      ? Math.min(60, Math.max(1, Math.round(params.episodeCountOverride)))
      : chapterAwareEpisodes;

  // Decide Season count dynamically from:
  // (a) Explicit Volume/Part/Season markers in the novel (e.g. 第一卷 / 第二卷)
  // (b) Or natural season arc sizing: shorter episodes pack ~6-10 eps/season, longer episodes ~4-6 eps/season
  const idealEpsPerSeason =
    targetDur <= 45 ? 8 : targetDur <= 90 ? 6 : targetDur <= 150 ? 5 : 4;

  let totalSeasons: number;
  if (
    typeof params.maxSeasonsOverride === "number" &&
    params.maxSeasonsOverride >= 1
  ) {
    totalSeasons = Math.min(totalEpisodes, Math.round(params.maxSeasonsOverride));
  } else if (volumeCount >= 2 && totalEpisodes >= volumeCount) {
    totalSeasons = Math.min(8, volumeCount);
  } else if (totalEpisodes <= idealEpsPerSeason) {
    totalSeasons = 1;
  } else {
    totalSeasons = Math.min(8, Math.ceil(totalEpisodes / idealEpsPerSeason));
  }

  // Distribute episodes across seasons cleanly (respecting volume boundaries when present)
  const volumeGroups: Array<{ title: string; text: string }> = [];
  if (volumeCount >= 2 && totalSeasons === volumeCount) {
    let curTitle = "第1季";
    let curChunks: string[] = [];
    for (const sec of sections) {
      if (sec.isVolume) {
        if (curChunks.length > 0) {
          volumeGroups.push({ title: curTitle, text: curChunks.join("\n") });
        }
        curTitle = sec.heading || `第${volumeGroups.length + 1}季`;
        curChunks = [sec.body];
      } else {
        curChunks.push(sec.heading ? `${sec.heading}\n${sec.body}` : sec.body);
      }
    }
    if (curChunks.length > 0) {
      volumeGroups.push({ title: curTitle, text: curChunks.join("\n") });
    }
  }

  const allExcerpts = sliceTextEvenly(cleanText, totalEpisodes);
  const recommendedShots = computeRecommendedShots(
    targetDur,
    params.shotsPerEpisodeOverride
  );

  const seasons: SeasonPlan[] = [];
  const outlines: PlannedEpisodeOutline[] = [];

  const basePerSeason = Math.floor(totalEpisodes / totalSeasons);
  const remainder = totalEpisodes % totalSeasons;
  let globalCursor = 0;

  for (let sIdx = 0; sIdx < totalSeasons; sIdx++) {
    const sNum = sIdx + 1;
    const seasonId = `season_${String(sNum).padStart(2, "0")}`;
    const seasonCode = `S${String(sNum).padStart(2, "0")}`;
    const epCountInSeason = basePerSeason + (sIdx < remainder ? 1 : 0);
    const volTitle = volumeGroups[sIdx]?.title;
    const seasonTitle =
      volTitle && volTitle.length <= 28
        ? volTitle
        : `第${sNum}季 · ${SEASON_ARC_NAMES[sIdx % SEASON_ARC_NAMES.length]}`;

    const seasonExcerpts = volumeGroups[sIdx]?.text
      ? sliceTextEvenly(volumeGroups[sIdx].text, epCountInSeason)
      : allExcerpts.slice(globalCursor, globalCursor + epCountInSeason);

    const epIds: string[] = [];
    for (let eIdx = 0; eIdx < epCountInSeason; eIdx++) {
      const epNum = eIdx + 1;
      const epId = `${seasonId}_ep_${String(epNum).padStart(2, "0")}`;
      const code = `${seasonCode}E${String(epNum).padStart(2, "0")}`;
      const excerpt =
        seasonExcerpts[eIdx] ?? allExcerpts[globalCursor % allExcerpts.length] ?? cleanText;
      const headingMatch = excerpt.match(CHAPTER_HEADING_RE);
      const rawTitle = headingMatch
        ? headingMatch[0].replace(/\s+/g, " ").slice(0, 18)
        : excerpt
            .replace(/[《》“”「」#\r\n，。！？\s]/g, "")
            .slice(0, 12) || `第${epNum}集`;

      const quotes = excerpt.match(/[“"「]([^”"」]{3,50})[”"」]/g);
      const cliffhanger =
        quotes && quotes.length > 0
          ? quotes[quotes.length - 1].replace(/[“”"「」]/g, "")
          : excerpt.slice(-40).replace(/\r?\n/g, " ").trim();

      epIds.push(epId);
      outlines.push({
        id: epId,
        seasonId,
        seasonNumber: sNum,
        seasonCode,
        code,
        title: rawTitle,
        synopsis: excerpt.replace(/\r?\n/g, " ").slice(0, 160),
        cliffhanger: cliffhanger || "悬念定格，矛盾升级待下集揭晓",
        targetDurationSec: targetDur,
        recommendedShots,
        sourceExcerpt: excerpt,
        materialized: false,
      });
      globalCursor++;
    }

    seasons.push({
      id: seasonId,
      seasonNumber: sNum,
      code: seasonCode,
      title: seasonTitle,
      arcSummary: `${seasonTitle}（共 ${epCountInSeason} 集 · 约 ${Math.round((epCountInSeason * targetDur) / 60)} 分钟）`,
      episodeIds: epIds,
    });
  }

  const totalMin = ((totalEpisodes * targetDur) / 60).toFixed(1);
  const rationale = params.episodeCountOverride
    ? `按用户指定覆盖 ${totalEpisodes} 集，结合每集 ${targetDur}s 编排为 ${totalSeasons} 季（每集 ${recommendedShots} 组核心分镜，总时长约 ${totalMin} 分钟）。`
    : `Agent 解析原文共 ${charCount} 字（检测到 ${volumeCount} 卷 / ${Math.max(1, chapterCount)} 章 / ${dialogueCount} 句对话），按每集 ${targetDur}s 黄金节奏测算有效剧情时长约 ${Math.round(narrativeSec)}s，自主规划为「${totalSeasons} 季 × 共 ${totalEpisodes} 集」（每集 ${recommendedShots} 组核心分镜，总成片约 ${totalMin} 分钟）。`;

  return {
    targetEpisodeDurationSec: targetDur,
    totalSeasons,
    totalEpisodes,
    estimatedTotalDurationSec: totalEpisodes * targetDur,
    sourceCharCount: charCount,
    detectedChapters: Math.max(chapterCount, sections.length),
    planningMode: params.episodeCountOverride ? "manual-override" : "auto-agent",
    rationale,
    seasons,
    outlines,
  };
}
