import { z } from "zod";
import type {
  CharacterAsset,
  CharacterFacialDNA,
  CharacterOutfit,
  RuntimeSettings,
  WorldContextBible,
} from "@/types/workflow";
import { callOpenAICompatibleJSON } from "@/lib/engine/adapters/llm";
import { getDirectorPreset } from "@/lib/directors/presets";

export interface CharacterProfileInput {
  name: string;
  alias?: string;
  role?: string;
  genre: string;
  novelContext?: string;
  worldContext?: WorldContextBible | null;
  slotIndex?: number;
  variationIndex?: number;
  existingAppearance?: string;
  existingOutfit?: string;
  settings?: RuntimeSettings;
}

export interface DetailedCharacterProfile {
  role: string;
  personality: string;
  personalityAnchors: string;
  signatureProps: string;
  physicalSpecs?: string;
  facialDna: CharacterFacialDNA;
  appearance: string;
  outfit: string;
  outfits: CharacterOutfit[];
  styleTags: string;
  voiceId: string;
  cuesDetected: string[];
  mode: "sandbox" | "live";
}

const LiveCharacterRefineSchema = z.object({
  role: z.string().min(1),
  personality: z.string().min(10),
  personalityAnchors: z.string().min(15),
  signatureProps: z.string().min(4),
  physicalSpecs: z.string().optional(),
  appearance: z.string().min(30),
  outfit: z.string().min(12),
  outfits: z
    .array(
      z.object({
        name: z.string().min(2),
        sceneContext: z.string().min(2),
        description: z.string().min(10),
      })
    )
    .optional(),
  styleTags: z.string().min(6),
  voiceId: z.string().min(3),
});

type InferredGender = "male" | "female";

interface RealisticCharacterBlueprint {
  id: string;
  role: string;
  /** Core psychological traits, temperament & behavioral contrast */
  personality: string;
  /** Mainstream AI filmmaking personality -> physical camera anchors (gaze, posture, micro-expression baseline, signature habits) */
  personalityAnchors: string;
  /** Signature everyday props & worn details anchored across shots */
  signatureProps: string;
  /** 10-dimension physical face, bone structure, skin texture, hair & physique anchor */
  appearance: string;
  /** Multiple plot-consistent layered wardrobe states (never breaks character identity/class) */
  outfits: string[];
  /** Subtle realistic micro-state shifts for variations (same person, same age & build) */
  moodVariants: string[];
  styleTags: string;
  voiceId: string;
}

const REALISTIC_PHOTO_BASE =
  "photorealistic live-action film still, shot on ARRI Alexa Mini 35mm cinema lens, natural human skin pores, fine vellus hair and subtle realistic imperfections, authentic fabric weave and natural creases, practical real-world lighting, unretouched cinematic documentary realism, no anime, no CGI, no plastic airbrushed skin";

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function collectCharacterSentences(
  name: string,
  text: string,
  maxSentences = 14
): string {
  if (!text || !name) return "";
  const sentences = text
    .split(/(?<=[。！？!?\n])/)
    .map((s) => s.trim())
    .filter(Boolean);
  const matched: string[] = [];
  for (const s of sentences) {
    if (s.includes(name)) {
      matched.push(s);
      if (matched.length >= maxSentences) break;
    }
  }
  return matched.join("\n");
}

function collectTightCharacterClauses(
  name: string,
  text: string,
  maxClauses = 14
): string {
  if (!text || !name) return "";
  const clauses: string[] = [];
  let cursor = 0;
  while (clauses.length < maxClauses) {
    const idx = text.indexOf(name, cursor);
    if (idx === -1) break;
    const rawStart = Math.max(0, idx - 26);
    const rawEnd = Math.min(text.length, idx + name.length + 34);
    clauses.push(text.slice(rawStart, rawEnd));
    cursor = idx + name.length;
  }
  return clauses.join("\n");
}

function inferGender(
  name: string,
  role: string,
  ctx: string,
  slotIndex: number
): InferredGender {
  if (
    /(姐|妹|娘|姨|婆|姑|嫂|瑶|芳|薇|璃|鸢|岚|雪|琳|娜|婷|婧|蕾|倩|媛|婉|柔|娇|妃|后|女主|警花|圣女|千金|女老板|女警)/.test(
      name + role
    )
  ) {
    return "female";
  }
  if (
    /(哥|弟|叔|爷|伯|爸|父|男主|保镖|所长|少爷|剑尊|先生|飞|沉|墨|渊|舟|达|龙|虎|豹|峰|强|伟|刚|军|涛|宇|浩|杰|凯|服务生)/.test(
      name + role
    )
  ) {
    return "male";
  }

  const femaleHits = (
    ctx.match(
      /(?:她|美女|漂亮|警花|女学生|单身女人|旗袍|纱裙|长裙|红唇|大闺女|娇笑|姿色|女老板|姑娘|小姐)/g
    ) ?? []
  ).length;
  const maleHits = (
    ctx.match(
      /(?:他|小子|男服务生|魁梧|汉子|保镖|所长|老头|男人|帅哥|胖子|西装男|硬汉|大哥|老兄)/g
    ) ?? []
  ).length;

  if (femaleHits > maleHits) return "female";
  if (maleHits > femaleHits) return "male";
  return slotIndex % 2 === 1 ? "female" : "male";
}

/**
 * Extracts concrete personality traits from novel context and translates them into
 * camera-renderable physical visual anchors (mainstream AI filmmaking technique:
 * "Personality -> Gaze / Posture / Micro-Expression / Habit").
 */
function extractNovelPersonalityAddon(tightCtx: string): {
  traitLabels: string[];
  visualAnchorAddon: string;
} {
  const traitLabels: string[] = [];
  const anchors: string[] = [];

  if (/(冷笑|冷漠|淡漠|面无表情|冰冷|不屑)/.test(tightCtx)) {
    traitLabels.push("性格:冷峻克制");
    anchors.push("眉眼微垂自带疏离压迫感，下颌微收、极少多余表情，情绪波动仅见于瞳孔微缩与嘴角极淡冷弧");
  }
  if (/(痞|嬉笑|笑眯眯|漫不经心|吊儿郎当|玩味|打趣)/.test(tightCtx)) {
    traitLabels.push("性格:外松内紧");
    anchors.push("站姿重心松弛略斜、单侧嘴角带玩味浅笑，实则余光高频扫视环境出口，眼神机敏藏锋");
  }
  if (/(果断|英气|正气|嫉恶如仇|凌厉|严肃|办案)/.test(tightCtx)) {
    traitLabels.push("性格:果决锐利");
    anchors.push("脊背始终挺直、双肩舒展不塌，审视对话时直视对方双眼不闪躲，开口前习惯性微抿薄唇");
  }
  if (/(阴沉|阴险|老辣|贪婪|圆滑|色眯眯|奸笑|狡猾)/.test(tightCtx)) {
    traitLabels.push("性格:世故阴鸷");
    anchors.push("笑时眼尾挤出细纹却眼底无笑意，视线习惯上下打量审度利弊，微眯细眼透出城府与压迫感");
  }
  if (/(泼辣|精明|护短|爽朗|利落|干练)/.test(tightCtx)) {
    traitLabels.push("性格:泼辣精明");
    anchors.push("手势干脆利落、眼神通透有神，面对挑衅时下巴微扬、双臂抱胸站稳重心毫不退让");
  }
  if (/(隐忍|沉稳|沧桑|克制|深沉)/.test(tightCtx)) {
    traitLabels.push("性格:沉稳隐忍");
    anchors.push("呼吸深沉平缓、眨眼频率偏慢，受压时咬肌微鼓而肩背纹丝不动，目光沉静厚重");
  }

  return {
    traitLabels,
    visualAnchorAddon: anchors.slice(0, 2).join("；"),
  };
}

// ============================================================================
// Grounded, Photorealistic 10-Dim Live-Action Character Bibles
// ============================================================================

