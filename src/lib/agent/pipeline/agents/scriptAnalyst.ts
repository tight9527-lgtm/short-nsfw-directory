import { z } from "zod";
import type {
  DramaSeasonPlan,
  RuntimeSettings,
  ShotSpec,
  WorldContextBible,
} from "@/types/workflow";
import { planDramaStructure } from "@/lib/agent/seasonPlanner";
import { callOpenAICompatibleJSON } from "@/lib/engine/adapters/llm";
import {
  getDirectorPreset,
  mergeWorldContextWithDirector,
} from "@/lib/directors/presets";
import type {
  MultiAgentPipelineParams,
  StoryAnalysisReport,
  StoryBeat,
} from "../types";

const LiveScriptAnalysisSchema = z.object({
  projectName: z.string().min(1),
  logline: z.string().min(4),
  openingHook: z.string().min(4),
  coreConflict: z.string().min(4),
  pacingArc: z.string().default("3秒强钩子立局 → 冲突升级 → 中段反转 → 悬念收尾"),
  themes: z.array(z.string()).default([]),
  beats: z
    .array(
      z.object({
        beatIndex: z.number().int().min(1),
        label: z.string().min(1),
        phase: z
          .enum(["hook", "escalation", "turning_point", "climax", "cliffhanger"])
          .catch("escalation"),
        summary: z.string().min(4),
        conflict: z.string().default("核心矛盾推进"),
        targetEmotion: z
          .enum(["冷静", "愤怒", "低语", "惊愕", "悲伤", "暧昧张力"])
          .catch("冷静"),
        suggestedShotSize: z
          .enum(["特写", "近景", "中景", "全景", "航拍"])
          .catch("中景"),
      })
    )
    .min(2)
    .max(10),
  worldContext: z.object({
    era: z.string().min(1),
    atmosphere: z.string().min(1),
    visualStyle: z.string().min(1),
    colorPalette: z.string().min(1),
    narrativeTone: z.string().min(1),
    dialogueStyle: z.string().min(1),
    soundscape: z.string().min(1),
  }),
});

export function buildDeterministicWorldContext(
  novelText: string,
  genre: string
): WorldContextBible {
  const sample = novelText.slice(0, 20000);
  const hasRain = /(雨|雷|雾|夜|暗)/.test(sample);
  const isHistorical = /仙侠|古风|玄幻|修仙/.test(genre);
  const isUrban = /都市|复仇|商战|豪门|动作|悬疑/.test(genre);
  const isAnime = /漫剧|二次元/.test(genre);
  const isGroundedStreetUrban =
    /(酒店|旅馆|学院|大学|派出所|服务生|打工|街道|胡同|老城区|医院|工地)/.test(
      sample
    ) && !/(董事会|股权|拍卖厅|百亿财团)/.test(sample);

  if (isHistorical) {
    return {
      era: "架空东方古装写实世界 · 江湖宗门时代",
      atmosphere: hasRain
        ? "阴云微雨、克制苍茫的东方武侠写实氛围"
        : "山雾氤氲、真实质朴的东方实拍古装氛围",
      visualStyle:
        "电影级实拍古装摄影质感，35mm 胶片颗粒与真实棉麻丝绸肌理",
      colorPalette: "低饱和度墨青 + 月白 + 自然泥土灰",
      narrativeTone: "强反转、强宿命钩子，每集结尾留高燃悬念",
      dialogueStyle: "克制凌厉、句句带锋芒",
      soundscape: "古琴低鸣、衣袂风声与真实环境自然音",
    };
  }
  if (isGroundedStreetUrban) {
    return {
      era: "当代中国真实都市街区 · 大学城与市井老城",
      atmosphere: "充满烟火气与暗涌危机的现实主义都市夜景张力",
      visualStyle:
        "写实电影实拍质感（ARRI Alexa 35mm 镜头，真实皮肤毛孔、日常衣物褶皱与街头自然光影，无磨皮无动漫感）",
      colorPalette: "暖钨丝灯琥珀 + 街区冷青夜色 + 真实自然肤色",
      narrativeTone: "接地气强节奏反转，生活化细节与高能冲突交织",
      dialogueStyle: "自然口语化、鲜活接地气、暗藏机锋与情绪拉扯",
      soundscape: "城市夜街车流、小酒店前台环境音、脚步与紧张低频铺底",
    };
  }
  if (isUrban) {
    return {
      era: "当代中国一线都市现实职场",
      atmosphere: "高压现实博弈、克制情绪与暗流涌动张力",
      visualStyle:
        "现实主义都市电影实拍质感（35mm 电影镜头，真实自然肤质与高对比实用光影，无网红磨皮）",
      colorPalette: "沉稳炭灰 + 暖金室内实用光 + 深夜冷蓝",
      narrativeTone: "快节奏强冲突反转，3秒入戏、15秒反转",
      dialogueStyle: "短促犀利、贴近真实职场与生活口吻",
      soundscape: "城市夜景环境底噪、低频悬疑脉动与写实动作音效",
    };
  }
  if (isAnime) {
    return {
      era: "近未来星穹机甲 / 异能学院世界",
      atmosphere: "高燃热血、能量爆发与视觉冲击感",
      visualStyle: "2.5D 高精赛璐璐厚涂动画电影质感，华丽粒子特效",
      colorPalette: "星芒钴蓝 + 极光紫 + 炽白高光",
      narrativeTone: "高密度动作卡点，分镜构图夸张富有漫画张力",
      dialogueStyle: "鲜明二次元张力台词，情绪起伏强烈",
      soundscape: "合成器交响史诗配乐 + 能量充能与机械音效",
    };
  }
  return {
    era: "当代都市暗夜悬疑实景",
    atmosphere: hasRain
      ? "潮湿雨夜、真实街灯倒影与危险悬疑氛围"
      : "冷峻写实的现实主义悬疑电影氛围",
    visualStyle:
      "写实黑色电影实拍质感（35mm 变形镜头，真实皮肤与布料质感，实用环境布光）",
    colorPalette: "深曜黑 + 街头冷青 + 暖色路灯高光",
    narrativeTone: "强悬疑倒计时驱动，信息差反转紧凑",
    dialogueStyle: "冷静克制、真实自然、自带危机紧迫感",
    soundscape: "雨夜街景底噪、低频氛围垫音与细腻环境声",
  };
}

