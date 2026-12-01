import type {
  AgentStageTrace,
  CharacterAsset,
  ContinuityAuditReport,
  DramaProject,
  DramaSeasonPlan,
  EpisodeData,
  MultiAgentPipelineConfig,
  PlannedEpisodeOutline,
  RuntimeSettings,
  SceneAsset,
  ShotSpec,
  WorkflowEdge,
  WorkflowNode,
  WorldContextBible,
} from "@/types/workflow";
import { autoLayoutGraph } from "@/lib/dag/layout";
import { evaluateSafetyGuardrail } from "@/lib/engine/guardrail";
import {
  readBookChapterRange,
  sanitizePromptExcerpt,
  type BookIndexResult,
} from "./bookIndexer";
import { buildRichCharacterAsset } from "./characterProfiler";
import { getDirectorPreset } from "@/lib/directors/presets";
import { runMultiAgentPipeline } from "./pipeline/orchestrator";
import { createInitialWorldStateLedger } from "./worldStateLedger";

export interface NovelAdaptationRequest {
  title?: string;
  novelText: string;
  genre: string;
  /** Optional master director style preset ID for whole-work aesthetic direction */
  directorStyleId?: string;
  /** Optional indexed full-book result when adapting a large multi-chapter novel file */
  bookIndex?: BookIndexResult;
  /** Target duration per episode in seconds (default 60s). Agent decides total seasons & episodes from this + story length */
  targetEpisodeDurationSec?: number;
  /** Optional manual override; leave undefined so Agent decides dynamically */
  episodeCount?: number;
  /** Optional manual override; leave undefined so Agent decides dynamically from targetEpisodeDurationSec */
  shotsPerEpisode?: number;
  /** Max episodes to materialize DAGs immediately (rest stay in seasonPlan outlines for on-demand/Harness materialization) */
  maxMaterializedEpisodes?: number;
  aspectRatio: "9:16" | "16:9";
  enableLipSync: boolean;
  enableUpscale: boolean;
  /** Optional pre-selected reusable characters from the cross-project Global Asset Library */
  preferredCharacters?: CharacterAsset[];
  /** Optional composable Multi-Agent polishing pipeline configuration */
  pipelineConfig?: Partial<MultiAgentPipelineConfig>;
  /** Optional AbortSignal for manual cancellation between pipeline agents */
  signal?: AbortSignal;
  /** Optional real-time per-agent trace callback */
  onAgentTrace?: (traces: AgentStageTrace[], active: AgentStageTrace) => void;
  settings?: RuntimeSettings;
}

export interface NovelAdaptationResult {
  project: DramaProject;
  mode: "sandbox" | "live";
  seasonPlan: DramaSeasonPlan;
  agentTraces: AgentStageTrace[];
  auditReport: ContinuityAuditReport;
  pipelineConfig: MultiAgentPipelineConfig;
  summary: {
    characterCount: number;
    sceneCount: number;
    seasonCount: number;
    episodeCount: number;
    materializedEpisodes: number;
    totalShots: number;
    targetEpisodeDurationSec: number;
    estimatedTotalDurationSec: number;
    worldEra: string;
    atmosphere: string;
    rationale: string;
  };
}

const CHAR_ACCENTS = [
  "#38BDF8",
  "#F43F5E",
  "#A855F7",
  "#F59E0B",
  "#10B981",
  "#EC4899",
  "#14B8A6",
  "#6366F1",
  "#FB923C",
  "#22C55E",
  "#EAB308",
  "#06B6D4",
];
const SCENE_ACCENTS = ["#06B6D4", "#8B5CF6", "#EC4899", "#14B8A6", "#F97316", "#38BDF8"];

const COMMON_STOP_WORDS = new Set([
  "自己", "他们", "我们", "你们", "什么", "已经", "没有", "忽然", "突然", "但是",
  "因为", "所以", "如果", "虽然", "此刻", "终于", "转身", "低声", "冷笑", "说道",
  "开口", "看着", "眼中", "空气", "灯光", "声音", "身影", "一切", "这里", "那里",
  "第一", "第二", "第三", "章节", "序章", "时候", "地方", "心中", "面前", "身后",
  "低声笑", "轻声笑", "冷声笑", "沉声道", "厉声道", "终端厉", "微微眯", "举起终",
  "酒店", "房间", "大学", "学院", "保镖", "保安", "老板", "家伙", "女人", "男人",
  "女孩", "小子", "丫头", "东西", "样子", "事情", "问题", "心里", "眼里", "手里",
  "周围", "周边", "周遭", "周末", "周年", "周身", "明白", "白天", "白眼", "白皙", "白昼", "白费",
  "高大", "高兴", "高手", "高档", "高声", "高峰", "高位", "大方", "大小", "大家", "大街", "大概", "大半",
  "小时", "小姐", "小伙", "小心", "小店", "小声", "陈设", "陈旧", "陈列", "林荫", "林子", "马路",
  "马上", "立马", "时候", "时间", "今天", "明天", "昨天", "晚上", "刚才", "方才", "刚好",
  "其实", "当然", "不过", "只是", "就是", "还是", "或者", "而且", "并且", "至少",
  "一个", "两个", "三个", "四个", "五个", "那个", "这个", "怎么", "为什么", "知道",
  "觉得", "听到", "看到", "想到", "感觉", "发现", "原来", "结果", "最后", "开始",
  "继续", "准备", "打算", "希望", "应该", "可以", "能够", "必须", "需要", "不能",
  "不好", "不错", "不行", "不是", "不会", "不用", "不要", "不知", "不管", "不论",
  "有些", "有点", "有人", "有时", "于是", "甚至", "似乎", "好像", "仿佛", "简直",
  "大姐", "大哥", "老哥", "老弟", "小弟", "小妹", "兄弟", "姐妹", "姑娘", "大叔",
  "大爷", "帅哥", "美女", "服务员", "前台", "经理", "警察", "医生", "司机", "客人",
  "石块", "金钱", "金光", "黄金", "黄昏", "江边", "江面", "海阳", "安泰", "心怡", "徐徐",
  "真正", "真实", "真的", "正常", "正面", "正在", "确实", "实在", "容易", "非常", "完全",
  "居然", "竟然", "果然", "既然", "无论", "几乎", "也许", "可能", "一定", "千万", "根本",
  "然后", "接着", "随后", "之后", "以前", "以后", "此时", "这时", "那时", "顿时", "立刻",
  "连忙", "赶紧", "急忙", "悄悄", "慢慢", "缓缓", "轻轻", "紧紧", "狠狠", "冷冷", "淡淡",
  "微微", "渐渐", "默默", "静静", "远远", "深深", "重重", "清楚", "听见", "看见",
  "白总", "林总", "老总", "老板娘", "服务生", "所长", "指导员", "警花", "董事会", "安保",
]);