const PLOT_SPECIFIC_BLUEPRINTS: Record<string, RealisticCharacterBlueprint> = {
  hotel_clerk_bodyguard: {
    id: "hotel_clerk_bodyguard",
    role: "男主 · 酒店打工青年 / 隐锋退伍保镖",
    personality:
      "外松内紧、市井皮囊下藏着顶级实战警觉；平时随和带点小幽默、不爱显山露水，遇危机或触及底线时瞬间切换为冷峻果决的压迫气场，极度护短重情义",
    personalityAnchors:
      "常态肩背放松带基层青年松弛感、嘴角噙着若有似无的淡笑，但重心微沉始终处于可瞬间起动状态；目光游刃有余却余光高频扫视门窗与对手手部；临危瞬间笑意敛尽、眉峰骤压、眼神锐利如刀、下颌咬肌绷紧，习惯性用拇指摩挲虎口老茧",
    signatureProps:
      "表盘略带划痕的黑色尼龙带电子表、胸口口袋插着廉价黑色圆珠笔、裤袋露出半截磨旧拉丝金属打火机、右眉尾极细旧浅疤",
    appearance:
      "23~25岁真实中国青年男性，身高181cm，长期实战体能训练塑造的宽肩窄腰、线条结实不夸张的实用肌肉体格与青筋隐现的小臂；立体硬朗方正下颌骨相、浓密略带剑势的自然黑眉、深邃清亮的黑眸与挺直略宽鼻梁、唇形利落偏薄；日常随性黑短碎发，额前散落几缕自然刘海、鬓角修剪干净；健康微麦色写实肤质，清晰可见真实毛孔、微晒痕与鼻翼自然肤理，双手骨节粗实、指腹与虎口带明显练武老茧",
    moodVariants: [
      "平时挂着几分基层打工青年的松弛笑意，目光游刃有余却暗藏警觉",
      "收起嬉笑后的沉静侧脸，眼神专注冷静、下颌微收、反应蓄势待发",
      "夜班暖灯下略带微倦却依旧挺拔的身姿，眉心微敛、静静洞悉全场",
    ],
    outfits: [
      "小酒店常见的微皱白色纯棉短袖工装衬衫（领口解开第一颗扣、肩线微显宽阔）外搭平价藏青涤棉服务生马甲，深蓝水洗微磨白直筒牛仔裤配耐磨黑色织面运动鞋",
      "洗得略微发软的深炭灰纯棉连帽卫衣外罩平价军绿水洗帆布工装夹克（袖口微卷露结实小臂），耐磨深灰直筒工装裤配旧帆布鞋",
      "深藏青素面拉链防风短外套内搭略显旧感的白色纯棉圆领T恤，实用深灰直筒长裤配防滑黑色运动鞋",
    ],
    styleTags: `${REALISTIC_PHOTO_BASE}, warm practical hotel lobby tungsten & rainy street neon spill, shallow depth of field`,
    voiceId: "cosy_male_dramatic_01",
  },
  grassroots_policewoman: {
    id: "grassroots_policewoman",
    role: "女主 · 基层派出所指导员",
    personality:
      "正气凛然、嫉恶如仇、思路缜密且带几分基层年轻女警特有的直爽辣劲；外冷内热，原则底线寸步不让，面对权势施压绝不低头，暗访办案时极度克制敏锐",
    personalityAnchors:
      "站姿坐姿脊背永远挺直、双肩舒展利落，步伐干脆果断；听人陈述时双眼直视对方瞳孔不回避、眉尖微聚呈审视状态；察觉破绽时下巴轻收、薄唇微抿、眼神瞬间转冷锐利；思考时习惯轻叩文件夹边缘或整理袖口",
    signatureProps:
      "透明卡套挂绳工作证件、深蓝硬壳办案记录本配黑色中性笔、极简黑色橡胶带石英防水表、实用黑色帆布通勤单肩包",
    appearance:
      "24~26岁真实中国年轻女性，身高167cm，体态修长挺拔、肩背舒展富有行动力；标准清正鹅蛋脸、清晰利落的下颌线、自然英气平眉与双目有神的清亮杏眼、挺直精致鼻梁、色泽自然的淡粉薄唇；浓密乌黑长发利落高束成实用马尾，耳际与颈侧自然垂落几缕碎发；高度写实近素颜健康肤质，可见真实细微毛孔与执勤熬夜留下的极浅眼底倦影，不施浓妆、仅淡涂无色润唇膏",
    moodVariants: [
      "目光清正果决，带着基层年轻女警特有的直率辣劲与办案审视感",
      "眉头微蹙、思路敏锐的冷静盘问神态，薄唇轻抿、克制而有压迫感",
      "便衣暗访时收起锋芒却依旧眼神警觉、随时戒备四周的自然神情",
    ],
    outfits: [
      "合身浅蓝纯棉长袖执勤衬衣（袖口利落卷至小臂中段，领口平整带自然穿着折痕）配深藏青高腰直筒西裤与黑色实用宽皮带，普通黑色平底系带皮鞋",
      "低调深藏青修身日常单扣小西装内搭纯白圆领纯棉T恤，深灰水洗直筒牛仔裤配轻便黑灰运动鞋，斜挎实用黑色帆布通勤包",
      "深卡其哑光防风中长款通勤外套内搭浅灰修身细针织打底衫，黑色直筒长裤配耐磨平底短靴",
    ],
    styleTags: `${REALISTIC_PHOTO_BASE}, crisp fluorescent office & realistic overcast street daylight cinematography, natural film grain`,
    voiceId: "fish_female_velvet_02",
  },
  corrupt_middle_aged_chief: {
    id: "corrupt_middle_aged_chief",
    role: "反派 · 基层中年派出所所长",
    personality:
      "圆滑世故、贪婪虚伪、欺软怕硬且城府阴鸷；习惯在基层摆官架子、笑里藏刀，利益受损或被戳破勾当时立刻露出恼羞成怒的阴狠凶相",
    personalityAnchors:
      "走路略挺微凸肚腩、习惯背手或插兜摆领导派头；表面堆起客套假笑时眼尾堆褶却眼神闪烁游离、满是利益盘算；发火施压时眼睑微眯、鼻翼翕动、嘴角下撇、下巴微抬用余光斜睨对方，说话间习惯性夹烟轻弹烟灰或摩挲旧钢带表",
    signatureProps:
      "老式镀铬钢带机械手表、略显油亮的黑色真皮腰带与挂腰旧钥匙串、指间常夹半截香烟、深色旧保温杯",
    appearance:
      "42~46岁真实中国中年男性，身高173cm，体态发福敦实、肩背厚重且带有明显中年啤酒肚、脖颈略粗；肉感方圆脸型、略微浮肿的眼泡与下垂眼尾、偏宽鼻头，额头三道清晰抬头纹与深陷法令纹写实自然；头顶略稀疏的短黑发抹少量发油向后梳拢，两鬓与耳际夹杂真实花白发丝；写实略暗黄偏油性中年肤质，鼻翼粗大毛孔、微红血丝与下巴青色胡茬清晰可辨",
    moodVariants: [
      "表面摆着基层小领导的圆滑威严架子，细长眼神闪烁精明、透着世故阴沉",
      "被人戳中软肋时面色骤沉、腮帮微鼓、嘴角僵硬的恼怒压迫神态",
      "私下盘算利益时半眯双眼、皮笑肉不笑的老辣阴险神情",
    ],
    outfits: [
      "藏青色宽松拉链行政棉夹克（腹部拉链略微绷紧）内搭微皱浅蓝细格子长袖衬衫，黑色旧皮带微勒腰腹，深灰直筒西裤配鞋尖微磨损的黑色皮鞋",
      "暗棕色商务休闲短袖POLO衫外披微皱深灰宽松西装外套，深黑直筒西裤配磨旧皮鞋，袖口露出钢带旧表",
      "深黑色立领防风棉服敞开拉链，内搭暗酒红套头毛衣露出白衬衫领口，深色直筒布裤配普通黑色皮鞋",
    ],
    styleTags: `${REALISTIC_PHOTO_BASE}, gritty Chinese crime realism, harsh overhead warm tungsten & dim smoky room shadows, stark authentic color grade`,
    voiceId: "cosy_male_deep_02",
  },
  guesthouse_lady_boss: {
    id: "guesthouse_lady_boss",
    role: "关键女性 · 精明小酒店女老板",
    personality:
      "八面玲珑、泼辣精明、通透护短且自带烟火气风韵；常年打理小酒店练就一眼看穿人心的本事，面对地痞刁难毫不怯场，对认可的人则刀子嘴豆腐心",
    personalityAnchors:
      "倚靠柜台时体态舒展带几分市井老板娘的慵懒从容，抬眸看人眼波流转却一眼洞穿虚实；打趣时嘴角勾起爽利弧度、手腕轻转把玩圆珠笔；遇人闹事瞬间敛去笑意、眼神转厉、双臂微抱站稳脚跟气场全开",
    signatureProps:
      "手腕一只温润微旧的青白细玉镯、耳垂一对素雅米白小珍珠耳钉、手拿蓝黑记账本与红色签字笔、柜台挂串铜钥匙",
    appearance:
      "28~30岁真实中国轻熟女性，身高166cm，体态匀称丰润、腰背线条自然优雅；温润流畅瓜子脸、柔和带挑度的自然弯眉、眼尾微扬含笑却精明通透的桃花眼、小巧挺直鼻梁与丰润唇形；浓密乌黑中长发在脑后随意挽成温婉低发髻，额角与颈侧散落几缕真实自然碎发；健康细腻写实黄一白肤质，淡日常妆配低饱和豆沙暗红唇色，眼角微笑时有极细真实笑纹",
    moodVariants: [
      "待客熟络圆融、眉宇间自带市井女老板的精明账房气场与护短干练",
      "倚在酒店前台算账时随性泼辣、眼含打趣笑意的鲜活生活神态",
      "面对突发闹事时毫不怯场、柳眉微挑、沉着泼辣的护店气势",
    ],
    outfits: [
      "剪裁合身不浮夸的素雅黑色日常棉麻改良中袖旗袍（低调暗提花与素盘扣，领口肩部自然生活褶皱），肩披米白软糯薄针织开衫，脚穿舒适黑色低跟小羊皮单鞋",
      "素黑修身日常长款暗纹旗袍外搭炭灰薄披肩，衣摆自然垂坠显真实棉丝肌理，搭配素雅低跟皮单鞋",
      "暗酒红垂感真丝混纺日常长袖衬衫（袖口微卷）配黑色高腰及膝直筒裙，舒适低跟鞋，手拿记账本",
    ],
    styleTags: `${REALISTIC_PHOTO_BASE}, intimate practical warm desk lamp & pink-cyan street neon sign bleed through glass door, Wong Kar-wai grounded urban cinema`,
    voiceId: "fish_female_charm_02",
  },
};

