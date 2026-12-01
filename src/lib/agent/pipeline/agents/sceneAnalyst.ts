import { z } from "zod";
import type {
  RuntimeSettings,
  SceneAsset,
  WorldContextBible,
} from "@/types/workflow";
import { callOpenAICompatibleJSON } from "@/lib/engine/adapters/llm";
import { getDirectorPreset } from "@/lib/directors/presets";
import type { StoryAnalysisReport } from "../types";

const SCENE_ACCENTS = [
  "#06B6D4",
  "#8B5CF6",
  "#EC4899",
  "#14B8A6",
  "#F97316",
  "#38BDF8",
];

const LiveSceneListSchema = z.object({
  scenes: z
    .array(
      z.object({
        name: z.string().min(1),
        alias: z.string().min(1),
        environment: z.string().min(10),
        lighting: z.string().min(8),
        cameraNotes: z.string().min(6),
        styleTags: z
          .string()
          .default("cinematic set design, practical lighting, ARRI Alexa 35mm, 8k"),
      })
    )
    .min(1)
    .max(6),
});

export function extractDeterministicScenes(
  novelText: string,
  genre: string,
  directorStyleId?: string
): SceneAsset[] {
  const sample = novelText.slice(0, 28000);
  const director = getDirectorPreset(directorStyleId);
  const directorLight = director ? `；融合${director.name}光影：${director.lightingSpec}` : "";
  const directorLens = director ? `；${director.lensSpec}` : "";

  const namedScenes: Array<{
    alias: string;
    name: string;
    environment: string;
    lighting: string;
    cameraNotes: string;
  }> = [];

  const namedPatterns: Array<{
    regex: RegExp;
    build: (loc: string) => {
      alias: string;
      name: string;
      environment: string;
      lighting: string;
      cameraNotes: string;
    };
  }> = [
    {
      regex: /([\u4e00-\u9fa5]{2,4}(?:酒店|宾馆|饭店))/,
      build: (loc) => ({
        alias: loc,
        name: `${loc}大堂与夜色走廊`,
        environment: `都市夜色下的${loc}门厅、前台大理石台面与深邃铺毯走廊，前景玻璃旋转门映出雨后霓虹车流`,
        lighting: `3200K 暖金室内壁灯主光 + 门外 5600K 霓虹冷蓝街光逆射，高戏剧明暗比${directorLight}`,
        cameraNotes: `35mm 电影跟拍镜头，走廊纵深一点透视与浅景深过肩特写${directorLens}`,
      }),
    },
    {
      regex: /([\u4e00-\u9fa5]{2,4}(?:学院|大学|中学))/,
      build: (loc) => ({
        alias: `${loc}外街`,
        name: `${loc}周边商业夜街`,
        environment: `${loc}外霓虹商街、梧桐树影、沿街店铺招牌与湿润柏油路面，车流光轨营造烟火与暗涌危机并存的空间纵深`,
        lighting: `路灯 3000K 琥珀顶光与沿街冷青招牌反射补光，电影级夜景层次${directorLight}`,
        cameraNotes: `50mm 变形宽银幕手持跟拍，前景行人虚化突出主角眼神焦点${directorLens}`,
      }),
    },
    {
      regex: /([\u4e00-\u9fa5]{2,4}(?:大厦|集团|公司|银行|会所))/,
      build: (loc) => ({
        alias: loc,
        name: `${loc}顶层办公/接待厅`,
        environment: `${loc}全景落地窗俯瞰城市霓虹天际线，冷冽深灰石材桌面、真皮座椅与暗色金属隔断构成高压空间`,
        lighting: `4800K 冷白顶部柔光配合落地窗夜景冷蓝轮廓光，玻璃幕墙反光勾勒人物侧影${directorLight}`,
        cameraNotes: `35mm 稳定器横移与低机位仰拍，强化职场权力压迫感${directorLens}`,
      }),
    },
  ];

  for (const np of namedPatterns) {
    const match = sample.match(np.regex);
    if (match && !namedScenes.some((s) => s.alias === match[1])) {
      namedScenes.push(np.build(match[1]));
    }
  }

  const candidates: Array<{
    keyword: RegExp;
    alias: string;
    name: string;
    environment: string;
    lighting: string;
    cameraNotes: string;
  }> = [
    {
      keyword: /(天台|高楼|楼顶|大厦|屋顶)/,
      alias: "雨夜天台",
      name: "都市高楼天台",
      environment:
        "摩天楼潮湿水泥天台，前景铁丝护栏与积水反光，中景孤立人物对峙，背景城市霓虹天际线与细雨薄雾",
      lighting: `5600K 冷青天空散射光 + 霓虹洋红边缘轮廓逆光，雨丝高光清晰可见${directorLight}`,
      cameraNotes: `35mm 变形宽银幕，浅景深霓虹散景与低机位仰拍${directorLens}`,
    },
    {
      keyword: /(大殿|宫殿|皇宫|宗门|断崖|山崖|古庙|竹林|客栈)/,
      alias: "云海古殿",
      name: "东方云海古殿",
      environment:
        "斑驳青石巨柱、悬空飞檐与缭绕山间云雾，前景飘动幔帐与石阶苔藓，远景层峦叠嶂",
      lighting: `破云 4200K 晨昏金光柱 + 冷玉青雾体积丁达尔光，真实自然肌理${directorLight}`,
      cameraNotes: `史诗宽画幅低机位慢速推轨，保留空间宏大留白${directorLens}`,
    },
    {
      keyword: /(宴会|大厅|酒店|会所|办公室|会议室|豪宅|走廊|客厅|卧室)/,
      alias: "奢华夜厅",
      name: "暗调室内夜厅",
      environment:
        "全景落地窗夜景、低垂暖色吊灯、深木色饰面与暗红丝绒走廊，前景酒杯/文件道具层次丰富",
      lighting: `3200K 暖金实用主光叠加窗外 6000K 冷蓝夜景对比，伦勃朗电影明暗比${directorLight}`,
      cameraNotes: `50mm T1.5 电影近景与过肩环绕跟拍${directorLens}`,
    },
    {
      keyword: /(实验室|基地|机库|控制室|暗室|地下|街道|酒吧|咖啡|巷|码头|仓库)/,
      alias: "霓虹暗巷",
      name: "都市霓虹夜巷",
      environment:
        "湿漉漉的都市暗巷与金属管道通道，墙面霓虹灯牌反光与微弱蒸汽雾气，前后景纵深极具悬疑压迫感",
      lighting: `低照度幽蓝冷光 + 局部警示红/琥珀实用点光源交织${directorLight}`,
      cameraNotes: `手持微抖纪实电影感，动作跟拍与微距特写切换${directorLens}`,
    },
  ];

  const matched = candidates
    .filter((c) => c.keyword.test(sample))
    .filter((c) => !namedScenes.some((n) => n.alias === c.alias))
    .slice(0, Math.max(1, 5 - namedScenes.length));

  const combined = [...namedScenes, ...matched].slice(0, 5);
  const chosen =
    combined.length > 0
      ? combined
      : /仙侠|古风|玄幻/.test(genre)
        ? [candidates[1], candidates[3]]
        : /都市|豪门|复仇|动作/.test(genre)
          ? [candidates[2], candidates[0]]
          : [candidates[0], candidates[3]];

  return chosen.map((c, idx) => ({
    id: `scene_agent_${idx + 1}`,
    alias: c.alias,
    name: c.name,
    environment: c.environment,
    lighting: c.lighting,
    cameraNotes: c.cameraNotes,
    styleTags:
      director?.fluxStylePrompt ||
      "consistent cinematic set design, practical lighting, ARRI Alexa 35mm, 8k",
    accentColor: SCENE_ACCENTS[idx % SCENE_ACCENTS.length],
  }));
}