const NON_NAME_PATTERN =
  /(?:低声|轻声|冷声|沉声|厉声|微笑|冷笑|缓声|大笑|举起|迈前|解开|撑着|带着|冲出|微微|缓缓|突然|已经|终端|协议|芯片|天台|走廊|电梯|雨幕|霓虹|夜色|黑伞|大衣|扣子|目光|风口|人员|安保|董事|顶层|地下|拍卖|酒店|房间|学院|大学|宿舍|手机|电话|门口|床上|地上|楼下|楼上|外面|里面|刚才|现在|今天|明天|晚上|白天|时候|东西|样子|家伙|保镖|保安|女人|男人|女孩|小子|一个|两个|几个|这个|那个|什么|怎么|知道|觉得|看到|听到|说话|摇头|点头|起身|坐在|站在|走进|走出|推开|关上|拉住|一把|一下|一声|一阵|一片|一点|一些|一直|一定|一起|一样|一边|一面|一步|一眼|一口|一手|心里|眼里|手里|嘴里|脸上|身上|头上|脚下|身边|眼前|背后|身后|对面|旁边|上面|下面|前面|后面|中间|左右|上下|内外|前后|南北|多少|大小|高低|长短|好坏|真假|是非|黑白|红蓝|金银|风雨|雷电|水火|天地|日月|星辰|山川|草木|花鸟|鱼虫|猪狗|牛羊|虎狼|龙凤|鬼神|妖魔|仙佛|书荒|部落|章节|部分|资料|情况|消息|短信|微信|照片|视频|监控|大门|窗户|玻璃|灯光|黑暗|光明|世界|社会|城市|街道|马路|广场|公园|医院|学校|公司|集团|家族|势力|帮派|老大|手下|小弟|海阳|安泰|心怡|派出|警局|刑警|保安|服务|经理|宾馆|旅馆|客厅|卧室|阳台|厨房|卫生间|办公室|会议室|实验室|拍卖厅|停机坪|慈善|晚宴|股权|通缉|暗网|港口|赌局|医院|街口|路口|拐角|角落|墙角|窗外|门外|门内|车内|车外|楼顶|楼道)/;

function isValidCharacterCandidate(cand: string): boolean {
  if (cand.length < 2 || cand.length > 3) return false;
  if (COMMON_STOP_WORDS.has(cand)) return false;
  if (NON_NAME_PATTERN.test(cand)) return false;
  if (/[的了着过在有是这那我你他她它们都也就很最太更还再又并而与及向往从把被让叫给比和跟去来回上下进出开关打拿看听吃喝睡走跑站坐躺笑哭喊骂问说想念爱恨怕惊怒喜悲愁]/.test(cand)) {
    return false;
  }
  return true;
}

export function extractCharactersFromNovel(
  novelText: string,
  genre: string,
  maxCharacters = 12
): CharacterAsset[] {
  const counts = new Map<string, number>();
  const strongEvidence = new Map<string, number>();
  // Analyze up to 65k chars (supports full multi-arc castSample cleanly in <10ms)
  const sample = novelText.slice(0, 65000);

  // 1) Explicit @mentions, dialogue addresses ("周东飞，..."), or speaker/action patterns
  // Note: require punctuation after bare "道" so 3-char names ending in "道" (like "张达道") are not truncated!
  const speakerRegex =
    /(?:@|[\n，。！？、\s“"「])([\u4e00-\u9fa5]{2,3})(?=(?:说道|冷笑|低声|开口|微蹙|抬头|转身|拔剑|伸手|抬手|轻声|皱眉|冷声|沉声|厉声|笑道|喝道|问道|叹道|骂道|叫道|喊道|迈前|解开|撑着|举起|带着|嘿嘿|呵呵|哈哈|瞥了|瞪了|看了|走进|走来|走下|走出|拦住|点头|摇头|拍了|握紧|攥紧|启动|步入|冲出|冲进|踏入|按下|推门|站在|坐在|倚在|挡在|大步|缓缓|微微|猛地|立刻|冷冷|在一旁|亮出|挥手|说|喊|笑|问|道[：:，“"「]|：|:))/g;
  let m: RegExpExecArray | null;
  while ((m = speakerRegex.exec(sample)) !== null) {
    const cand = m[1];
    if (isValidCharacterCandidate(cand)) {
      counts.set(cand, (counts.get(cand) ?? 0) + 4);
      strongEvidence.set(cand, (strongEvidence.get(cand) ?? 0) + 1);
    }
  }

  // 1b) Direct vocative address at start of quoted dialogue: “梅姐，...” / “张达道，...”
  const vocativeRegex = /[“"「]([\u4e00-\u9fa5]{2,3})(?=[，,！!？?])/g;
  while ((m = vocativeRegex.exec(sample)) !== null) {
    const cand = m[1];
    if (isValidCharacterCandidate(cand)) {
      counts.set(cand, (counts.get(cand) ?? 0) + 3);
      strongEvidence.set(cand, (strongEvidence.get(cand) ?? 0) + 1);
    }
  }

  // 2) Honorific character handles like "梅姐", "虎哥", "三爷", "王叔", "张所"
  const honorificRegex =
    /(?:^|[\n，。！？、\s“"「])([\u4e00-\u9fa5]{1,2}[姐哥叔爷总董少嫂姨伯])(?=$|[\n，。！？、\s”"」的说笑问喊叫走看冲瞪让给对向倚站坐])/gm;
  while ((m = honorificRegex.exec(sample)) !== null) {
    const cand = m[1];
    if (isValidCharacterCandidate(cand)) {
      counts.set(cand, (counts.get(cand) ?? 0) + 3);
      strongEvidence.set(cand, (strongEvidence.get(cand) ?? 0) + 1);
    }
  }

  // 3) Common Chinese surname + 1-2 given name chars (prefer 3-char full names like 周东飞 / 沈青鸢 / 张达道)
  const surnameRegex =
    /([林苏沈陆顾陈叶萧秦江楚谢周白唐梅赵钱孙李吴郑王冯韩杨朱何高徐马罗梁宋曹许邓程蔡袁潘杜丁魏薛余夏钟汪田任姜范方石姚谭廖熊金郝孔崔康毛邱史侯邵孟龙万段雷武汤尹黎易常乔贺傅霍季温司徒欧阳慕容])([\u4e00-\u9fa5]{1,2})/g;
  while ((m = surnameRegex.exec(sample)) !== null) {
    const full = `${m[1]}${m[2]}`;
    if (isValidCharacterCandidate(full)) {
      const weight = full.length === 3 ? 2 : 1.5;
      counts.set(full, (counts.get(full) ?? 0) + weight);
    }
  }

  // Deduplicate prefix/substring overlaps (prefer longer full name when both appear, e.g. 张达道 over 张达)
  // and adapt threshold gently by sample length so both short 1-chapter excerpts and full books capture ALL cast!
  const rawEntries = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  const deduped: string[] = [];
  const cap = Math.max(3, Math.min(16, maxCharacters));
  const minSurnameOnlyScore = sample.length < 3000 ? 3 : 6;

  for (const [name, score] of rawEntries) {
    const strong = strongEvidence.get(name) ?? 0;
    if (deduped.length >= 2) {
      if (strong === 0 && score < minSurnameOnlyScore) continue;
      if (strong > 0 && score < 3) continue;
    } else if (score < 2) {
      continue;
    }

    const shorterIdx = deduped.findIndex(
      (existing) => name.length > existing.length && name.includes(existing)
    );
    if (shorterIdx !== -1) {
      deduped[shorterIdx] = name;
      continue;
    }
    if (
      deduped.some(
        (existing) => existing.length > name.length && existing.includes(name)
      )
    ) {
      continue;
    }
    deduped.push(name);
    if (deduped.length >= cap) break;
  }

  const ranked = deduped;

  const fallbackNames =
    genre.includes("仙侠") || genre.includes("古风")
      ? ["沈墨", "青瑶"]
      : genre.includes("都市")
        ? ["陆沉", "白薇"]
        : genre.includes("漫剧")
          ? ["星澜", "零号"]
          : ["林风", "苏璃"];

  const names = ranked.length > 0 ? ranked : fallbackNames;

  return names.map((name, idx) =>
    buildRichCharacterAsset({
      id: `asset_novel_${idx + 1}`,
      name,
      alias: name,
      genre,
      novelContext: sample,
      accentColor: CHAR_ACCENTS[idx % CHAR_ACCENTS.length],
      slotIndex: idx,
    })
  );
}