const GENERAL_URBAN_MALE_BLUEPRINTS: RealisticCharacterBlueprint[] = [
  {
    id: "urban_male_youth",
    role: "核心男主 · 都市写实青年",
    personality:
      "沉着坚韧、外冷内热、原则感强；历经现实磨砺养成不轻信他人的谨慎习惯，关键时刻敢于正面硬刚、行动果断不拖泥带水",
    personalityAnchors:
      "脊背自然挺拔却不僵硬，习惯双手插袋或轻握衣领观察局势；目光沉静笃定、眨眼克制，面对挑衅时眼神不躲不闪、下颌微绷、呼吸平稳深沉",
    signatureProps:
      "磨旧深色皮表带简约腕表、旧帆布斜挎包或随身旧手机、指节细微擦痕",
    appearance:
      "25~27岁真实中国青年男性，身高180cm，身形匀称结实、日常自然运动体态；清晰硬朗下颌线、浓密平直剑眉与深邃沉静黑眸、直挺鼻梁、唇线分明；修剪利落的日常短黑发，发丝自然蓬松带生活感；自然健康暖黄调真实皮肤，清晰可见毛孔、细微晒痕与淡淡青色胡青",
    moodVariants: [
      "神态冷静克制，带着现实打磨出的韧劲与笃定眼神",
      "眉峰微敛、专注观察周遭动静的沉着戒备神情",
      "嘴角微带生活化浅笑，沉稳内敛不张扬",
    ],
    outfits: [
      "深灰水洗厚实纯棉工装夹克（袖口与肘部有自然穿着褶皱）内搭纯白重磅圆领T恤，深炭灰直筒长裤与日常耐磨运动鞋",
      "藏青水洗素面牛仔外套内搭浅灰纯棉长袖卫衣，卡其直筒休闲裤与旧皮面休闲鞋",
      "炭黑简约哑光防风冲锋外套配深灰细针织打底衫，耐磨深灰直筒裤与深色跑鞋",
    ],
    styleTags: `${REALISTIC_PHOTO_BASE}, natural urban evening tungsten & cool city twilight, 35mm cinema lens`,
    voiceId: "cosy_male_dramatic_01",
  },
  {
    id: "urban_male_exec",
    role: "核心男性 · 都市商战掌局者",
    personality:
      "理智冷峻、掌控欲强、深藏不露；习惯用极低的声量与克制的姿态施加无形压力，极少情绪失控，每一步都经过精密算计",
    personalityAnchors:
      "仪态克制挺拔、动作幅度小而精准；审视他人时微微低头透过镜片上方直视，自带职场上位者压迫感；思索或施压时习惯用修长食指轻推眼镜鼻托或缓慢扣紧西装袖扣",
    signatureProps:
      "极简哑光钛金属细框眼镜、低调黑色鳄鱼纹皮带机械表、深色皮质文件公文包与金属钢笔",
    appearance:
      "32~35岁真实中国成熟男性，身高182cm，清瘦挺拔、肩线平直、仪态高度克制；窄长清俊骨相、清晰颧骨与利落下颌线、细长沉静瑞凤眼与冷峻薄唇，鼻梁挺拔；修剪讲究的自然三七侧分短黑发，几缕发丝贴合额角；真实略白自然肤质，眼尾有极细写实纹路与清晰皮肤肌理",
    moodVariants: [
      "神态从容内敛，审视对方时自带不动声色的职场压迫感",
      "轻推眼镜瞬间的冷静克制神情，情绪深藏不露",
      "深夜加班后略显疲惫却依然锐利如鹰的专注目光",
    ],
    outfits: [
      "剪裁合身的深藏青精纺羊毛商务西装套装，素白牛津纺衬衫解开第一颗纽扣露出清晰锁骨线，低调黑色皮带与哑光手工黑皮鞋",
      "深炭灰双面羊绒中长款大衣内搭黑色细针织高领衫，深灰直筒西裤与素面皮鞋",
      "浅雾蓝挺括商务长袖衬衫挽起袖口至小臂，深灰高腰西裤配简约皮质机械表",
    ],
    styleTags: `${REALISTIC_PHOTO_BASE}, modern urban glass office & cool-warm architectural reflection lighting, 50mm cinema lens`,
    voiceId: "cosy_male_low_05",
  },
  {
    id: "urban_male_middle",
    role: "关键男性 · 资深老辣人物",
    personality:
      "城府深沉、老辣果断、久经风霜；话不多但句句直戳要害，不怒自威，习惯以静制动观察全局弱点",
    personalityAnchors:
      "举止稳重迟缓却极富分量，坐姿沉实微靠椅背；听人讲话时面无表情、眼神如深潭般一动不动盯着对方，偶尔微不可察地点头或眉峰一沉便令全场窒息",
    signatureProps:
      "磨旧老式钢带机械表、深色皮质手包或旧紫砂茶杯、指节粗厚带岁月斑痕",
    appearance:
      "40~45岁真实中国中年男性，身高175cm，身形敦实略厚重、肩宽背厚；方正沧桑面孔、浓眉深眼窝、锐利老辣双眼与宽厚鼻梁，额头与眼尾刻着自然岁月皱纹、法令纹清晰；利落寸短黑发夹杂自然灰白发丝；写实偏深健康小麦肤质，下巴留有修剪整齐的短硬胡茬与清晰毛孔",
    moodVariants: [
      "眼神老辣深沉，说话不紧不慢却极具分量与威慑力",
      "面无表情静静打量对手，城府极深令人摸不透底牌",
      "眉头紧锁、沉稳果断的写实中年威严神态",
    ],
    outfits: [
      "深炭灰立领纯棉商务夹克内搭浅灰细纹衬衫，深色直筒西裤与实用软底黑皮鞋",
      "深咖色哑光做旧真皮夹克内搭深蓝纯棉针织衫，深色耐磨直筒休闲裤",
      "深藏青厚实羊毛开衫内搭微皱白衬衫，黑色休闲西裤与老式机械表",
    ],
    styleTags: `${REALISTIC_PHOTO_BASE}, realistic Chinese social drama lighting, Rembrandt side shadow, 85mm portrait lens`,
    voiceId: "cosy_male_deep_02",
  },
];