function inferBeatEmotion(text: string, idx: number, total: number): ShotSpec["emotion"] {
  if (/(怒|滚|敢|杀|摔|砸|厉声|冷喝|混账|逼|拍案)/.test(text)) return "愤怒";
  if (/(震惊|惊愕|呆住|瞪大|竟然|怎么可能|突然|脸色一变)/.test(text)) return "惊愕";
  if (/(泪|哭|哽咽|心痛|悲|遗憾|失落|沉默|垂眸)/.test(text)) return "悲伤";
  if (/(低声|耳边|贴近|轻笑|唇|呼吸|暧昧|挑眉|靠近)/.test(text)) return "暧昧张力";
  if (/(悄悄|轻声|暗中|低语|密谋|小声)/.test(text)) return "低语";
  if (idx === total - 1) return "惊愕";
  return "冷静";
}

function buildDeterministicAnalysis(
  cleanText: string,
  genre: string,
  title: string | undefined,
  bookTitle: string | undefined,
  beatCount: number
): StoryAnalysisReport {
  const sentences = cleanText
    .split(/(?<=[。！？!?\n])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
  const paragraphs = cleanText
    .split(/\r?\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const projectName =
    title?.trim() ||
    bookTitle?.trim() ||
    `${(paragraphs[0]?.replace(/[《》#\s]/g, "").slice(0, 14) || "小说改编短剧")} · ${genre.slice(0, 4)}`;

  const count = Math.max(3, Math.min(8, beatCount));
  const phases: StoryBeat["phase"][] = [
    "hook",
    "escalation",
    "turning_point",
    "climax",
    "cliffhanger",
  ];
  const shotSizes: ShotSpec["shotSize"][] = [
    "全景",
    "中景",
    "近景",
    "特写",
    "近景",
    "特写",
  ];
  const phaseLabels: Record<StoryBeat["phase"], string> = {
    hook: "黄金3秒入局钩子",
    escalation: "矛盾施压升级",
    turning_point: "信息差反转转折",
    climax: "核心交锋高潮",
    cliffhanger: "悬念定格留钩",
  };

  const beats: StoryBeat[] = [];
  for (let i = 0; i < count; i++) {
    const start = Math.floor((i / count) * sentences.length);
    const chunk =
      sentences.slice(start, Math.max(start + 1, start + 2)).join("") ||
      cleanText.slice(0, 90);
    const phase =
      i === 0
        ? "hook"
        : i === count - 1
          ? "cliffhanger"
          : phases[Math.min(3, Math.floor((i / (count - 1)) * 3) + 1)];
    beats.push({
      beatIndex: i + 1,
      label: `${phaseLabels[phase]} · ${chunk.replace(/[“”「」《》，。！？\s]/g, "").slice(0, 10) || `节拍${i + 1}`}`,
      phase,
      summary: chunk.slice(0, 95),
      conflict:
        phase === "hook"
          ? "开篇立住环境压迫与主角处境异常"
          : phase === "turning_point"
            ? "隐藏筹码或身份反差突然浮现"
            : phase === "climax"
              ? "人物立场正面对撞，张力推至顶点"
              : phase === "cliffhanger"
                ? "关键悬念或反击指令落地，勾住下集"
                : "对手试探与危机步步紧逼",
      targetEmotion: inferBeatEmotion(chunk, i, count),
      suggestedShotSize: shotSizes[i % shotSizes.length],
    });
  }

  const themes: string[] = [];
  if (/(复仇|清算|筹码|反击)/.test(cleanText)) themes.push("隐忍反击");
  if (/(保镖|护卫|打斗|交手|身手)/.test(cleanText)) themes.push("高能动作");
  if (/(悬疑|真相|秘密|契约|卧底)/.test(cleanText)) themes.push("悬疑反转");
  if (/(情感|心动|暧昧|守护|旧爱)/.test(cleanText)) themes.push("情感拉扯");
  if (/(修仙|宗门|灵气|剑|古风)/.test(cleanText)) themes.push("东方奇幻");
  if (themes.length === 0) themes.push("高张力微短剧", "强反转叙事");

  return {
    projectName,
    logline: `${projectName}：围绕「${beats[0]?.summary.slice(0, 34) || genre}」引爆高密度冲突与宿命反转。`,
    openingHook: beats[0]?.summary.slice(0, 68) || cleanText.slice(0, 68),
    coreConflict: beats[Math.floor(beats.length / 2)]?.summary.slice(0, 72) || "多方势力交锋与身份博弈",
    pacingArc: `共 ${count} 拍递进结构：开篇钩子 → 施压升级 → 信息差反转 → 正面高潮 → 悬念收尾`,
    themes,
    beats,
  };
}

export async function runScriptAnalystAgent(params: {
  input: MultiAgentPipelineParams;
  cleanText: string;
  targetDurationSec: number;
  settings?: RuntimeSettings;
}): Promise<{
  seasonPlan: DramaSeasonPlan;
  analysis: StoryAnalysisReport;
  worldContext: WorldContextBible;
  mode: "live" | "sandbox" | "fallback";
  highlights: string[];
}> {
  const { input, cleanText, targetDurationSec, settings } = params;
  const director = getDirectorPreset(input.directorStyleId);

  const seasonPlan = await planDramaStructure({
    novelText: cleanText,
    genre: input.genre,
    targetEpisodeDurationSec: targetDurationSec,
    bookIndex: input.bookIndex,
    episodeCountOverride: input.episodeCount,
    shotsPerEpisodeOverride: input.shotsPerEpisode,
    settings,
  });

  const targetBeats =
    input.shotsPerEpisode ??
    seasonPlan.outlines[0]?.recommendedShots ??
    Math.max(3, Math.min(8, Math.round(targetDurationSec / 10)));

  const baseWorld =
    input.existingWorldContext ??
    buildDeterministicWorldContext(cleanText, input.genre);

  if (
    settings?.mode === "live" &&
    settings.llm.baseUrl &&
    settings.llm.apiKey
  ) {
    try {
      const parsed = await callOpenAICompatibleJSON({
        settings: settings.llm,
        systemPrompt: `你是顶级影视短剧总编剧与剧本结构分析师（剧本分析 Agent）。
${director ? `${director.llmDirective}\n` : ""}请深度剖析小说/剧本正文，只聚焦「故事内核、黄金3秒钩子、矛盾曲线、${targetBeats}个分镜戏剧节拍、全剧世界观语境圣经」，绝不混写琐碎镜头参数。严格输出合法 JSON：
{
  "projectName": "极具网感与电影感的剧名",
  "logline": "一句话核心卖点（30~60字）",
  "openingHook": "开篇前3秒抓人钩子事件",
  "coreConflict": "全剧核心人物/利益/情感矛盾",
  "pacingArc": "节奏推进曲线说明",
  "themes": ["关键词1", "关键词2"],
  "beats": [
    {
      "beatIndex": 1,
      "label": "节拍标题",
      "phase": "hook|escalation|turning_point|climax|cliffhanger",
      "summary": "该节拍核心剧情推进（30~70字）",
      "conflict": "该节拍具体矛盾点",
      "targetEmotion": "冷静|愤怒|低语|惊愕|悲伤|暧昧张力",
      "suggestedShotSize": "特写|近景|中景|全景|航拍"
    }
  ],
  "worldContext": {
    "era": "时代与世界观背景",
    "atmosphere": "全局环境与情绪氛围",
    "visualStyle": "视觉画风与实拍电影质感",
    "colorPalette": "全剧统一三色基调",
    "narrativeTone": "叙事语境与剪辑节奏",
    "dialogueStyle": "台词语境与说话风格",
    "soundscape": "环境音与配乐语境"
  }
}`,
        userPrompt: `剧名偏好：${input.title || "自动命名"}
题材：${input.genre}
规划规模：${seasonPlan.totalSeasons} 季 × ${seasonPlan.totalEpisodes} 集（每集 ${targetDurationSec}s，约 ${targetBeats} 拍）
原文正文：
${cleanText.slice(0, 6500)}`,
        schema: LiveScriptAnalysisSchema,
      });

      const worldContext = director
        ? mergeWorldContextWithDirector(parsed.worldContext, director)
        : parsed.worldContext;
      const analysis: StoryAnalysisReport = {
        projectName: input.title?.trim() || parsed.projectName,
        logline: parsed.logline,
        openingHook: parsed.openingHook,
        coreConflict: parsed.coreConflict,
        pacingArc: parsed.pacingArc,
        themes: parsed.themes,
        beats: parsed.beats.map((b, i) => ({ ...b, beatIndex: i + 1 })),
      };

      return {
        seasonPlan,
        analysis,
        worldContext,
        mode: "live",
        highlights: [
          `规划 ${seasonPlan.totalSeasons} 季 × ${seasonPlan.totalEpisodes} 集（每集 ${targetDurationSec}s）`,
          `拆解 ${analysis.beats.length} 幕核心戏剧节拍 · 主题：${analysis.themes.slice(0, 3).join("/")}`,
          `锁定世界观：${worldContext.era}${director ? ` · 导演定向：${director.name}` : ""}`,
        ],
      };
    } catch {
      const analysis = buildDeterministicAnalysis(
        cleanText,
        input.genre,
        input.title,
        input.bookIndex?.title,
        targetBeats
      );
      const worldContext = director
        ? mergeWorldContextWithDirector(baseWorld, director)
        : baseWorld;
      return {
        seasonPlan,
        analysis,
        worldContext,
        mode: "fallback",
        highlights: [
          `规划 ${seasonPlan.totalSeasons} 季 × ${seasonPlan.totalEpisodes} 集（每集 ${targetDurationSec}s）`,
          `提炼 ${analysis.beats.length} 拍戏剧结构（Live LLM 超时/失败，已自动平滑降级精修）`,
          `锁定语境：${worldContext.era}${director ? ` · 导演定向：${director.name}` : ""}`,
        ],
      };
    }
  }

  const analysis = buildDeterministicAnalysis(
    cleanText,
    input.genre,
    input.title,
    input.bookIndex?.title,
    targetBeats
  );
  const worldContext = director
    ? mergeWorldContextWithDirector(baseWorld, director)
    : baseWorld;

  return {
    seasonPlan,
    analysis,
    worldContext,
    mode: "sandbox",
    highlights: [
      `规划 ${seasonPlan.totalSeasons} 季 × ${seasonPlan.totalEpisodes} 集（每集 ${targetDurationSec}s）`,
      `提炼 ${analysis.beats.length} 拍戏剧结构 · 钩子：${analysis.openingHook.slice(0, 26)}`,
      `锁定语境：${worldContext.era}${director ? ` · 导演定向：${director.name}` : ""}`,
    ],
  };
}