function extractScenesFromNovel(novelText: string, genre: string): SceneAsset[] {
  const sample = novelText.slice(0, 25000);

  // Extract explicit named locations like "心怡酒店", "安泰学院" when present
  const namedScenes: Array<{
    alias: string;
    name: string;
    environment: string;
    lighting: string;
    cameraNotes: string;
  }> = [];

  const hotelMatch = sample.match(/([\u4e00-\u9fa5]{2,4}酒店)/);
  if (hotelMatch) {
    namedScenes.push({
      alias: hotelMatch[1],
      name: `${hotelMatch[1]}大堂与夜色走廊`,
      environment: `都市夜色下的${hotelMatch[1]}门厅、霓虹招牌与深邃走廊，雨后街灯倒映`,
      lighting: "暖金室内壁灯与门外霓虹冷蓝街光形成强戏剧明暗比",
      cameraNotes: "35mm 电影跟拍镜头，走廊纵深透视与浅景深特写",
    });
  }

  const campusMatch = sample.match(/([\u4e00-\u9fa5]{2,4}(?:学院|大学))/);
  if (campusMatch) {
    namedScenes.push({
      alias: `${campusMatch[1]}外街`,
      name: `${campusMatch[1]}周边商业夜街`,
      environment: `${campusMatch[1]}外霓虹商街、车流光轨与梧桐树影，都市烟火气与暗涌危机并存`,
      lighting: "路灯琥珀光与沿街霓虹招牌反射光，电影级夜景层次",
      cameraNotes: "50mm 变形宽银幕手持跟拍，街头景深虚化",
    });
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
      keyword: /(天台|高楼|楼顶|大厦)/,
      alias: "雨夜天台",
      name: "都市高楼天台",
      environment: "摩天楼潮湿天台，城市霓虹天际线与细雨雾气",
      lighting: "冷青天空光与霓虹洋红轮廓逆光",
      cameraNotes: "35mm 变形宽银幕，浅景深霓虹散景",
    },
    {
      keyword: /(大殿|宫殿|皇宫|宗门|断崖|山崖|古庙|竹林)/,
      alias: "云海古殿",
      name: "仙侠云海古殿",
      environment: "青石巨柱、缭绕云雾与悬空飞檐，灵气光尘浮动",
      lighting: "破云金光与冷玉青雾体积光",
      cameraNotes: "史诗宽画幅低机位仰拍，慢速推轨",
    },
    {
      keyword: /(宴会|大厅|酒店|会所|办公室|会议室|豪宅|走廊)/,
      alias: "奢华夜厅",
      name: "暗调奢华夜厅",
      environment: "全景落地窗俯瞰夜景，水晶吊灯与暗红丝绒走廊",
      lighting: "暖金主光叠加冷蓝夜景对比，高级电影明暗比",
      cameraNotes: "50mm 电影特写与环绕跟拍",
    },
    {
      keyword: /(实验室|基地|机库|控制室|暗室|地下|街道|酒吧|咖啡|巷)/,
      alias: "霓虹暗巷",
      name: "都市霓虹夜巷",
      environment: "霓虹灯牌映照的都市暗巷与金属通道，空气中微尘与雾气可见",
      lighting: "低照度幽蓝冷光与警示红光交织",
      cameraNotes: "手持微抖电影感，动作跟拍与微距切换",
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
    id: `scene_novel_${idx + 1}`,
    alias: c.alias,
    name: c.name,
    environment: c.environment,
    lighting: c.lighting,
    cameraNotes: c.cameraNotes,
    styleTags: "consistent set design, cinematic color grading, 8k",
    accentColor: SCENE_ACCENTS[idx % SCENE_ACCENTS.length],
  }));
}

function buildWorldContext(novelText: string, genre: string): WorldContextBible {
  const sample = novelText.slice(0, 20000);
  const hasRain = /(雨|雷|雾|夜|暗)/.test(sample);
  const isHistorical = /仙侠|古风|玄幻|修仙/.test(genre);
  const isUrban = /都市|复仇|商战|豪门|动作|悬疑/.test(genre);
  const isAnime = /漫剧|二次元/.test(genre);
  const isGroundedStreetUrban =
    /(酒店|旅馆|学院|大学|派出所|服务生|打工|街道|胡同|老城区|医院|工地)/.test(sample) &&
    !/(董事会|股权|拍卖厅|百亿财团)/.test(sample);

  if (isHistorical) {
    return {
      era: "架空东方古装写实世界 · 江湖宗门时代",
      atmosphere: hasRain ? "阴云微雨、克制苍茫的东方武侠写实氛围" : "山雾氤氲、真实质朴的东方实拍古装氛围",
      visualStyle: "电影级实拍古装摄影质感，35mm 胶片颗粒与真实棉麻丝绸肌理",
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
      visualStyle: "写实电影实拍质感（ARRI Alexa 35mm 镜头，真实皮肤毛孔、日常衣物褶皱与街头自然光影，无磨皮无动漫感）",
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
      visualStyle: "现实主义都市电影实拍质感（35mm 电影镜头，真实自然肤质与高对比实用光影，无网红磨皮）",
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
    atmosphere: hasRain ? "潮湿雨夜、真实街灯倒影与危险悬疑氛围" : "冷峻写实的现实主义悬疑电影氛围",
    visualStyle: "写实黑色电影实拍质感（35mm 变形镜头，真实皮肤与布料质感，实用环境布光）",
    colorPalette: "深曜黑 + 街头冷青 + 暖色路灯高光",
    narrativeTone: "强悬疑倒计时驱动，信息差反转紧凑",
    dialogueStyle: "冷静克制、真实自然、自带危机紧迫感",
    soundscape: "雨夜街景底噪、低频氛围垫音与细腻环境声",
  };
}

function extractDialoguesFromChunk(chunk: string): string[] {
  const quotes: string[] = [];
  const regex = /[“「『"]([^”」』"\n]{4,55})[”」』"]/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(chunk)) !== null) {
    quotes.push(m[1].trim());
  }
  return quotes;
}