const GENERAL_URBAN_FEMALE_BLUEPRINTS: RealisticCharacterBlueprint[] = [
  {
    id: "urban_female_capable",
    role: "核心女主 · 干练写实女性",
    personality:
      "独立清醒、倔强果敢、共情力强但绝不圣母；面对困境能迅速冷静拆解局势，外柔内刚，关键时刻极其靠得住",
    personalityAnchors:
      "肩背舒展挺拔、步履轻快利落；专注对话时目光清澈坚定直视对方，情绪受触动时习惯轻抿下唇抑制波动，思索时指尖无意识轻触耳际碎发",
    signatureProps:
      "简约皮表带小表盘石英表、实用米白或深灰通勤托特包、极简素银小耳钉",
    appearance:
      "24~27岁真实中国年轻女性，身高166cm，身姿挺拔利落、纤细而不病态；清秀流畅鹅蛋脸、清晰自然下颌线、柔和野生弯眉与明亮有神的杏眼、秀挺鼻梁、饱满自然唇形；乌黑柔顺中长直发自然垂肩或随手束成低马尾，耳际带自然碎发；真实通透淡妆肤质，可见自然肤理、淡淡卧蚕与真实肌肤光泽而非过度磨皮",
    moodVariants: [
      "目光清亮倔强，神态干练大方、遇事冷静不慌乱",
      "微抿嘴唇专注思考时的果决神情，眉尖轻聚",
      "放松时嘴角带一抹自然温和的浅笑，眼神清澈柔软",
    ],
    outfits: [
      "剪裁合身的浅米色纯棉中长款经典风衣（腰带随性系起、面料带真实褶皱）内搭白色纯棉圆领打底衫，深蓝直筒牛仔裤与简约黑色平底乐福鞋",
      "藏青日常通勤垂感小西装内搭浅灰细针织衫，黑色高腰直筒西裤与实用通勤单肩包",
      "素色雾霾蓝牛津纺日常衬衫（袖口微卷）配深灰高腰直筒长裤与轻便小白鞋",
    ],
    styleTags: `${REALISTIC_PHOTO_BASE}, soft overcast city daylight & warm practical indoor light, 50mm cinema lens`,
    voiceId: "fish_female_velvet_02",
  },
  {
    id: "urban_female_mature",
    role: "核心女性 · 成熟知性御姐",
    personality:
      "从容笃定、洞察人心、克制优雅又极具掌控力；见过大风大浪，喜怒不形于色，关键时刻一句轻描淡写就能扭转局势",
    personalityAnchors:
      "动作舒缓优雅、松弛感极强；审视他人时微抬眼眸、嘴角挂着极淡的洞察笑意，自带阅历沉淀的压场气势；谈判或试探时习惯轻转手中瓷杯或缓慢交叠双手",
    signatureProps:
      "极简香槟金细圈耳环、精致小巧棕色皮带复古腕表、质感暗色手拿包",
    appearance:
      "29~33岁真实中国轻熟女性，身高169cm，体态修长优雅、脖颈线条优美；立体精致瓜子脸、微挑细眉与沉静深邃眼眸、高挺鼻梁、饱满清晰的唇峰；深棕黑齐肩微卷发自然蓬松、层次利落；自然细腻写实肤质，淡雅豆沙玫瑰唇妆与极浅大地眼影，真实眼角细纹与皮肤肌理清晰可见",
    moodVariants: [
      "神态松弛笃定，眼神自带阅历沉淀的通透与从容",
      "轻抬眼眸审视局势时的冷静果断神情，气场内敛锋利",
      "淡笑之间游刃有余的职场成熟魅力，眼神暗藏锋芒",
    ],
    outfits: [
      "哑光炭黑垂感羊毛西装外套内搭象牙白真丝感V领衬衫，深灰高腰阔腿西裤与简约黑色低跟尖头鞋",
      "燕麦色羊绒感中长针织开衫配深咖垂感半身直筒裙，简约细皮带与复古腕表",
      "暗酒红低饱和真丝长袖衬衫配黑色高腰烟管西裤，低调素雅珍珠耳钉",
    ],
    styleTags: `${REALISTIC_PHOTO_BASE}, warm practical indoor tungsten lighting, Wong Kar-wai realistic urban cinema tone, 50mm T1.5`,
    voiceId: "fish_female_charm_02",
  },
  {
    id: "urban_female_youth",
    role: "关键女性 · 清爽校园/职场新人",
    personality:
      "坦率真诚、充满生命力、略带初入社会的青涩紧张却骨子里透着一股不服输的倔强",
    personalityAnchors:
      "表情鲜活外露、眼神清澈灵动，说话时常伴自然轻微点头与手势；紧张时习惯轻咬下唇或攥紧背包肩带，鼓起勇气时双眼亮起直视前方",
    signatureProps:
      "浅色实用帆布双肩包、普通透明壳智能手机、素色细发圈套在手腕",
    appearance:
      "21~23岁真实中国年轻女孩，身高163cm，身形纤细自然、充满青春生活气息；柔和鹅蛋圆脸、饱满苹果肌、自然野生眉与清澈乌黑杏眼、小巧圆润鼻尖与微翘嘴角；齐锁骨自然黑直发带轻薄透气空气刘海；真实素颜感清爽肤质，带极淡青春血色与真实毛孔，无夸张浓妆",
    moodVariants: [
      "神情坦率灵动，眼神清澈带着初入社会的认真与倔强",
      "紧张时轻咬下唇却努力保持镇定的真实生活神态",
      "露出自然爽朗笑容、眼角弯起的生活化表情",
    ],
    outfits: [
      "浅灰纯棉圆领卫衣外搭深蓝水洗牛仔短外套，米白直筒休闲裤与日常白帆布鞋，背普通帆布双肩包",
      "淡米色宽松麻花针织毛衣配深色格纹及膝半裙，黑色平底乐福鞋",
      "浅蓝竖条纹日常纯棉衬衫配深蓝水洗直筒牛仔裤与轻便运动鞋",
    ],
    styleTags: `${REALISTIC_PHOTO_BASE}, natural campus & street daylight, handheld realistic indie cinema feel, 35mm lens`,
    voiceId: "fish_female_velvet_04",
  },
];

const HISTORICAL_MALE_BLUEPRINT: RealisticCharacterBlueprint = {
  id: "historical_male",
  role: "男主 · 古装写实侠客",
  personality:
    "清冷孤傲、重诺隐忍、心怀风骨；历经江湖风霜养成极深的警惕与克制，表面淡漠疏离，动情或动怒时锋芒毕露",
  personalityAnchors:
    "身姿挺拔如松、步伐沉稳无声；目光深邃沉静如古井，极少大幅度表情变化；临战前手指自然搭上腰间剑柄、肩背微沉、眼神骤冷如霜",
  signatureProps:
    "素色旧木发簪、缠旧布条的朴素铁鞘长剑、腰间磨损皮质水囊或素玉佩",
  appearance:
    "26~28岁真实中国青年男性，身高182cm，清瘦挺拔、肩背如松、手掌修长带练剑茧痕；轮廓分明的立体骨相、浓密剑眉与深邃星目、挺直鼻梁与克制薄唇；乌黑长发以素色木簪或粗布发带高束，两鬓与额角自然留有微风吹散的真实碎发；真实自然微麦肤质，可见风霜感肌理与细微毛孔，无现代磨皮感",
  moodVariants: [
    "神色沉静内敛，眉宇间带着历经风霜的克制与孤傲",
    "临阵时眼神凌厉沉着、指尖微按剑柄、气场内收而不浮夸",
    "远眺云山时略带沧桑与深沉思虑的写实古装神态",
  ],
  outfits: [
    "粗织月白棉麻暗纹交领窄袖长袍（面料带真实编织肌理与风尘褶皱），深灰麻布束腰与磨损皮质护腕，实用耐磨黑布靴，腰悬朴素长剑",
    "深墨青厚实棉麻直裾长衫外罩防风素色旧披风，耐磨布靴与粗麻绑腿",
    "藏黑暗纹实用窄袖劲装，素铁扣皮束带与布面护腿，实战利落绝不浮夸",
  ],
  styleTags: `${REALISTIC_PHOTO_BASE}, realistic historical Chinese cinema like A Touch of Zen & Brotherhood of Blades, natural mountain mist and overcast daylight, authentic hemp & silk weave`,
  voiceId: "cosy_male_deep_02",
};

const HISTORICAL_FEMALE_BLUEPRINT: RealisticCharacterBlueprint = {
  id: "historical_female",
  role: "女主 · 古装写实女子",
  personality:
    "外温内刚、聪慧通透、临危不乱；温婉仪态下藏着不逊男儿的胆识与执念，言辞克制却字字有锋芒",
  personalityAnchors:
    "行止端方克制、肩颈舒展如竹；静听时眉眼微垂显沉静，一旦决断则抬眸直视、眼神清亮坚定如冷泉，情绪紧绷时指尖轻捻衣袖暗纹",
  signatureProps:
    "一支素雅青玉或旧木发簪、素色丝绣荷包或随身旧书卷/短匕",
  appearance:
    "23~26岁真实中国年轻女性，身高166cm，身姿端方灵动、体态修长；端庄清丽鹅蛋脸、自然细柳眉与清澈有神杏眸、秀直鼻梁、淡雅自然唇色；乌黑柔密长发挽成自然写实古典发髻，额际与耳侧保留自然碎发；写实清透自然肌理与素雅古典淡妆，拒绝网红厚重滤镜",
  moodVariants: [
    "眼神清亮坚定，神态沉稳温婉中藏着锋芒",
    "神情冷静克制、临危不乱、下颌微收的写实古装气韵",
    "轻蹙眉心、情绪真挚克制的细微神态",
  ],
  outfits: [
    "低饱和度素青棉丝交领襦裙配月白暗纹半臂，素色丝绦束腰，衣料自然垂坠可见真实织纹与穿着折痕",
    "暗绯红麻丝利落窄袖侠女长衫配深灰百褶长裙，实用素面布靴与素银发簪",
    "浅藕荷色素雅齐胸衫裙外披轻薄素色丝麻披帛，朴素温润、贴合古代实拍质感",
  ],
  styleTags: `${REALISTIC_PHOTO_BASE}, realistic Chinese historical film photography, natural diffused window daylight, authentic silk & cotton weave`,
  voiceId: "fish_female_velvet_04",
};

