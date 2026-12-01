import { z } from "zod";
import type {
  CharacterAsset,
  PlannedEpisodeOutline,
  RuntimeSettings,
  SceneAsset,
  ShotSpec,
  WorldContextBible,
} from "@/types/workflow";
import {
  readBookChapterRange,
  sanitizePromptExcerpt,
} from "@/lib/agent/bookIndexer";
import { callOpenAICompatibleJSON } from "@/lib/engine/adapters/llm";
import { getDirectorPreset } from "@/lib/directors/presets";
import type {
  CharacterRelationship,
  EpisodeStoryboardDraft,
  StoryAnalysisReport,
} from "../types";

const LiveEpisodeShotsSchema = z.object({
  shots: z
    .array(
      z.object({
        title: z.string().min(1),
        shotSize: z.enum(["特写", "近景", "中景", "全景", "航拍"]).catch("中景"),
        cameraMove: z
          .enum(["推镜", "拉镜", "左摇", "右摇", "环绕", "固定"])
          .catch("推镜"),
        sceneAlias: z.string().optional(),
        sceneSetting: z.string().optional(),
        cameraAngle: z.string().optional(),
        lensSpec: z.string().optional(),
        lightingSpec: z.string().optional(),
        microExpression: z.string().optional(),
        characterAction: z.string().optional(),
        spatialBlocking: z.string().optional(),
        environmentDetails: z.string().optional(),
        physicalState: z.string().optional(),
        visualPrompt: z.string().min(4),
        motionPrompt: z.string().optional(),
        dialogue: z.string().default(""),
        soundDesign: z.string().optional(),
        cameraNotes: z.string().optional(),
        transitionToNext: z
          .enum(["fade", "dissolve", "smoothleft", "smoothright", "fadeblack", "cut"])
          .optional(),
        needsLipSync: z.boolean().optional(),
        emotion: z
          .enum(["冷静", "愤怒", "低语", "惊愕", "悲伤", "暧昧张力"])
          .catch("冷静"),
        characterAliases: z.array(z.string()).default([]),
        characterOutfits: z.record(z.string()).optional(),
        estimatedDurationSec: z.number().min(5).max(15).catch(8.0),
      })
    )
    .min(1)
    .max(12),
});

function extractDialoguesFromChunk(chunk: string): string[] {
  const quotes: string[] = [];
  const regex = /[“「『"]([^”」』"\n]{4,60})[”」』"]/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(chunk)) !== null) {
    quotes.push(m[1].trim());
  }
  return quotes;
}