function buildEpisodeGraph(params: {
  epCode: string;
  epTitle: string;
  synopsis: string;
  genre: string;
  aspectRatio: "9:16" | "16:9";
  characters: CharacterAsset[];
  scenes: SceneAsset[];
  shots: Array<ShotSpec & { sceneAlias?: string }>;
  enableLipSync: boolean;
  enableUpscale: boolean;
}): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } {
  const { epCode, epTitle, synopsis, genre, aspectRatio, characters, scenes, shots } = params;
  const nodes: WorkflowNode[] = [];
  const edges: WorkflowEdge[] = [];
  const charNodeIdByAlias = new Map<string, string>();

  // Place all cast nodes on canvas when cast <= 8; for huge 9–12 casts, place every character
  // appearing in this episode's shots/synopsis (plus top 4 leads) while keeping ALL cast in project.assets!
  const referencedInEp = new Set<string>(
    shots.flatMap((s) => s.characterAliases)
  );
  const episodeCharacters =
    characters.length <= 8
      ? characters
      : characters.filter(
          (c, idx) =>
            idx < 4 ||
            referencedInEp.has(c.alias) ||
            synopsis.includes(c.alias)
        );

  episodeCharacters.forEach((c, idx) => {
    const cid = `${epCode.toLowerCase()}_char_${idx + 1}`;
    charNodeIdByAlias.set(c.alias, cid);
    nodes.push({
      id: cid,
      type: "character",
      position: { x: 0, y: idx * 300 },
      data: {
        label: `角色圣经 · @${c.alias}`,
        nodeType: "character",
        status: "idle",
        progress: 0,
        assetId: c.id,
        alias: c.alias,
        name: c.name,
        role: c.role,
        personality: c.personality,
        personalityAnchors: c.personalityAnchors,
        signatureProps: c.signatureProps,
        physicalSpecs: c.physicalSpecs,
        facialDna: c.facialDna,
        appearance: c.appearance,
        outfit: c.outfit,
        outfits: c.outfits,
        defaultOutfitId: c.defaultOutfitId,
        styleTags: c.styleTags,
        loraName: c.loraName,
        voiceId: c.voiceId,
        accentColor: c.accentColor,
      },
    });
  });

  const scriptId = `${epCode.toLowerCase()}_script`;
  const iterId = `${epCode.toLowerCase()}_iter`;
  const tlId = `${epCode.toLowerCase()}_timeline`;

  nodes.push(
    {
      id: scriptId,
      type: "script",
      position: { x: 0, y: characters.length * 300 },
      data: {
        label: `${epCode} 改编剧本 · ${epTitle}`,
        nodeType: "script",
        status: "idle",
        progress: 0,
        genre,
        storyInput: synopsis,
        shotCount: shots.length,
        storyboardShots: shots,
      },
    },
    {
      id: iterId,
      type: "iterator",
      position: { x: 360, y: characters.length * 300 },
      data: {
        label: `${epCode} 分镜扇出器`,
        nodeType: "iterator",
        status: "idle",
        progress: 0,
        mode: "fan_out",
        expandedShotIds: shots.map((s) => s.id),
      },
    },
    {
      id: tlId,
      type: "timeline",
      position: { x: 1680, y: 360 },
      data: {
        label: `${epCode} 成片时间线合成器`,
        nodeType: "timeline",
        status: "idle",
        progress: 0,
        projectTitle: `${epTitle}_${epCode}`,
        resolution: aspectRatio === "16:9" ? "1920x1080" : "1080x1920",
        fps: params.enableUpscale ? 60 : 24,
        includeSubtitles: true,
      },
    }
  );

  edges.push({
    id: `e_${scriptId}_${iterId}`,
    source: scriptId,
    sourceHandle: "out_shots",
    target: iterId,
    targetHandle: "in_shots",
    data: { portType: "shot_array" },
  });

  shots.forEach((shot, i) => {
    const num = i + 1;
    const prefix = `${epCode.toLowerCase()}_s${num}`;
    const t2iId = `${prefix}_t2i`;
    const ttsId = `${prefix}_tts`;
    const i2vId = `${prefix}_i2v`;

    const sceneTag = shot.sceneAlias
      ? `#${shot.sceneAlias} `
      : scenes[i % Math.max(1, scenes.length)]
        ? `#${scenes[i % scenes.length].alias} `
        : "";
    const promptWithScene = shot.visualPrompt.includes("#")
      ? shot.visualPrompt
      : `${sceneTag}${shot.visualPrompt}`;
    const t2iDetailedPrompt = [
      promptWithScene,
      shot.spatialBlocking && !promptWithScene.includes(shot.spatialBlocking.slice(0, 12))
        ? `站位与持物：${shot.spatialBlocking}`
        : "",
      shot.environmentDetails &&
      !promptWithScene.includes(shot.environmentDetails.slice(0, 12))
        ? `环境层次：${shot.environmentDetails}`
        : "",
      shot.physicalState && !promptWithScene.includes(shot.physicalState.slice(0, 12))
        ? `物理状态：${shot.physicalState}`
        : "",
    ]
      .filter(Boolean)
      .join("；");
    const i2vCharPrefix = shot.characterAliases.map((a) => `@${a}`).join(" ");
    const i2vFocusedPrompt = [
      sceneTag.trim(),
      i2vCharPrefix,
      shot.motionPrompt || `${shot.characterAction || promptWithScene}，${shot.cameraMove}`,
      shot.characterAction && !(shot.motionPrompt ?? "").includes(shot.characterAction.slice(0, 12))
        ? `分时动作：${shot.characterAction}`
        : "",
      shot.spatialBlocking ? `站位与走势：${shot.spatialBlocking}` : "",
    ]
      .filter(Boolean)
      .join("；");

    nodes.push(
      {
        id: t2iId,
        type: "t2i",
        position: { x: 420, y: i * 400 },
        data: {
          label: `${epCode} S${num} 关键帧 · ${shot.title}`,
          nodeType: "t2i",
          status: "idle",
          progress: 0,
          shotIndex: num,
          prompt: t2iDetailedPrompt,
          negativePrompt: "lowres, blurry, extra fingers, distorted face",
          model: genre.includes("漫剧") ? "sdxl-illustrious" : "sandbox-flux",
          aspectRatio,
          seed: 510000 + num * 47,
          steps: 24,
          loraStrength: 0.85,
          characterOutfits: shot.characterOutfits,
          propAliases: shot.propAliases,
          propStates: shot.propStates,
          cameraAnglePreset: shot.cameraAnglePreset,
          sceneBlockId: shot.sceneBlockId,
        },
      },
      {
        id: ttsId,
        type: "tts",
        position: { x: 420, y: i * 400 + 200 },
        data: {
          label: `${epCode} S${num} 配音 · ${shot.characterAliases[0] ?? "旁白"}`,
          nodeType: "tts",
          status: "idle",
          progress: 0,
          shotIndex: num,
          dialogue: shot.dialogue,
          speakerAlias: shot.characterAliases[0] ?? characters[0]?.alias ?? "旁白",
          emotion: shot.emotion,
          speed: 1.0,
          provider: "sandbox-wav",
        },
      },
      {
        id: i2vId,
        type: "i2v",
        position: { x: 820, y: i * 400 },
        data: {
          label: `${epCode} S${num} 视频 · ${shot.cameraMove}`,
          nodeType: "i2v",
          status: "idle",
          progress: 0,
          shotIndex: num,
          prompt: i2vFocusedPrompt,
          model: "sandbox-wan22",
          cameraMove: shot.cameraMove,
          durationSec: shot.estimatedDurationSec,
          fps: 24,
          seed: 820000 + num * 53,
          useLightningLora: true,
          continuityMode: shot.continuityMode,
          cameraSpeed: shot.cameraSpeed,
          segmentCameraSchedule: shot.segmentCameraSchedule,
          audioBridge: shot.audioBridge,
          audioBridgeSec: shot.audioBridgeSec,
          sceneBlockId: shot.sceneBlockId,
        },
      }
    );

    edges.push(
      {
        id: `e_${t2iId}_${i2vId}`,
        source: t2iId,
        sourceHandle: "out_image",
        target: i2vId,
        targetHandle: "in_image",
        data: { portType: "image" },
      },
      {
        id: `e_${ttsId}_${i2vId}`,
        source: ttsId,
        sourceHandle: "out_audio",
        target: i2vId,
        targetHandle: "in_audio",
        data: { portType: "audio" },
      }
    );

    // Bind referenced character nodes
    const boundAliases =
      shot.characterAliases.length > 0
        ? shot.characterAliases
        : characters[0]
          ? [characters[0].alias]
          : [];
    for (const alias of boundAliases) {
      const cid = charNodeIdByAlias.get(alias);
      if (cid) {
        edges.push({
          id: `e_${cid}_${t2iId}`,
          source: cid,
          sourceHandle: "out_asset",
          target: t2iId,
          targetHandle: "in_asset",
          data: { portType: "asset" },
        });
      }
    }

    let tailVideoId = i2vId;

    const shouldLipSync =
      params.enableLipSync &&
      shot.needsLipSync !== false &&
      Boolean(shot.dialogue && shot.dialogue.trim().length > 0);

    if (shouldLipSync) {
      const lipId = `${prefix}_lipsync`;
      nodes.push({
        id: lipId,
        type: "lipsync",
        position: { x: 1180, y: i * 400 },
        data: {
          label: `${epCode} S${num} 口型同步 (LatentSync)`,
          nodeType: "lipsync",
          status: "idle",
          progress: 0,
          model: "comfy-latentsync",
          syncStrength: 1.5,
          enhanceFace: true,
        },
      });
      edges.push(
        {
          id: `e_${tailVideoId}_${lipId}`,
          source: tailVideoId,
          sourceHandle: "out_video",
          target: lipId,
          targetHandle: "in_video",
          data: { portType: "video" },
        },
        {
          id: `e_${ttsId}_${lipId}`,
          source: ttsId,
          sourceHandle: "out_audio",
          target: lipId,
          targetHandle: "in_audio",
          data: { portType: "audio" },
        }
      );
      tailVideoId = lipId;
    }

    if (params.enableUpscale && num === 1) {
      const upId = `${prefix}_upscale`;
      nodes.push({
        id: upId,
        type: "upscale",
        position: { x: 1460, y: i * 400 },
        data: {
          label: `${epCode} S${num} 超分补帧`,
          nodeType: "upscale",
          status: "idle",
          progress: 0,
          model: "sandbox-ffmpeg",
          targetFps: 60,
          targetResolution: "1080p",
        },
      });
      edges.push({
        id: `e_${tailVideoId}_${upId}`,
        source: tailVideoId,
        sourceHandle: "out_video",
        target: upId,
        targetHandle: "in_video",
        data: { portType: "video" },
      });
      tailVideoId = upId;
    }

    if (num === 1) {
      const qcId = `${prefix}_qc`;
      nodes.push({
        id: qcId,
        type: "qc",
        position: { x: 1520, y: 0 },
        data: {
          label: `${epCode} S1 VLM 质检`,
          nodeType: "qc",
          status: "idle",
          progress: 0,
          threshold: 85,
          autoRetry: true,
          checkFaceConsistency: true,
          checkAnatomy: true,
        },
      });
      edges.push(
        {
          id: `e_${tailVideoId}_${qcId}`,
          source: tailVideoId,
          sourceHandle: "out_video",
          target: qcId,
          targetHandle: "in_video",
          data: { portType: "video" },
        },
        {
          id: `e_${qcId}_${tlId}`,
          source: qcId,
          sourceHandle: "out_video",
          target: tlId,
          targetHandle: "in_video",
          data: { portType: "video" },
        }
      );
    } else {
      edges.push({
        id: `e_${tailVideoId}_${tlId}`,
        source: tailVideoId,
        sourceHandle: "out_video",
        target: tlId,
        targetHandle: "in_video",
        data: { portType: "video" },
      });
    }
  });

  return {
    nodes: autoLayoutGraph(nodes, edges),
    edges,
  };
}