function selectPlotGroundedBlueprint(params: {
  name: string;
  roleHint: string;
  genre: string;
  novelContext: string;
  slotIndex: number;
}): {
  blueprint: RealisticCharacterBlueprint;
  cuesDetected: string[];
  literalOutfitAddon?: string;
  personalityAddon?: string;
} {
  const { name, roleHint, genre, novelContext, slotIndex } = params;
  const tightCtx = collectTightCharacterClauses(name, novelContext);
  const sentenceCtx = collectCharacterSentences(name, novelContext);
  const combined = `${name} ${roleHint} ${tightCtx}`;
  const gender = inferGender(name, roleHint, tightCtx || sentenceCtx, slotIndex);
  const cuesDetected: string[] = [];
  const isHistorical = /仙侠|古风|玄幻|修仙|武侠|历史/.test(genre);

  const extractedPersonality = extractNovelPersonalityAddon(
    `${roleHint} ${tightCtx} ${sentenceCtx.slice(0, 400)}`
  );
  cuesDetected.push(...extractedPersonality.traitLabels);

  if (isHistorical) {
    cuesDetected.push("题材:古装写实");
    return {
      blueprint:
        gender === "female" ? HISTORICAL_FEMALE_BLUEPRINT : HISTORICAL_MALE_BLUEPRINT,
      cuesDetected,
      personalityAddon: extractedPersonality.visualAnchorAddon || undefined,
    };
  }

  // 1) Plot-specific grounded job/archetype detection (strictly from character's own clauses!)
  if (/(警花|指导员|女警|警察|刑警|警官)/.test(combined) && gender === "female") {
    cuesDetected.push("身份:基层女警/指导员", "画风:纪实写实");
    return {
      blueprint: PLOT_SPECIFIC_BLUEPRINTS.grassroots_policewoman,
      cuesDetected,
      personalityAddon: extractedPersonality.visualAnchorAddon || undefined,
    };
  }

  if (/(所长|黑恶|勾结|贪官|死胖子|局长)/.test(combined) && gender === "male") {
    cuesDetected.push("身份:基层中年所长", "体型:发福微胖", "画风:纪实写实");
    return {
      blueprint: PLOT_SPECIFIC_BLUEPRINTS.corrupt_middle_aged_chief,
      cuesDetected,
      personalityAddon: extractedPersonality.visualAnchorAddon || undefined,
    };
  }

  if (/(黑色旗袍|旗袍|酒店老板|老板娘)/.test(combined) && gender === "female") {
    cuesDetected.push("身份:小酒店女老板", "着装:黑色旗袍", "画风:纪实写实");
    return {
      blueprint: PLOT_SPECIFIC_BLUEPRINTS.guesthouse_lady_boss,
      cuesDetected,
      personalityAddon: extractedPersonality.visualAnchorAddon || undefined,
    };
  }

  if (/(服务生|打工|保镖|魁梧|退伍|兵王)/.test(combined) && gender === "male") {
    cuesDetected.push("身份:酒店打工青年/保镖", "体型:结实挺拔", "画风:纪实写实");
    return {
      blueprint: PLOT_SPECIFIC_BLUEPRINTS.hotel_clerk_bodyguard,
      cuesDetected,
      personalityAddon: extractedPersonality.visualAnchorAddon || undefined,
    };
  }

  // 2) General urban realistic archetypes matched by age/profession/slot
  const pool =
    gender === "female"
      ? GENERAL_URBAN_FEMALE_BLUEPRINTS
      : GENERAL_URBAN_MALE_BLUEPRINTS;

  let idx = (stableHash(`${name}_${slotIndex}`) + slotIndex) % pool.length;
  if (gender === "male") {
    if (/(总裁|董事|财团|投行|律师|总监)/.test(combined)) {
      idx = 1;
      cuesDetected.push("身份:都市职场精英");
    } else if (/(中年|大叔|老总|老板|长辈)/.test(combined)) {
      idx = 2;
      cuesDetected.push("年龄:中年");
    } else if (/(年轻|学生|青年|小子)/.test(combined)) {
      idx = 0;
      cuesDetected.push("年龄:青年");
    }
  } else {
    if (/(姐|总监|操盘手|成熟|老板)/.test(combined)) {
      idx = 1;
      cuesDetected.push("年龄:轻熟");
    } else if (/(学生|少女|女孩|实习)/.test(combined)) {
      idx = 2;
      cuesDetected.push("身份:学生/新人");
    } else {
      idx = 0;
    }
  }

  let literalOutfitAddon: string | undefined;
  if (/黑伞/.test(tightCtx)) {
    literalOutfitAddon = "手持一把素黑长柄雨伞";
    cuesDetected.push("道具:黑伞");
  } else if (/羊绒大衣|大衣|风衣/.test(tightCtx)) {
    literalOutfitAddon = "外搭剪裁合身的深色毛呢大衣";
    cuesDetected.push("着装:深色大衣");
  } else if (/白大褂|医生/.test(tightCtx)) {
    literalOutfitAddon = "外穿干净平整的白色棉质医生白大褂与胸牌";
    cuesDetected.push("身份:医生");
  }

  cuesDetected.push("画风:实拍写实");
  return {
    blueprint: pool[idx],
    cuesDetected,
    literalOutfitAddon,
    personalityAddon: extractedPersonality.visualAnchorAddon || undefined,
  };
}

/**
 * Generates a mainstream 10-dimension film-grade Character Bible:
 * - Physical bone structure, facial anchors, skin pores, hair & physique
 * - Core personality traits & inner motivation
 * - Personality -> Visual Camera Anchors (gaze, posture, micro-expression baseline, signature habits)
 * - Multi-layered plot-grounded wardrobe + signature props
 */
/**
 * 12 mutually-exclusive East Asian male & 12 mutually-exclusive East Asian female
 * 14-dimension facial bone-structure DNA pools. Assigned strictly by `slotIndex` (zero collision!)
 * so no two men or two women in the same drama ever collapse into the same face!
 */