function buildDeterministicEpisodeShots(params: {
  outline: PlannedEpisodeOutline;
  excerpt: string;
  characters: CharacterAsset[];
  scenes: SceneAsset[];
  analysis: StoryAnalysisReport;
  directorStyleId?: string;
}): ShotSpec[] {
  const { outline, excerpt, characters, scenes, analysis, directorStyleId } = params;
  const director = getDirectorPreset(directorStyleId);
  const safeExcerpt = sanitizePromptExcerpt(
    excerpt || outline.synopsis || "核心剧情展开"
  );
  const sentences = safeExcerpt
    .split(/(?<=[。！？!?\n])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
  const unitPool = sentences.length > 0 ? sentences : [safeExcerpt];
  const allQuotes = extractDialoguesFromChunk(safeExcerpt);

  const shotSizes: ShotSpec["shotSize"][] = [
    "全景",
    "近景",
    "特写",
    "中景",
    "近景",
    "特写",
    "中景",
    "全景",
  ];
  const cameraMoves: ShotSpec["cameraMove"][] = [
    "推镜",
    "环绕",
    "拉镜",
    "右摇",
    "左摇",
    "推镜",
    "固定",
    "拉镜",
  ];
  const emotions: ShotSpec["emotion"][] = [
    "冷静",
    "暧昧张力",
    "低语",
    "愤怒",
    "惊愕",
    "冷静",
    "愤怒",
    "冷静",
  ];
  const transitions: Array<NonNullable<ShotSpec["transitionToNext"]>> = [
    "fade",
    "dissolve",
    "smoothleft",
    "fade",
    "smoothright",
    "dissolve",
    "fade",
    "fadeblack",
  ];

  const shotCount = Math.max(
    2,
    Math.min(
      10,
      outline.recommendedShots || Math.round((outline.targetDurationSec || 60) / 10)
    )
  );
  const perShotTargetSec = Number(
    Math.min(15, Math.max(5, (outline.targetDurationSec || 60) / shotCount)).toFixed(1)
  );

  const shots: ShotSpec[] = [];
  for (let sIdx = 0; sIdx < shotCount; sIdx++) {
    const beat = analysis.beats[sIdx % Math.max(1, analysis.beats.length)];
    const startU = Math.floor((sIdx / shotCount) * unitPool.length);
    const beatChunk = unitPool
      .slice(startU, Math.min(unitPool.length, startU + 2))
      .join("");
    const snippet = sanitizePromptExcerpt(
      beatChunk || unitPool[sIdx % unitPool.length] || safeExcerpt.slice(0, 120)
    );
    const localQuotes = extractDialoguesFromChunk(snippet);
    const dialogue = sanitizePromptExcerpt(
      localQuotes.slice(0, 2).join(" ") ||
        allQuotes[sIdx % Math.max(1, allQuotes.length)] ||
        (sIdx === shotCount - 1 && outline.cliffhanger
          ? outline.cliffhanger
          : snippet.replace(/[“”「」]/g, "").slice(0, 56))
    );

    const mentionedChars = characters
      .filter((c) => snippet.includes(c.alias))
      .map((c) => c.alias);
    const activeAliases =
      mentionedChars.length > 0
        ? mentionedChars
        : characters.length > 0
          ? [characters[sIdx % characters.length].alias]
          : ["林风"];
    const scene =
      scenes[sIdx % Math.max(1, scenes.length)] ?? {
        id: "scene_fallback",
        alias: "主场景",
        name: "主场景",
        environment: "电影级实拍环境，前后景层次清晰",
        lighting: "实用主光与冷暖轮廓光",
        cameraNotes: "35mm 电影镜头",
        styleTags: "cinematic",
        accentColor: "#06B6D4",
      };

    const shotSize = beat?.suggestedShotSize ?? shotSizes[sIdx % shotSizes.length];
    const cameraMove = cameraMoves[sIdx % cameraMoves.length];
    const emotion = beat?.targetEmotion ?? emotions[sIdx % emotions.length];
    const charMentions = activeAliases.map((a) => `@${a}`).join(" 与 ");

    // Context-aware per-shot wardrobe selection so characters naturally change outfits across scenes!
    const sceneContextText = `${scene.alias} ${scene.name} ${scene.environment} ${snippet}`;
    const characterOutfits: Record<string, string> = {};
    for (const alias of activeAliases) {
      const charObj = characters.find((c) => c.alias === alias);
      const wardrobe = charObj?.outfits ?? [];
      if (wardrobe.length > 1) {
        let pickedIdx = 0;
        if (/(雨夜|暴雨|夜巷|街头|天台|暗访|追踪|潜行|突围|户外|小巷)/.test(sceneContextText)) {
          pickedIdx = Math.min(1, wardrobe.length - 1);
        } else if (/(晚宴|酒会|会所|谈判|拍卖|会议|对峙|走廊|大厅|正式)/.test(sceneContextText)) {
          pickedIdx = Math.min(2, wardrobe.length - 1);
        } else if (/(居家|卧室|客厅|诊所|病房|休息)/.test(sceneContextText)) {
          pickedIdx = wardrobe.length - 1;
        } else {
          // Rotate naturally when scene index advances across episode beats
          pickedIdx = sIdx % wardrobe.length;
        }
        characterOutfits[alias] = wardrobe[pickedIdx].name;
      }
    }
    const primaryChar =
      characters.find((c) => c.alias === activeAliases[0]) ?? characters[0];
    const secondaryChar =
      activeAliases.length >= 2
        ? characters.find((c) => c.alias === activeAliases[1])
        : undefined;
    const charPersonalityAnchor =
      primaryChar?.personalityAnchors ||
      primaryChar?.personality ||
      "神态克制自然、眼神聚焦有戏";
    const fullActionSummary = snippet.slice(0, 180);
    const primaryOutfitDesc =
      primaryChar && characterOutfits[primaryChar.alias]
        ? primaryChar.outfits?.find((o) => o.name === characterOutfits[primaryChar.alias])?.name
        : primaryChar?.outfits?.[0]?.name;
    const secondaryOutfitDesc =
      secondaryChar && characterOutfits[secondaryChar.alias]
        ? secondaryChar.outfits?.find((o) => o.name === characterOutfits[secondaryChar.alias])?.name
        : secondaryChar?.outfits?.[0]?.name;

    const spatialBlocking =
      activeAliases.length >= 2 && secondaryChar
        ? `画面左侧近中景为 @${activeAliases[0]}（身穿${primaryOutfitDesc || "主造型"}，身体右转微侧 25°，右手自然握持/动作与情节呼应：${primaryChar?.signatureProps?.split("、")[0] || "手部微抬发力"}，目光锐利逼视右侧）；画面右侧为 @${activeAliases[1]}（身穿${secondaryOutfitDesc || "主造型"}，面向左侧略偏镜头，${secondaryChar.signatureProps?.split("、")[0] || "手拿随身物品"}，视线迎向对方保持紧张对峙间距）`
        : `@${activeAliases[0]} 位于${shotSize === "全景" ? "画面右侧三分线偏前" : "画面视觉中心略偏三分线"}，身体正面微侧 15°面向镜头与对手方向，视线锐利凝注前方，双手姿态清晰可见（${primaryChar?.signatureProps?.split("、")[0] || "手部保持自然受力与道具接触"}）`;

    const hasRainOrNight = /(雨|夜|雾|风|潮湿|水|巷|霓虹)/.test(sceneContextText);
    const environmentDetails = `前景：虚化的门框/桌面器物或暗调结构边缘建立纵深遮挡；中景：${scene.environment}，人物脚下地面与周围器物材质纹理清晰可触；背景：${hasRainOrNight ? "门窗外夜色街道霓虹虚化光斑、潮湿反光地面与微弱雨丝空气颗粒" : "层次分明的实景墙面、装饰陈设与柔和远景散景"}`;

    const physicalState = hasRainOrNight
      ? `外衣肩部与发丝微带夜色潮气与自然微风动感，布料关节处呈现真实穿着褶皱，随身金属/皮革道具表面映出冷暖环境反光`
      : `衣物肩线与袖口呈现自然日常穿着褶皱，皮肤毛孔纹理清晰无磨皮，发丝自然垂落，随身道具佩戴稳固真实`;

    const sceneSetting = `${scene.environment}；${scene.lighting}`;
    const cameraAngle =
      shotSize === "特写"
        ? "平视微仰特写，人物居画面居中偏上三分线，正面略偏15度强化眼神、咬肌与唇部张力"
        : shotSize === "近景"
          ? "平视过肩/对切近景（OTS）三分构图，前景虚化环境元素突出人物五官微表情、口型与手部动作"
          : shotSize === "全景"
            ? "平视略低机位广角立景，清晰交代人物全身站位比例、脚下地面与三层纵深环境光影层次"
            : "平视标准中景构图，完整保留人物腰部以上肢体语言、双方站位关系与双手持物交互空间";
    const lensSpec =
      shotSize === "特写"
        ? "ARRI Alexa 85mm T1.4 人像特写定焦，极浅景深锐利锁眼与嘴唇，背景奶油化虚化"
        : shotSize === "近景"
          ? "50mm T1.5 电影定焦浅景深，焦点紧锁眼瞳、鼻梁骨相与清晰口型，自然胶片质感"
          : shotSize === "全景"
            ? "24mm~35mm T2.0 宽银幕电影定焦，清晰呈现空间纵深、三层陈设与潮湿反光地面纹理"
            : "35mm T1.8 标准电影定焦，自然浅景深兼顾双人/单人神态、服装肌理与现场道具细节";
    const lightingSpec = `${scene.lighting}；采用伦勃朗实用侧逆光勾勒发丝与肩部轮廓，正面柔和补光保留真实皮肤毛孔、细微纹路与眼瞳高光`;
    const microExpression = `面部肌肉紧扣情绪「${emotion}」物理反应（眉心、眼睑、咬肌与唇线自然微动），契合人物性格视觉锚点：${charPersonalityAnchor}`;

    const estimatedDurationSec = Number(
      Math.min(15.0, Math.max(5.0, perShotTargetSec)).toFixed(1)
    );
    const t1 = Number((estimatedDurationSec * 0.25).toFixed(1));
    const t2 = Number((estimatedDurationSec * 0.82).toFixed(1));
    const characterAction = `0-${t1}s：从首帧定格姿态平稳起势，${charMentions} 稳住站位重心并眼神聚焦目标；${t1}-${t2}s：紧扣原剧动作「${fullActionSummary}」连贯执行手部与身体主线动作，伴随清晰嘴唇开合与真实五官微表情演进完成对白；${t2}-${estimatedDurationSec}s：尾音落定动作收势，目光保持戏剧张力定格承接下镜`;
    const cameraNotes = `${cameraAngle}；${lensSpec}；${cameraMove}平稳运镜，${scene.cameraNotes}`;
    const visualPrompt = `${shotSize}静态单帧电影剧照（${cameraAngle}），#${scene.alias}，${charMentions} 出镜：${spatialBlocking}；当前情节定格瞬间：${fullActionSummary}；${environmentDetails}；物理状态：${physicalState}；五官情绪：${microExpression}；布光与镜头：${lightingSpec}，${lensSpec}`;
    const motionPrompt = `延续首帧同一人物面容、穿着与空间光影，${charMentions} 按时间轴连贯演进动作（${characterAction}），${spatialBlocking}；人物身体与双手道具动作自然流畅、发丝与衣角随运动及微风产生真实物理惯性，情绪微表情由「${emotion}」细微递进且口型自然清晰，摄影机仅执行单一平稳的${cameraMove}，画面连贯零闪烁零变形`;

    shots.push({
      id: `shot_${sIdx + 1}`,
      shotIndex: sIdx + 1,
      title:
        beat?.label.split("·").pop()?.trim() ||
        snippet.replace(/[“”「」《》，。！？\s]/g, "").slice(0, 12) ||
        `分镜 ${sIdx + 1}`,
      shotSize,
      cameraMove,
      sceneAlias: scene.alias,
      sceneSetting,
      cameraAngle: director ? `${director.cameraAngle}；${cameraAngle}` : cameraAngle,
      lensSpec: director ? director.lensSpec : lensSpec,
      lightingSpec: director ? `${director.lightingSpec}；${lightingSpec}` : lightingSpec,
      microExpression,
      characterAction,
      spatialBlocking,
      environmentDetails,
      physicalState,
      visualPrompt: director ? `【${director.name}风格】${visualPrompt}` : visualPrompt,
      motionPrompt: director ? `${motionPrompt}；${director.wanMotionPrompt}` : motionPrompt,
      dialogue,
      soundDesign: "真实场景环境底噪、自然动作拟音(SFX)与克制影视情绪配乐铺底",
      cameraNotes,
      transitionToNext: director
        ? director.preferredTransition
        : transitions[sIdx % transitions.length],
      needsLipSync: Boolean(dialogue && dialogue.trim().length > 0),
      emotion,
      characterAliases: activeAliases,
      characterOutfits:
        Object.keys(characterOutfits).length > 0 ? characterOutfits : undefined,
      estimatedDurationSec,
    });
  }

  return shots;
}

export async function runStoryboardDirectorAgent(params: {
  outlines: PlannedEpisodeOutline[];
  bookId?: string;
  genre: string;
  characters: CharacterAsset[];
  relationships: CharacterRelationship[];
  scenes: SceneAsset[];
  worldContext: WorldContextBible;
  analysis: StoryAnalysisReport;
  directorStyleId?: string;
  settings?: RuntimeSettings;
  signal?: AbortSignal;
}): Promise<{
  episodeDrafts: EpisodeStoryboardDraft[];
  mode: "live" | "sandbox" | "fallback";
  highlights: string[];
}> {
  const {
    outlines,
    bookId,
    genre,
    characters,
    relationships,
    scenes,
    worldContext,
    analysis,
    directorStyleId,
    settings,
    signal,
  } = params;

  const director = getDirectorPreset(directorStyleId);
  const useLive =
    settings?.mode === "live" &&
    Boolean(settings.llm.baseUrl) &&
    Boolean(settings.llm.apiKey) &&
    outlines.length <= 4;

  const episodeDrafts: EpisodeStoryboardDraft[] = [];
  let liveSucceeded = 0;
  let fallbackTriggered = false;

  const charRoster = characters
    .map(
      (c) =>
        `@${c.alias}(${c.role}${c.personalityAnchors ? ` | 视觉性格锚点:${c.personalityAnchors.slice(0, 48)}` : ""})`
    )
    .join("\n");
  const sceneRoster = scenes
    .map((s) => `#${s.alias}(${s.environment.slice(0, 48)} | 光照:${s.lighting.slice(0, 38)})`)
    .join("\n");
  const relSummary = relationships
    .slice(0, 5)
    .map((r) => `@${r.fromAlias}↔@${r.toAlias}: ${r.relation}(${r.tension})`)
    .join("；");

  for (const outline of outlines) {
    if (signal?.aborted) {
      throw new Error("__MANUAL_CANCEL__");
    }

    let excerpt = outline.sourceExcerpt || outline.synopsis;
    const effectiveBookId = outline.bookId ?? bookId;
    if (effectiveBookId && outline.chapterRange) {
      const [startCh, endCh] = outline.chapterRange;
      const chapterText = await readBookChapterRange(
        effectiveBookId,
        startCh,
        endCh,
        4500
      );
      if (chapterText.length > 20) {
        excerpt = sanitizePromptExcerpt(chapterText);
      }
    }

    const hydratedOutline: PlannedEpisodeOutline = {
      ...outline,
      sourceExcerpt: excerpt,
    };

    const shotCount = Math.max(
      2,
      Math.min(
        10,
        outline.recommendedShots ||
          Math.round((outline.targetDurationSec || 60) / 10)
      )
    );

    if (useLive && settings) {
      try {
        const parsed = await callOpenAICompatibleJSON({
          settings: settings.llm,
          maxTokens: 4096,
          systemPrompt: `你是顶级影视短剧分镜导演与视听调度师（分镜导演 Agent）。
${director ? `${director.llmDirective}\n` : ""}请基于上游「剧本分析节拍 + @角色圣经 + #场景光影圣经」，为本集拆解 ${shotCount} 个 **5~15 秒** 极致精细、可让 T2I 与 I2V 严格遵循的工业级分镜：
1. 景别必须有节奏变化（全景立景 → 中近景推进 → 特写情绪爆点），避免连续相同机位跳切。
2. 每镜必须引用已注册的 @角色别名 与 #场景别名，写清：
   - cameraAngle（机位高度+三分/OTS构图）
   - lensSpec（物理焦段与景深锁眼）
   - lightingSpec（主/辅/轮廓光源方向与色温）
   - spatialBlocking（极其关键！精确左右站位、朝向、视线落点及双手持物位置）
   - environmentDetails（前景/中景/背景三层具象陈设材质与天气粒子）
   - physicalState（衣物褶皱、湿痕、发丝风动与道具磨损反光状态）
   - microExpression（眉眼咬肌唇部具体物理微表情）
   - characterAction（0-3s / 3-8s / 8-12s 分时单一连续动作）
   - characterOutfits（如场景变化请从角色多套戏服中指定本镜所穿服装名）
3. visualPrompt 必须只描写第 0 秒静态开场定格画面（禁分屏、禁多时段混写），motionPrompt 必须完整描写从首帧延续至尾帧的时间线动态与单一运镜。
4. 严格输出 JSON：{ "shots": [{ "title", "shotSize", "cameraMove", "sceneAlias", "sceneSetting", "spatialBlocking", "environmentDetails", "physicalState", "cameraAngle", "lensSpec", "lightingSpec", "microExpression", "characterAction", "visualPrompt", "motionPrompt", "dialogue", "soundDesign", "cameraNotes", "transitionToNext", "needsLipSync", "emotion", "characterAliases", "characterOutfits", "estimatedDurationSec" }] }`,
          userPrompt: `集数：${outline.code}《${outline.title}》（目标总时长 ${outline.targetDurationSec}s，拆解 ${shotCount} 镜）
题材与世界观：${genre} / ${worldContext.era} / ${worldContext.visualStyle}
核心节拍：${analysis.beats.map((b) => `${b.beatIndex}.${b.label}`).join(" → ")}
人物关系：${relSummary || "多角色强博弈"}
已锁定 @角色圣经：
${charRoster}
已锁定 #场景圣经：
${sceneRoster}
本集原文/大纲：
${excerpt.slice(0, 4200)}`,
          schema: LiveEpisodeShotsSchema,
        });

        const shots: ShotSpec[] = parsed.shots.map((s, idx) => {
          // Ensure per-shot contextual wardrobe is populated even if Live LLM omitted characterOutfits
          const autoOutfits: Record<string, string> = { ...(s.characterOutfits ?? {}) };
          for (const alias of s.characterAliases) {
            if (autoOutfits[alias]) continue;
            const charObj = characters.find((c) => c.alias === alias);
            const wardrobe = charObj?.outfits ?? [];
            if (wardrobe.length > 1) {
              const ctx = `${s.sceneSetting ?? ""} ${s.environmentDetails ?? ""} ${s.visualPrompt}`;
              let pickedIdx = idx % wardrobe.length;
              if (/(雨夜|暴雨|夜巷|街头|天台|暗访|追踪|潜行|突围|户外|小巷)/.test(ctx)) {
                pickedIdx = Math.min(1, wardrobe.length - 1);
              } else if (/(晚宴|酒会|会所|谈判|拍卖|会议|对峙|走廊|大厅|正式)/.test(ctx)) {
                pickedIdx = Math.min(2, wardrobe.length - 1);
              } else if (/(居家|卧室|客厅|诊所|病房|休息)/.test(ctx)) {
                pickedIdx = wardrobe.length - 1;
              }
              autoOutfits[alias] = wardrobe[pickedIdx].name;
            }
          }
          return {
            ...s,
            id: `shot_${idx + 1}`,
            shotIndex: idx + 1,
            characterOutfits:
              Object.keys(autoOutfits).length > 0 ? autoOutfits : undefined,
            needsLipSync:
              s.needsLipSync ?? Boolean(s.dialogue && s.dialogue.trim().length > 0),
            estimatedDurationSec: Number(
              Math.min(15, Math.max(5, s.estimatedDurationSec || 8)).toFixed(1)
            ),
          };
        });
        episodeDrafts.push({ outline: hydratedOutline, shots });
        liveSucceeded++;
        continue;
      } catch {
        fallbackTriggered = true;
      }
    }

    const shots = buildDeterministicEpisodeShots({
      outline: hydratedOutline,
      excerpt,
      characters,
      scenes,
      analysis,
      directorStyleId,
    });
    episodeDrafts.push({ outline: hydratedOutline, shots });
  }

  const totalShots = episodeDrafts.reduce((acc, ep) => acc + ep.shots.length, 0);
  const totalSec = episodeDrafts
    .reduce(
      (acc, ep) =>
        acc + ep.shots.reduce((s, sh) => s + (sh.estimatedDurationSec || 8), 0),
      0
    )
    .toFixed(1);

  const mode: "live" | "sandbox" | "fallback" =
    liveSucceeded === episodeDrafts.length && useLive
      ? "live"
      : fallbackTriggered
        ? "fallback"
        : "sandbox";

  return {
    episodeDrafts,
    mode,
    highlights: [
      `为 ${episodeDrafts.length} 集编排 ${totalShots} 组 5–15s 工业分镜骨架（合计 ${totalSec}s）`,
      `已绑定 ${characters.length} 位 @角色 与 ${scenes.length} 组 #场景 机位焦段调度`,
      director
        ? `全程注入「${director.name}」镜头语言与 ${director.preferredTransition} 转场节奏`
        : "已配置景别递进与分时单一主动作调度（0-3s / 3-8s / 8-12s）",
    ],
  };
}