/**
 * Materializes a PlannedEpisodeOutline into a full, auto-wired, Dagre-laid-out EpisodeData DAG.
 * Allows huge multi-season plans (e.g., 3 seasons x 12 episodes) to build episodes immediately or lazily on demand.
 */
export function materializeEpisodeFromOutline(params: {
  outline: PlannedEpisodeOutline;
  genre: string;
  aspectRatio: "9:16" | "16:9";
  characters: CharacterAsset[];
  scenes: SceneAsset[];
  enableLipSync: boolean;
  enableUpscale: boolean;
  directorStyleId?: string;
}): EpisodeData {
  const { outline, characters, scenes } = params;
  const director = getDirectorPreset(params.directorStyleId);
  // Also detect any newly debuting characters in this episode's excerpt so late-chapter cast is never lost
  const episodeExtracted = outline.sourceExcerpt
    ? extractCharactersFromNovel(outline.sourceExcerpt, params.genre, 6)
    : [];
  const newlyDebuting = episodeExtracted.filter(
    (ec) => !characters.some((c) => c.alias === ec.alias || c.name === ec.name)
  );
  const safeChars =
    characters.length > 0
      ? [...characters, ...newlyDebuting].slice(0, 14)
      : episodeExtracted;
  const safeScenes =
    scenes.length > 0
      ? scenes
      : extractScenesFromNovel(outline.sourceExcerpt, params.genre);

  const rawExcerpt = outline.sourceExcerpt || outline.synopsis || "核心剧情展开";
  const excerpt = sanitizePromptExcerpt(rawExcerpt);
  const sentences = excerpt
    .split(/(?<=[。！？!?\n])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
  const unitPool = sentences.length > 0 ? sentences : [excerpt];
  const allQuotes = extractDialoguesFromChunk(excerpt);

  const shotSizes: ShotSpec["shotSize"][] = ["全景", "近景", "特写", "中景", "近景", "特写", "中景", "全景"];
  const cameraMoves: ShotSpec["cameraMove"][] = ["推镜", "环绕", "拉镜", "右摇", "左摇", "推镜", "固定", "拉镜"];
  const emotions: ShotSpec["emotion"][] = ["冷静", "暧昧张力", "低语", "愤怒", "惊愕", "冷静", "愤怒", "冷静"];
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

  // Plan shot count & duration strictly around 5–15s per detailed cinematic shot
  const shotCount = Math.max(2, Math.min(8, outline.recommendedShots || Math.round((outline.targetDurationSec || 60) / 10)));
  const perShotTargetSec = Number(
    Math.min(15, Math.max(5, (outline.targetDurationSec || 60) / shotCount)).toFixed(1)
  );
  const shots: Array<ShotSpec & { sceneAlias?: string }> = [];

  for (let sIdx = 0; sIdx < shotCount; sIdx++) {
    const startU = Math.floor((sIdx / shotCount) * unitPool.length);
    const endU = Math.max(startU + 1, Math.floor(((sIdx + 1) / shotCount) * unitPool.length));
    const beatChunk = unitPool.slice(startU, Math.min(unitPool.length, startU + 2)).join("");
    const snippet = sanitizePromptExcerpt(beatChunk || unitPool[sIdx % unitPool.length] || excerpt.slice(0, 120));
    const localQuotes = extractDialoguesFromChunk(snippet);
    const dialogue = sanitizePromptExcerpt(
      localQuotes.slice(0, 2).join(" ") ||
        allQuotes[sIdx % Math.max(1, allQuotes.length)] ||
        (sIdx === shotCount - 1 && outline.cliffhanger
          ? outline.cliffhanger
          : snippet.replace(/[“”「」]/g, "").slice(0, 56))
    );

    const mentionedChars = safeChars
      .filter((c) => snippet.includes(c.alias))
      .map((c) => c.alias);
    const activeAliases =
      mentionedChars.length > 0
        ? mentionedChars
        : [safeChars[sIdx % safeChars.length].alias];
    const scene = safeScenes[sIdx % safeScenes.length];
    const shotSize = shotSizes[sIdx % shotSizes.length];
    const cameraMove = cameraMoves[sIdx % cameraMoves.length];
    const emotion = emotions[sIdx % emotions.length];

    const charMentions = activeAliases.map((a) => `@${a}`).join(" 与 ");
    const primaryChar = safeChars.find((c) => c.alias === activeAliases[0]) ?? safeChars[0];
    const charPersonalityAnchor =
      primaryChar?.personalityAnchors?.slice(0, 52) ||
      primaryChar?.personality?.slice(0, 44) ||
      "神态克制自然、眼神聚焦有戏";
    const sceneSetting = `${scene.environment}；${scene.lighting}`;
    const cameraAngle =
      shotSize === "特写"
        ? "平视微仰特写，人物居画面居中偏上三分线，正面略偏15度强化眼神张力"
        : shotSize === "近景"
          ? "平视过肩近景（OTS）三分构图，前景虚化环境元素突出人物微表情与对话关系"
          : shotSize === "全景"
            ? "平视略低机位广角立景，主体居右侧三分线、左侧交代纵深环境与光影层次"
            : "平视标准中景构图，保留人物上半身肢体语言与手部道具互动空间";
    const lensSpec =
      shotSize === "特写"
        ? "ARRI Alexa 85mm T1.4 人像特写定焦，极浅景深锐利锁眼，背景奶油化虚化"
        : shotSize === "近景"
          ? "50mm T1.5 电影定焦浅景深，焦点紧锁眼瞳与嘴部口型，自然胶片呼吸感"
          : shotSize === "全景"
            ? "24mm~35mm T2.0 宽银幕电影定焦，清晰呈现空间纵深与潮湿反光地面纹理"
            : "35mm T1.8 标准电影定焦，自然浅景深兼顾人物神态与现场道具层次";
    const lightingSpec = `${scene.lighting}；采用伦勃朗实用侧逆光勾勒发丝与肩部轮廓，正面柔和补光保留真实皮肤毛孔与眼瞳高光，低饱和青灰与暖琥珀写实电影调色`;
    const microExpression =
      emotion === "愤怒"
        ? `眉头紧蹙竖起川字纹，咬肌绷紧、眼瞳锐利逼视，薄唇用力张合克制怒火；契合人物性格锚点（${charPersonalityAnchor}）`
        : emotion === "惊愕"
          ? `瞳孔瞬间微缩、双唇微张吸气、肩线轻颤定格，眼神迅速由错愕转为警觉；契合人物性格锚点（${charPersonalityAnchor}）`
          : emotion === "低语" || emotion === "暧昧张力"
            ? `眼睑微敛视线锁住对方唇眼之间，嘴角极淡微扬带克制试探，呼吸放缓轻沉；契合人物性格锚点（${charPersonalityAnchor}）`
            : emotion === "悲伤"
              ? `眼眶微红泛起水光、睫毛轻颤，嘴唇微抿压抑情绪波动，视线短暂失焦；契合人物性格锚点（${charPersonalityAnchor}）`
              : `神态沉静笃定、眨眼克制、眼神冷静审视局势，下颌微收尽显气场；契合人物性格锚点（${charPersonalityAnchor}）`;

    const speechEstimateSec = Number(Math.max(5.0, dialogue.length * 0.24 + 1.4).toFixed(1));
    const estimatedDurationSec = Number(
      Math.min(15.0, Math.max(5.0, perShotTargetSec, speechEstimateSec)).toFixed(1)
    );
    const t1 = Number((estimatedDurationSec * 0.28).toFixed(1));
    const t2 = Number((estimatedDurationSec * 0.82).toFixed(1));
    const characterAction = `0-${t1}s：${charMentions} 进入机位焦点停驻稳住重心；${t1}-${t2}s：紧扣情节「${snippet.slice(0, 48)}」正面推进单一核心动作并清晰说出对白；${t2}-${estimatedDurationSec}s：尾音落定眼神定格承接下镜`;
    const cameraNotes = `${cameraAngle}；${lensSpec}；${cameraMove}平稳运镜，${scene.cameraNotes}`;
    const soundDesign =
      emotion === "愤怒"
        ? "紧张低频节奏、急促脚步与衣料摩擦拟音(SFX)，人声爆发清晰居前"
        : emotion === "低语" || emotion === "暧昧张力"
          ? "贴耳清晰低语人声、细微室内环境底噪与克制大提琴长音铺底"
          : "真实场景环境底噪、自然脚步与道具拟音(SFX)、影视情绪垫音";
    const visualPrompt = `${shotSize}（${cameraAngle}），#${scene.alias}，${charMentions} 写实出镜：${snippet.slice(0, 76)}；${lightingSpec}；${lensSpec}，真实皮肤毛孔与衣料自然褶皱，正面清晰面部与自然说话口型`;
    const motionPrompt = `承接同场景实拍光影，${charMentions} 仅执行单一连贯主动作（${snippet.slice(0, 42)}），伴随台词嘴唇自然清晰开合、${microExpression.slice(0, 44)}；摄影机执行平稳温和${cameraMove}，发丝衣角与环境光影保持 24fps 电影物理连续性，人物脸部零漂移`;

    shots.push({
      id: `shot_${sIdx + 1}`,
      shotIndex: sIdx + 1,
      title:
        snippet.replace(/[“”「」《》，。！？\s]/g, "").slice(0, 12) ||
        `分镜 ${sIdx + 1}`,
      shotSize,
      cameraMove,
      sceneAlias: scene.alias,
      sceneSetting,
      cameraAngle: director ? `${director.cameraAngle}；${cameraAngle}` : cameraAngle,
      lensSpec: director ? director.lensSpec : lensSpec,
      lightingSpec: director ? `${director.lightingSpec}；${lightingSpec}` : lightingSpec,
      microExpression: director
        ? `${microExpression}；${director.name}表演美学：${director.actingGuidance}`
        : microExpression,
      characterAction,
      visualPrompt: director ? `【${director.name}风格】${visualPrompt}` : visualPrompt,
      motionPrompt: director ? `${motionPrompt}；${director.wanMotionPrompt}` : motionPrompt,
      dialogue,
      soundDesign,
      cameraNotes,
      transitionToNext: director
        ? director.preferredTransition
        : transitions[sIdx % transitions.length],
      needsLipSync: Boolean(dialogue && dialogue.trim().length > 0),
      emotion,
      characterAliases: activeAliases,
      estimatedDurationSec,
    });
  }

  const graph = buildEpisodeGraph({
    epCode: outline.code,
    epTitle: outline.title,
    synopsis: sanitizePromptExcerpt(outline.synopsis || excerpt.slice(0, 220)),
    genre: params.genre,
    aspectRatio: params.aspectRatio,
    characters: safeChars,
    scenes: safeScenes,
    shots,
    enableLipSync: params.enableLipSync,
    enableUpscale: params.enableUpscale,
  });

  return {
    id: outline.id,
    code: outline.code,
    title: outline.title,
    seasonId: outline.seasonId,
    seasonNumber: outline.seasonNumber,
    seasonCode: outline.seasonCode,
    targetDurationSec: outline.targetDurationSec,
    synopsis: outline.synopsis,
    nodes: graph.nodes,
    edges: graph.edges,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Async episode materializer that pulls authentic book chapter ranges (`data/books/<bookId>/`),
 * runs the composable 7-Agent Multi-Agent Polishing Pipeline (with optional `previousEpisodeSummary`
 * cross-episode continuity memory), and builds the full auto-wired Dagre workflow DAG.
 */
export async function materializeEpisodeWithBookContext(params: {
  outline: PlannedEpisodeOutline;
  bookId?: string;
  genre: string;
  aspectRatio: "9:16" | "16:9";
  characters: CharacterAsset[];
  scenes: SceneAsset[];
  enableLipSync: boolean;
  enableUpscale: boolean;
  directorStyleId?: string;
  worldContext?: WorldContextBible | null;
  previousEpisodeSummary?: string;
  pipelineConfig?: Partial<MultiAgentPipelineConfig>;
  settings?: RuntimeSettings;
}): Promise<EpisodeData> {
  const effectiveBookId = params.outline.bookId ?? params.bookId;
  let hydratedOutline = params.outline;

  if (effectiveBookId && params.outline.chapterRange) {
    const [startCh, endCh] = params.outline.chapterRange;
    const chapterText = await readBookChapterRange(
      effectiveBookId,
      startCh,
      endCh,
      4500
    );
    if (chapterText.length > 20) {
      hydratedOutline = {
        ...params.outline,
        sourceExcerpt: sanitizePromptExcerpt(chapterText),
      };
    }
  }

  const sourceText = (
    hydratedOutline.sourceExcerpt ||
    hydratedOutline.synopsis ||
    `${hydratedOutline.title} 核心剧情展开`
  ).trim();

  if (sourceText.length >= 10) {
    try {
      const pipelineRes = await runMultiAgentPipeline({
        title: hydratedOutline.title,
        novelText: sourceText,
        genre: params.genre,
        directorStyleId:
          params.directorStyleId ?? params.worldContext?.directorStyleId,
        targetEpisodeDurationSec: hydratedOutline.targetDurationSec || 60,
        episodeCount: 1,
        shotsPerEpisode: hydratedOutline.recommendedShots,
        maxMaterializedEpisodes: 1,
        preferredCharacters: params.characters,
        existingScenes: params.scenes,
        existingWorldContext: params.worldContext,
        previousEpisodeSummary: params.previousEpisodeSummary,
        pipelineConfig: params.pipelineConfig,
        settings: params.settings,
      });

      const shots = pipelineRes.episodeDrafts[0]?.shots ?? [];
      if (shots.length > 0) {
        const graph = buildEpisodeGraph({
          epCode: hydratedOutline.code,
          epTitle: hydratedOutline.title,
          synopsis: sanitizePromptExcerpt(
            hydratedOutline.synopsis || sourceText.slice(0, 220)
          ),
          genre: params.genre,
          aspectRatio: params.aspectRatio,
          characters: pipelineRes.characters,
          scenes: pipelineRes.scenes,
          shots,
          enableLipSync: params.enableLipSync,
          enableUpscale: params.enableUpscale,
        });

        const enrichedNodes = graph.nodes.map((n) =>
          n.data.nodeType === "script"
            ? {
                ...n,
                data: {
                  ...n.data,
                  pipelineConfig: pipelineRes.pipelineConfig,
                  agentTraces: pipelineRes.traces,
                  auditReport: pipelineRes.audit,
                },
              }
            : n
        );

        return {
          id: hydratedOutline.id,
          code: hydratedOutline.code,
          title: hydratedOutline.title,
          seasonId: hydratedOutline.seasonId,
          seasonNumber: hydratedOutline.seasonNumber,
          seasonCode: hydratedOutline.seasonCode,
          targetDurationSec: hydratedOutline.targetDurationSec,
          synopsis: hydratedOutline.synopsis,
          nodes: enrichedNodes,
          edges: graph.edges,
          updatedAt: new Date().toISOString(),
        };
      }
    } catch {
      // Fallback cleanly to deterministic outline materializer below
    }
  }

  return materializeEpisodeFromOutline({
    outline: hydratedOutline,
    genre: params.genre,
    aspectRatio: params.aspectRatio,
    characters: params.characters,
    scenes: params.scenes,
    enableLipSync: params.enableLipSync,
    enableUpscale: params.enableUpscale,
    directorStyleId: params.directorStyleId,
  });
}

/**
 * Full Novel/Script -> Composable 7-Agent Polishing Pipeline -> Multi-Season/Episode Project Engine.
 * Runs Script Analyst -> Character Analyst -> Scene Analyst -> Storyboard Director ->
 * Dialogue & LipSync Coach -> AI Prompt Engineer -> Continuity & Production QC Producer,
 * then builds auto-wired Dagre workflow graphs ready for one-click rendering & MP4 delivery.
 */
export async function adaptNovelToProject(
  req: NovelAdaptationRequest
): Promise<NovelAdaptationResult> {
  const targetDuration = Math.max(
    15,
    Math.min(600, Math.round(req.targetEpisodeDurationSec ?? 60))
  );
  const projectId = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  const pipelineRes = await runMultiAgentPipeline({
    title: req.title,
    novelText: req.novelText,
    genre: req.genre,
    directorStyleId: req.directorStyleId,
    bookIndex: req.bookIndex,
    targetEpisodeDurationSec: targetDuration,
    episodeCount: req.episodeCount,
    shotsPerEpisode: req.shotsPerEpisode,
    maxMaterializedEpisodes: req.maxMaterializedEpisodes,
    preferredCharacters: req.preferredCharacters,
    pipelineConfig: req.pipelineConfig,
    settings: req.settings,
    signal: req.signal,
    onTraceUpdate: req.onAgentTrace,
  });

  const now = new Date().toISOString();
  const episodes: EpisodeData[] = pipelineRes.episodeDrafts.map((draft, epIdx) => {
    draft.outline.materialized = true;
    const graph = buildEpisodeGraph({
      epCode: draft.outline.code,
      epTitle: draft.outline.title,
      synopsis: sanitizePromptExcerpt(
        draft.outline.synopsis || draft.outline.sourceExcerpt.slice(0, 220)
      ),
      genre: req.genre,
      aspectRatio: req.aspectRatio,
      characters: pipelineRes.characters,
      scenes: pipelineRes.scenes,
      shots: draft.shots,
      enableLipSync: req.enableLipSync,
      enableUpscale: req.enableUpscale,
    });

    // Attach Multi-Agent pipeline config, per-agent trace & continuity audit onto the ScriptNode
    const enrichedNodes = graph.nodes.map((n) =>
      n.data.nodeType === "script"
        ? {
            ...n,
            data: {
              ...n.data,
              pipelineConfig: pipelineRes.pipelineConfig,
              agentTraces: epIdx === 0 ? pipelineRes.traces : undefined,
              auditReport: epIdx === 0 ? pipelineRes.audit : undefined,
            },
          }
        : n
    );

    return {
      id: draft.outline.id,
      code: draft.outline.code,
      title: draft.outline.title,
      seasonId: draft.outline.seasonId,
      seasonNumber: draft.outline.seasonNumber,
      seasonCode: draft.outline.seasonCode,
      targetDurationSec: draft.outline.targetDurationSec || targetDuration,
      synopsis: draft.outline.synopsis,
      nodes: enrichedNodes,
      edges: graph.edges,
      updatedAt: now,
    };
  });

  const totalShots = pipelineRes.seasonPlan.outlines.reduce(
    (sum, o) => sum + o.recommendedShots,
    0
  );

  const firstDraftShots = pipelineRes.episodeDrafts[0]?.shots ?? [];
  const initialLedger = createInitialWorldStateLedger({
    characters: pipelineRes.characters,
    scenes: pipelineRes.scenes,
    props: [],
    initialShots: firstDraftShots,
  });

  const project: DramaProject = {
    id: projectId,
    name: req.title?.trim() || pipelineRes.projectName,
    description:
      pipelineRes.logline ||
      `多 Agent 流水线规划 ${pipelineRes.seasonPlan.totalSeasons} 季 ${pipelineRes.seasonPlan.totalEpisodes} 集（每集 ${targetDuration}s · ${pipelineRes.characters.length} 角色 · ${pipelineRes.scenes.length} 场景）`,
    updatedAt: now,
    nodes: episodes[0].nodes,
    edges: episodes[0].edges,
    assets: pipelineRes.characters,
    scenes: pipelineRes.scenes,
    props: [],
    worldStateLedger: initialLedger,
    sceneBlocks: [
      {
        id: "block_1",
        blockIndex: 1,
        title: episodes[0].title || "开篇场次",
        sceneAlias: initialLedger.currentSceneAlias,
        shotCount: firstDraftShots.length,
        estimatedDurationSec: Number(
          firstDraftShots
            .reduce((s, sh) => s + (sh.estimatedDurationSec || 8), 0)
            .toFixed(1)
        ),
        summary: episodes[0].synopsis || "起始主线剧情",
        createdAt: now,
      },
    ],
    worldContext: pipelineRes.worldContext,
    episodes,
    activeEpisodeId: episodes[0].id,
    seasonPlan: pipelineRes.seasonPlan,
    bookId: req.bookIndex?.bookId,
  };

  return {
    project,
    mode: pipelineRes.mode,
    seasonPlan: pipelineRes.seasonPlan,
    agentTraces: pipelineRes.traces,
    auditReport: pipelineRes.audit,
    pipelineConfig: pipelineRes.pipelineConfig,
    summary: {
      characterCount: pipelineRes.characters.length,
      sceneCount: pipelineRes.scenes.length,
      seasonCount: pipelineRes.seasonPlan.totalSeasons,
      episodeCount: pipelineRes.seasonPlan.totalEpisodes,
      materializedEpisodes: episodes.length,
      totalShots,
      targetEpisodeDurationSec: targetDuration,
      estimatedTotalDurationSec:
        pipelineRes.seasonPlan.estimatedTotalDurationSec,
      worldEra: pipelineRes.worldContext.era,
      atmosphere: pipelineRes.worldContext.atmosphere,
      rationale: pipelineRes.seasonPlan.rationale,
    },
  };
}