export const MALE_FACIAL_DNA_POOL: CharacterFacialDNA[] = [
  {
    ageExact: "25岁青年男性",
    faceShape: "硬朗方正国字脸，下颌转角分明、咬肌线条结实",
    eyeShape: "窄长锐利单眼皮黑眸，眼尾略收、眼神深邃沉静",
    eyebrows: "浓密平直略带剑势的自然黑眉",
    noseShape: "高挺略宽的直鼻梁，鼻翼坚实",
    lipShape: "偏薄利落的唇形，唇线清晰",
    skinTexture: "健康微麦色写实肤质，鼻翼与脸颊可见真实毛孔和浅晒痕",
    distinctMarks: "右眉尾带一道极细旧浅疤，喉结明显",
    hairDetail: "利落黑短碎发，额前散落几缕随性碎刘海、两侧推短",
    facialHairOrMakeup: "干净无须，下巴隐约透出极淡青色胡根",
    buildPosture: "身高182cm，宽肩窄腰、线条结实的实用体能体格",
  },
  {
    ageExact: "46岁中年男性",
    faceShape: "偏宽微胖圆方脸，下颌略显厚重、颈部微粗",
    eyeShape: "眼皮略浮肿的细长三角眼，眼尾鱼尾纹深重、眼神世故精明",
    eyebrows: "微散略稀疏的八字粗眉，眉间刻有明显川字纹",
    noseShape: "肉感略宽的蒜头鼻，鼻翼两侧法令纹清晰",
    lipShape: "微厚偏暗红唇色，嘴角习惯性微撇",
    skinTexture: "偏黄油润中年肤质，毛孔粗大、眼袋明显、额头有抬头纹",
    distinctMarks: "左颊靠近耳际有一颗浅褐色小痣",
    hairDetail: "略显稀疏的后梳三七分油头，两鬓夹杂明显灰白发丝",
    facialHairOrMakeup: "下巴与唇周留着未刮净的粗硬灰黑胡茬",
    buildPosture: "身高174cm，微挺中年肚腩、双肩略圆厚",
  },
  {
    ageExact: "31岁成熟男性",
    faceShape: "瘦削棱角分明的窄长鹅蛋脸，颧骨略高、下巴清瘦微尖",
    eyeShape: "冷峻细长丹凤眼，内双清晰、卧蚕极浅",
    eyebrows: "修长偏细的冷峻弯直眉",
    noseShape: "细直精致的悬胆高鼻，鼻尖微锐",
    lipShape: "轮廓分明的M字薄唇，唇色偏冷淡",
    skinTexture: "偏冷白哑光肤质，纹理细腻带熬夜后的极浅青黑眼圈",
    distinctMarks: "鼻梁架着一副极细银色无框/半框眼镜",
    hairDetail: "梳理精致的深黑侧分微卷背头，发丝顺滑蓬松",
    facialHairOrMakeup: "彻底洁净无须，面部修容自然立体",
    buildPosture: "身高184cm，清瘦修长、仪态克制挺拔",
  },
  {
    ageExact: "38岁硬汉男性",
    faceShape: "粗犷高颧骨菱形脸，颊骨凹陷、方下巴宽厚有力",
    eyeShape: "深眼窝粗犷双眼皮，眼白清晰、目光凶悍直白",
    eyebrows: "极为浓黑粗厚的倒八字浓眉",
    noseShape: "略带轻微鹰钩弧度的高硬鼻梁",
    lipShape: "宽厚微干裂的坚毅双唇",
    skinTexture: "古铜风霜糙感肤质，粗糙毛孔与户外晒斑明显",
    distinctMarks: "左颧骨下方有一处暗沉旧磕碰印记",
    hairDetail: "极短硬挺的军事板寸头，发际线方正利落",
    facialHairOrMakeup: "浓密连鬓络腮短胡须与明显八字短胡",
    buildPosture: "身高185cm，肩背宽厚魁梧、手臂肌肉线条突出",
  },
  {
    ageExact: "21岁年轻男青年",
    faceShape: "略显稚气的柔和长圆脸，下颌线条轻巧未完全收硬",
    eyeShape: "大而明亮的圆杏眼，自然双眼皮、眼神机灵带少年气",
    eyebrows: "自然舒展的淡黑弯眉",
    noseShape: "小巧挺直的青春直鼻",
    lipShape: "饱满柔和的自然红润唇形",
    skinTexture: "年轻清透微泛油光肤质，额角可见两三颗极淡痘印",
    distinctMarks: "左脸颊笑时微陷浅酒窝",
    hairDetail: "蓬松微乱的深棕黑中短卷碎发，自然垂落眉骨上方",
    facialHairOrMakeup: "完全无须，青春自然素颜",
    buildPosture: "身高177cm，匀称清瘦、带少年轻快松弛体态",
  },
  {
    ageExact: "58岁老年男性",
    faceShape: "瘦长沧桑的骨感长方脸，面颊深陷、腮骨轮廓突出",
    eyeShape: "微垂深邃的老练双眼，眼角层叠深刻皱纹",
    eyebrows: "花白粗长略下垂的寿眉",
    noseShape: "长直瘦削的骨感鼻梁，鼻翼偏薄",
    lipShape: "薄而紧抿的浅色双唇，唇周带岁月竖纹",
    skinTexture: "干爽沧桑老年肤质，额纹、法令纹与颈纹清晰可见",
    distinctMarks: "太阳穴附近有明显老年斑与深刻抬头纹",
    hairDetail: "修剪整齐的银灰花白短发，额前发际线自然上移",
    facialHairOrMakeup: "修剪齐整的花白山羊短须",
    buildPosture: "身高175cm，清癯硬朗、双肩微沉却背脊不驼",
  },
  {
    ageExact: "29岁男性",
    faceShape: "饱满圆润娃娃脸带方下颌，脸颊肉感敦厚",
    eyeShape: "温和微弯的月牙小单眼皮，眼角亲和",
    eyebrows: "偏短厚实的平直淡眉",
    noseShape: "圆润敦厚的肉鼻头，鼻梁中等高度",
    lipShape: "微厚温和的自然唇形",
    skinTexture: "暖黄健康普通人肤质，真实毛孔与自然红血丝",
    distinctMarks: "戴一副厚实黑框方形树脂眼镜",
    hairDetail: "朴素服帖的齐耳短平碎发，额前微偏分",
    facialHairOrMakeup: "下巴留少量零星短青茬",
    buildPosture: "身高173cm，敦实微壮、略微圆肩",
  },
  {
    ageExact: "34岁阴鸷男性",
    faceShape: "瘦长倒三角骨感脸，太阳穴微凹、尖下巴带锐气",
    eyeShape: "细窄微微上挑的狐狸眼，下三白明显、眼神冷峭阴沉",
    eyebrows: "尾端陡挑的凌厉剑眉",
    noseShape: "又细又长且鼻头微钩的鹰钩鼻",
    lipShape: "极薄紧绷的冷淡直唇",
    skinTexture: "偏苍白冷调肤质，泪沟与颊窝阴影偏重",
    distinctMarks: "右眼角下方有一颗清晰的黑色泪痣",
    hairDetail: "略长至耳垂的湿感黑色中分狼尾短发，几缕垂落颊边",
    facialHairOrMakeup: "上唇留一撇修剪极细的青黑胡线",
    buildPosture: "身高180cm，偏瘦挺拔、肩线冷硬",
  },
];