export async function runSceneAnalystAgent(params: {
  sampleText: string;
  genre: string;
  analysis: StoryAnalysisReport;
  worldContext: WorldContextBible;
  existingScenes?: SceneAsset[];
  directorStyleId?: string;
  settings?: RuntimeSettings;
}): Promise<{
  scenes: SceneAsset[];
  mode: "live" | "sandbox" | "fallback";
  highlights: string[];
}> {
  const {
    sampleText,
    genre,
    analysis,
    worldContext,
    existingScenes = [],
    directorStyleId,
    settings,
  } = params;

  const director = getDirectorPreset(directorStyleId);
  const deterministic = extractDeterministicScenes(
    sampleText,
    genre,
    directorStyleId
  );

  if (
    settings?.mode === "live" &&
    settings.llm.baseUrl &&
    settings.llm.apiKey
  ) {
    try {
      const parsed = await callOpenAICompatibleJSON({
        settings: settings.llm,
        maxTokens: 2800,
        systemPrompt: `你是影视短剧首席美术指导与物理光影氛围设计师（场景分析 Agent，直接服务于 Qwen-Image / Flux 场景锚定）。
${director ? `${director.llmDirective}\n` : ""}请根据剧本节拍与世界观，提炼 2~6 个极度精细、可复用的 #场景光影圣经：
1. environment（80~160字）：必须严格拆解为「具体建筑格局与年代质感 + 前景遮挡与道具 + 中景主交互家具/墙地面材质(如湿滑大理石/剥落绿漆/斑驳青砖) + 背景远景/窗外景深 + 天气空气颗粒(雨丝/蒸汽/尘埃/霓虹倒影)」，绝不使用空泛形容词。
2. lighting（50~100字）：必须写明物理主光方向、辅光与轮廓逆光方向、精确色温（如 3200K 暖钨丝 / 5600K 冷青天光）、地面或玻璃漫反射与三色电影调色基调。
3. cameraNotes（35~70字）：写清适合该空间的电影焦段（如 24mm/35mm/50mm/85mm）、景深透视与机位动线走位特征。
严格输出 JSON：
{
  "scenes": [
    { "name": "完整场景名", "alias": "简短别名不带#", "environment": "...", "lighting": "...", "cameraNotes": "...", "styleTags": "..." }
  ]
}`,
        userPrompt: `剧名：${analysis.projectName}
题材与色板：${genre} / ${worldContext.colorPalette} / ${worldContext.atmosphere}
核心戏剧节拍：
${analysis.beats.map((b) => `${b.beatIndex}. ${b.label}: ${b.summary}`).join("\n")}
原文节选：
${sampleText.slice(0, 6000)}`,
        schema: LiveSceneListSchema,
      });

      const liveScenes: SceneAsset[] = parsed.scenes.map((s, idx) => ({
        id: `scene_live_${idx + 1}`,
        alias: s.alias.replace(/^#/, ""),
        name: s.name,
        environment: s.environment,
        lighting: s.lighting,
        cameraNotes: s.cameraNotes,
        styleTags: s.styleTags,
        accentColor: SCENE_ACCENTS[idx % SCENE_ACCENTS.length],
      }));

      const merged = mergeScenes(existingScenes, liveScenes);
      return {
        scenes: merged,
        mode: "live",
        highlights: [
          `构建 ${merged.length} 组物理光影与空间陈设场景圣经`,
          `核心场景：${merged.map((s) => `#${s.alias}`).join("、")}`,
          `色板与光比已与「${director ? `${director.name}风格` : worldContext.colorPalette.slice(0, 18)}」对齐`,
        ],
      };
    } catch {
      const merged = mergeScenes(existingScenes, deterministic);
      return {
        scenes: merged,
        mode: "fallback",
        highlights: [
          `已平滑降级为物理光影场景引擎，输出 ${merged.length} 组场景圣经`,
          `核心场景：${merged.map((s) => `#${s.alias}`).join("、")}`,
        ],
      };
    }
  }

  const merged = mergeScenes(existingScenes, deterministic);
  return {
    scenes: merged,
    mode: "sandbox",
    highlights: [
      `拆解 ${merged.length} 组带前景/中景/背景纵深与色温光源的 #场景圣经`,
      `核心场景：${merged.map((s) => `#${s.alias}`).join("、")}`,
    ],
  };
}

function mergeScenes(
  existing: SceneAsset[],
  incoming: SceneAsset[]
): SceneAsset[] {
  const out: SceneAsset[] = [];
  const seen = new Set<string>();
  for (const list of [incoming, existing]) {
    for (const sc of list) {
      if (seen.has(sc.alias) || out.length >= 6) continue;
      seen.add(sc.alias);
      out.push(sc);
    }
  }
  return out;
}