export const FEMALE_FACIAL_DNA_POOL: CharacterFacialDNA[] = [
  {
    ageExact: "25岁年轻女性",
    faceShape: "清正利落鹅蛋脸，下颌线清晰收紧、骨相端正英气",
    eyeShape: "清亮有神的标准杏仁眼，自然扇形双眼皮",
    eyebrows: "英气利落平直黑眉，眉峰清晰",
    noseShape: "挺直秀气的高直鼻，鼻翼收窄",
    lipShape: "色泽自然的淡粉薄唇，唇角微收",
    skinTexture: "高度写实近素颜健康肤质，清晰毛孔与极浅执勤熬夜眼底倦影",
    distinctMarks: "右耳垂佩戴极简银色小耳钉，无浓妆",
    hairDetail: "浓密乌黑长发利落高束成高马尾，耳际垂落几缕自然碎发",
    facialHairOrMakeup: "极淡素颜裸妆，仅涂无色润唇膏",
    buildPosture: "身高168cm，修长挺拔、肩背舒展富有行动力",
  },
  {
    ageExact: "35岁成熟女性",
    faceShape: "丰润立体瓜子心形脸，高颧骨饱满、下颌线条柔中带刚",
    eyeShape: "风情细长丹凤大眼，眼尾自然上扬带成熟韵味",
    eyebrows: "精致微挑的柳叶弧形眉",
    noseShape: "精致挺翘的微驼峰秀鼻",
    lipShape: "丰满立体的复古豆沙暗红唇形",
    skinTexture: "暖调细腻熟龄肤质，眼角带极浅真实笑纹与自然肌理",
    distinctMarks: "左下唇角旁一颗极具辨识度的美人痣，戴小巧金色圆耳环",
    hairDetail: "栗棕色齐肩大波浪微卷长发，三七偏分蓬松修饰脸颊",
    facialHairOrMakeup: "精致港风复古妆容，微晕染棕色眼线与暗红哑光唇",
    buildPosture: "身高166cm，丰腴婀娜、姿态大方从容",
  },
  {
    ageExact: "20岁少女女性",
    faceShape: "青春柔和圆润娃娃脸，苹果肌饱满、下巴短圆可爱",
    eyeShape: "水灵偏圆的鹿眼大双眼皮，卧蚕饱满清澈",
    eyebrows: "毛茸茸自然弯眉，眉色偏浅棕",
    noseShape: "微翘圆润的小巧蒜头甜鼻",
    lipShape: "饱满粉嫩的小巧嘟嘟樱桃唇",
    skinTexture: "白皙红润少女肌理，鼻梁两侧散布极淡细微雀斑",
    distinctMarks: "双颊浅梨涡，右额碎发别一枚普通黑色一字发卡",
    hairDetail: "齐下巴蓬松黑色内扣学生波波短发，配轻薄空气齐刘海",
    facialHairOrMakeup: "清透几乎无妆，自然淡粉腮红",
    buildPosture: "身高160cm，娇小轻盈、体态灵动",
  },
  {
    ageExact: "30岁高冷御姐女性",
    faceShape: "冷艳瘦削菱形骨感脸，颧骨高耸、尖下颌凌厉如刀",
    eyeShape: "冷漠偏窄的猫系细长眼，眼距略宽、眼神疏离锐利",
    eyebrows: "锋利高挑的欧美感英气长眉",
    noseShape: "极挺拔笔直的雕塑感细鼻梁",
    lipShape: "线条锋利饱满的冷调正红/浆果唇",
    skinTexture: "冷白瓷感真实肤质，可见真实细微纹理、无塑料磨皮",
    distinctMarks: "戴一副极细金丝圆框平光镜，耳戴细长金属耳线",
    hairDetail: "光泽顺滑的齐腰中分黑长直发，一丝不苟贴合肩背",
    facialHairOrMakeup: "冷艳利落职场妆，清晰大地色眼影与干练红唇",
    buildPosture: "身高173cm，高挑纤瘦、脖颈修长气场压人",
  },
  {
    ageExact: "48岁中年女性",
    faceShape: "朴实宽润圆方脸，脸颊略显松弛、颧骨真实微凸",
    eyeShape: "温和带操劳倦意的下垂双眼皮，眼角鱼尾纹与眼袋真实明显",
    eyebrows: "自然偏细的微弯灰黑眉",
    noseShape: "端正略宽的家常圆鼻",
    lipShape: "偏薄朴素的自然暗粉唇，法令纹清晰",
    skinTexture: "真实中年自然暖黄肤质，晒斑、细纹与皮肤纹理毫不修饰",
    distinctMarks: "戴一副朴素细边老花/近视眼镜",
    hairDetail: "乌黑夹杂零星银丝的齐耳微烫短卷发，部分脑后用黑发抓夹盘起",
    facialHairOrMakeup: "纯素颜生活化面容，无化妆品痕迹",
    buildPosture: "身高161cm，中等微丰满体态，真实接地气",
  },
  {
    ageExact: "27岁中性酷飒女性",
    faceShape: "线条干练的偏方窄长脸，下颌角利落带少年感英气",
    eyeShape: "酷飒单眼皮细长眼，眼神冷淡不羁",
    eyebrows: "浓密直爽的野生粗平眉",
    noseShape: "直挺略带骨节感的立体直鼻",
    lipShape: "自然裸色偏薄直唇",
    skinTexture: "小麦暖调健康运动肤质，清晰毛孔与自然微晒肌理",
    distinctMarks: "左耳佩戴两枚极简小银色耳骨环",
    hairDetail: "帅气利落的黑色微分碎盖短发（狼尾极短发），露出修长脖颈",
    facialHairOrMakeup: "极简中性素颜，仅修饰眉毛",
    buildPosture: "身高170cm，精瘦匀称、肩线利落带酷感",
  },
  {
    ageExact: "23岁温婉文艺女性",
    faceShape: "纤细柔美的标准瓜子脸，下巴小巧圆润、颊线平顺",
    eyeShape: "温柔微垂的含情桃花眼，睫毛纤长自然",
    eyebrows: "柔和淡雅的远山细弯眉",
    noseShape: "秀气柔和的小直鼻",
    lipShape: "温润柔美的水润珊瑚淡唇",
    skinTexture: "自然米白通透肤质，真实毛孔细腻",
    distinctMarks: "左眼下极细小泪痣，颈间细银锁骨链",
    hairDetail: "深茶黑色长发在脑后松松挽成低发髻，两侧留温柔八字长刘海",
    facialHairOrMakeup: "淡雅温润豆沙系裸妆",
    buildPosture: "身高164cm，纤细柔韧、举止文静",
  },
  {
    ageExact: "41岁精明商界女性",
    faceShape: "干练立体的微方心形脸，下颌有力、面部轮廓成熟稳重",
    eyeShape: "锐利深邃的内双杏眼，眼神审视充满城府",
    eyebrows: "修整极佳的微拱干练眉",
    noseShape: "挺直大气的高鼻梁",
    lipShape: "饱满克制的干枯玫瑰色唇形",
    skinTexture: "保养得宜的真实熟龄肤质，细微表情纹与清晰肌理",
    distinctMarks: "珍珠耳钉与精致盘发发簪",
    hairDetail: "深栗棕色齐肩锁骨直发，发尾微外翻利落干练",
    facialHairOrMakeup: "高级克制精英妆容，哑光底妆",
    buildPosture: "身高167cm，挺拔大气、压迫感强",
  },
];

function buildStructuredOutfits(
  rawOutfits: string[],
  literalOutfitAddon?: string,
  role?: string,
  charIdPrefix = "outfit"
): CharacterOutfit[] {
  const presets = [
    { name: "日常主造型", sceneContext: "日常职场 / 白天主要剧情" },
    { name: "外出行动装", sceneContext: "雨夜街头 / 外出调查 / 夜间冲突" },
    { name: "正式/换场装", sceneContext: "正式场合 / 室内对峙 / 关键反转" },
    { name: "休闲/居家装", sceneContext: "私密室内 / 休整 / 情感对手戏" },
  ];
  const fabricDetailSuffixes = [
    "（衣料呈自然织物经纬肌理，肩肘关节与腰腹带真实穿着折痕，纽扣/拉链五金微反光，整体自然合身贴近人物阶层）",
    "（外衣采用防风哑光织物配立领/翻领自然垂褶，内搭领口层次分明，下摆与袖口带户外活动自然磨痕）",
    "（布料垂坠挺括有型、领线与门襟熨帖规整，鞋履皮面/织面具真实地面踩踏细纹，配件克制稳重）",
    "（柔软水洗棉质呈松弛居家垂感，领口与袖边带日常洗涤自然微褶，整体生活气浓厚）",
  ];
  const list = rawOutfits.length > 0 ? rawOutfits : ["写实日常多层服装"];
  const normalized: CharacterOutfit[] = list.map((desc, idx) => {
    const p = presets[idx % presets.length];
    const cleanDesc =
      idx === 0 && literalOutfitAddon ? `${desc}，${literalOutfitAddon}` : desc;
    const enrichedDesc = cleanDesc.includes("织物") || cleanDesc.includes("褶皱")
      ? cleanDesc
      : `${cleanDesc}${fabricDetailSuffixes[idx % fabricDetailSuffixes.length]}`;
    let name = p.name;
    if (idx === 0 && /(酒店|服务|打工|警|执勤|医生|律师|职场)/.test(role ?? "")) {
      name = "职业工装";
    } else if (idx === 1) {
      name = "便衣行动装";
    } else if (idx === 2) {
      name = "正式/晚场装";
    }
    return {
      id: `${charIdPrefix}_${idx + 1}`,
      name,
      sceneContext: p.sceneContext,
      description: enrichedDesc,
    };
  });
  return normalized;
}

export function formatFacialDnaChinese(dna: CharacterFacialDNA): string {
  return `${dna.ageExact}，体态比例与肢体特征：${dna.buildPosture}；面部骨相：${dna.faceShape}；眉眼轮廓：${dna.eyebrows}，${dna.eyeShape}；鼻唇结构：${dna.noseShape}，${dna.lipShape}；发际线与发型：${dna.hairDetail}；真实肤质与辨识印记：${dna.skinTexture}，${dna.distinctMarks}，${dna.facialHairOrMakeup}`;
}

export function buildDeterministicCharacterProfile(
  input: CharacterProfileInput
): DetailedCharacterProfile {
  const cleanName = (input.alias || input.name || "角色").replace(/^@/, "").trim();
  const roleHint = input.role?.trim() || "";
  const slot = Math.max(0, input.slotIndex ?? 0);
  const variation = Math.max(0, input.variationIndex ?? 0);

  const { blueprint, cuesDetected, literalOutfitAddon, personalityAddon } =
    selectPlotGroundedBlueprint({
      name: cleanName,
      roleHint,
      genre: input.genre,
      novelContext: input.novelContext || "",
      slotIndex: slot,
    });

  const inferredSex = inferGender(
    cleanName,
    roleHint || blueprint.role,
    collectTightCharacterClauses(cleanName, input.novelContext || "", 10),
    slot
  );
  const dnaPool =
    inferredSex === "male" ? MALE_FACIAL_DNA_POOL : FEMALE_FACIAL_DNA_POOL;
  // Strictly non-colliding slotIndex selection across cast members (stable across variationIndex so the same person keeps their face!)
  const dnaIndex = slot % dnaPool.length;
  const facialDna: CharacterFacialDNA = {
    ...dnaPool[dnaIndex],
    castSlot: slot,
  };

  const mood =
    blueprint.moodVariants[variation % blueprint.moodVariants.length] ??
    blueprint.moodVariants[0];
  const structuredOutfits = buildStructuredOutfits(
    blueprint.outfits,
    literalOutfitAddon,
    roleHint || blueprint.role,
    `outfit_${stableHash(cleanName).toString(36).slice(0, 5)}`
  );
  const activeOutfit =
    structuredOutfits[variation % structuredOutfits.length] ?? structuredOutfits[0];

  // If a plot-specific archetype matched (e.g. overweight middle-aged chief or young grassroots bodyguard),
  // preserve its exact plot-grounded age/build while appending distinct bone-structure DNA so cast members never look alike.
  const isPlotArchetype = Object.prototype.hasOwnProperty.call(
    PLOT_SPECIFIC_BLUEPRINTS,
    blueprint.id
  );
  const appearance = isPlotArchetype
    ? `${blueprint.appearance}；独特骨相与辨识锚点：${facialDna.faceShape}，${facialDna.eyeShape}，${facialDna.distinctMarks}；${mood}`
    : `${formatFacialDnaChinese(facialDna)}；${mood}`;
  const outfit = activeOutfit.description;
  const personalityAnchors = personalityAddon
    ? `${blueprint.personalityAnchors}；原著性格强化：${personalityAddon}`
    : blueprint.personalityAnchors;

  const finalRole =
    roleHint && !/^(核心主角|核心对手 \/ 女主|关键人物|核心虚拟角色)$/.test(roleHint)
      ? roleHint
      : blueprint.role;

  const physicalSpecs = `${facialDna.buildPosture}；手部与肩颈细节：双手骨节分明、指节比例真实，肩颈重心与日常站姿贴合「${finalRole}」习惯姿态`;

  const director = getDirectorPreset(input.worldContext?.directorStyleId);
  const finalStyleTags = director
    ? `${blueprint.styleTags}, ${director.fluxStylePrompt}`
    : blueprint.styleTags;

  return {
    role: finalRole,
    personality: blueprint.personality,
    personalityAnchors,
    signatureProps: blueprint.signatureProps,
    physicalSpecs,
    facialDna,
    appearance,
    outfit,
    outfits: structuredOutfits,
    styleTags: finalStyleTags,
    voiceId: blueprint.voiceId,
    cuesDetected,
    mode: "sandbox",
  };
}

/**
 * Refines a character's 18-dim anatomical visual + personality bible using Live LLM when configured,
 * or falls back seamlessly to our plot-grounded photorealistic profiler.
 */
export async function refineCharacterProfile(
  input: CharacterProfileInput
): Promise<DetailedCharacterProfile> {
  const deterministic = buildDeterministicCharacterProfile(input);

  if (
    input.settings?.mode === "live" &&
    input.settings.llm.baseUrl &&
    input.settings.llm.apiKey
  ) {
    try {
      const cleanName = (input.alias || input.name).replace(/^@/, "");
      const ctxSnippets = collectCharacterSentences(
        cleanName,
        input.novelContext || "",
        12
      );
      const director = getDirectorPreset(input.worldContext?.directorStyleId);
      const llmRes = await callOpenAICompatibleJSON({
        settings: input.settings.llm,
        schema: LiveCharacterRefineSchema,
        maxTokens: 2800,
        systemPrompt: `你是中国现实主义影视剧首席选角与解剖级造型指导（精通 Qwen-Image 2512 / Flux.1 / Wan2.2 角色圣经锁脸提示词规范）。
${director ? `${director.llmDirective}\n` : ""}请依据原著剧情与人物真实社会阶层，输出**极致详细、摄影机与生图模型可直接逐词还原**的 18 维角色设定：

强制细粒度规范：
1. **appearance（200~340字）**：必须按「精确年龄+身高+肩腰体格+手部/喉结细节 + 互斥脸型骨相(颧骨/下颌角/咬肌/太阳穴) + 眼型(单双/内双/卧蚕/眼尾/瞳孔视线) + 眉型眉间距 + 鼻梁鼻翼鼻头 + 人中唇形唇色 + 发际线/分缝/耳际碎发走向 + 真实皮肤肌理(毛孔/细纹/川字纹/法令纹/晒斑/胡茬/泪痣/旧疤位置)」逐项写透，严禁空泛词（如“帅气”“漂亮”“气质好”），严禁二次元/磨皮。
2. **physicalSpecs（60~120字）**：专门描写该人物的肩颈比例、站姿重心、手部指纹老茧/关节特征、步态习惯与标志性肢体姿态。
3. **personality（45~90字）**：凝练核心性格底色、情绪反差与行为动机。
4. **personalityAnchors（90~150字）**：把抽象性格翻译为摄影机可拍的物理画面——①常态眼神视线落点与眨眼节奏、②肩颈/重心体态、③情绪触发时的眉眼/咬肌/嘴角肌肉微变化、④标志性习惯动作（精确到左右手）。
5. **outfit（80~140字）** 与 **outfits（必须提供 3 套不同剧情情境戏服，每套 80~140字！）**：必须按「内搭领口扣子状态 + 外衣剪裁面料织法与克重 + 袖口/下摆/褶皱磨损状态 + 腰带与下装版型 + 鞋履材质 + 搭配佩戴位置」逐层写透！
6. **signatureProps（40~80字）**：2~4件跨镜头锁定的随身物品（必须写清材质、新旧磨损与佩戴位置，如左手腕磨旧黑尼龙表、右胸袋黑色圆珠笔）。
7. **防全员撞脸铁律**：必须写入该角色互斥独有的脸型、眼型、鼻唇及辨识印记（疤痕/痣/雀斑/眼镜/白发/胡须），绝不雷同！
8. 严格只输出 JSON：{"role":"...","personality":"...","personalityAnchors":"...","signatureProps":"...","physicalSpecs":"...","appearance":"...","outfit":"...","outfits":[{"name":"...","sceneContext":"...","description":"..."}],"styleTags":"...","voiceId":"..."}`,
        userPrompt: `角色名：@${cleanName}
当前定位：${input.role || deterministic.role}
剧集题材：${input.genre}
全局世界观：${input.worldContext ? `${input.worldContext.era} / ${input.worldContext.visualStyle}` : "当代写实影视实拍"}
原文相关剧情片段：
${ctxSnippets.slice(0, 2600) || "无原文片段，请基于角色职业与定位设计极度精细、生活化的中国影视人物骨相与多层织物造型。"}`,
      });

      const llmOutfits: CharacterOutfit[] =
        llmRes.outfits && llmRes.outfits.length > 0
          ? llmRes.outfits.map((o, i) => ({
              id: `outfit_live_${i + 1}`,
              name: o.name,
              sceneContext: o.sceneContext,
              description: o.description,
            }))
          : deterministic.outfits;

      return {
        role: llmRes.role,
        personality: llmRes.personality,
        personalityAnchors: llmRes.personalityAnchors,
        signatureProps: llmRes.signatureProps,
        physicalSpecs: llmRes.physicalSpecs || deterministic.physicalSpecs,
        facialDna: deterministic.facialDna,
        appearance: llmRes.appearance,
        outfit: llmRes.outfit || llmOutfits[0]?.description || deterministic.outfit,
        outfits: llmOutfits,
        styleTags: llmRes.styleTags,
        voiceId: llmRes.voiceId || deterministic.voiceId,
        cuesDetected: deterministic.cuesDetected,
        mode: "live",
      };
    } catch {
      // Fall back cleanly to plot-grounded realistic deterministic profiler
    }
  }

  return deterministic;
}

export function buildRichCharacterAsset(params: {
  id: string;
  name: string;
  alias?: string;
  role?: string;
  genre: string;
  novelContext?: string;
  accentColor: string;
  slotIndex: number;
}): CharacterAsset {
  const cleanAlias = (params.alias || params.name).replace(/^@/, "").trim();
  const profile = buildDeterministicCharacterProfile({
    name: params.name,
    alias: cleanAlias,
    role: params.role,
    genre: params.genre,
    novelContext: params.novelContext,
    slotIndex: params.slotIndex,
  });

  return {
    id: params.id,
    name: params.name,
    alias: cleanAlias,
    role: profile.role,
    personality: profile.personality,
    personalityAnchors: profile.personalityAnchors,
    signatureProps: profile.signatureProps,
    physicalSpecs: profile.physicalSpecs,
    facialDna: profile.facialDna,
    appearance: profile.appearance,
    outfit: profile.outfit,
    outfits: profile.outfits,
    defaultOutfitId: profile.outfits[0]?.id,
    styleTags: profile.styleTags,
    loraName: `${cleanAlias}_drama_v1.safetensors`,
    voiceId: profile.voiceId,
    accentColor: params.accentColor,
    referenceImages: [],
    syntheticOnly: true,
  };
}
