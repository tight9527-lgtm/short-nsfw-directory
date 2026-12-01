import type {
  CharacterAsset,
  CharacterFacialDNA,
  CharacterOutfit,
  PropAsset,
  PropStateVariant,
  RuntimeSettings,
  SceneAsset,
  ShotSpec,
  WorldContextBible,
} from "@/types/workflow";
import { getDirectorPreset } from "@/lib/directors/presets";

export type VisualGender = "male" | "female";

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * High-precision gender inference from character sheet (role, appearance, outfit, voiceId, name).
 * Strongly prioritizes explicit Chinese/English gender words in appearance & role before falling back.
 */
export function inferVisualGender(character: {
  name?: string;
  alias?: string;
  role?: string;
  appearance?: string;
  outfit?: string;
  voiceId?: string;
}): VisualGender {
  const roleAndApp = `${character.role ?? ""} ${character.appearance ?? ""}`;
  const full = `${roleAndApp} ${character.outfit ?? ""} ${character.name ?? ""} ${character.alias ?? ""}`;
  const voice = (character.voiceId ?? "").toLowerCase();

  // 1) Explicit unambiguous biological/role gender terms in appearance or role
  const explicitMale =
    /(?:男性|男子|男主|男人|青年男|中年男|老年男|少年男|硬汉|保镖|少爷|大叔|先生|汉子|帅哥|老头|胡茬|络腮胡|短胡须|喉结|宽肩窄腰|男总裁|男警|所长|父亲|哥哥|弟弟|\bmale\b|\bman\b|\bboy\b|\bguy\b)/i;
  const explicitFemale =
    /(?:女性|女子|女主|女人|年轻女|少女|女孩|美女|千金|大小姐|御姐|女总裁|女警|警花|女老板|小姐|夫人|王妃|皇后|阿姨|大妈|旗袍|长裙|连衣裙|纱裙|红唇|长发飘飘|高马尾|母亲|姐姐|妹妹|\bfemale\b|\bwoman\b|\bgirl\b|\blady\b)/i;

  const maleExplicitHits = (roleAndApp.match(new RegExp(explicitMale.source, "gi")) ?? []).length;
  const femaleExplicitHits = (roleAndApp.match(new RegExp(explicitFemale.source, "gi")) ?? []).length;
  if (maleExplicitHits > femaleExplicitHits) return "male";
  if (femaleExplicitHits > maleExplicitHits) return "female";

  // 2) Voice ID hints
  if (/(male|uncle_fu|eric|dylan|ryan|aiden|yunjian|yunxi)/.test(voice)) return "male";
  if (/(female|vivian|serena|sohee|ono_anna|xiaoxiao)/.test(voice)) return "female";

  // 3) Name & full context fallback
  if (/(姐|妹|娘|姨|婆|姑|嫂|瑶|芳|薇|璃|鸢|岚|雪|琳|娜|婷|婧|蕾|倩|媛|婉|柔|娇|妃|后)/.test(character.name ?? "")) {
    return "female";
  }
  if (/(哥|弟|叔|爷|伯|爸|父|飞|沉|墨|渊|舟|达|龙|虎|豹|峰|强|伟|刚|军|涛|宇|浩|杰|凯|升|明|远|风|霆|烈)/.test(character.name ?? "")) {
    return "male";
  }
  if (explicitMale.test(full)) return "male";
  if (explicitFemale.test(full)) return "female";

  return "male";
}

function extractAgePhrase(text: string, gender: VisualGender): string {
  const rangeMatch = text.match(/(\d{2})\s*[~～\-到至]\s*(\d{2})\s*岁/);
  if (rangeMatch) {
    const mid = Math.round((Number(rangeMatch[1]) + Number(rangeMatch[2])) / 2);
    return `${mid}-year-old`;
  }
  const singleMatch = text.match(/(\d{2})\s*岁/);
  if (singleMatch) {
    return `${singleMatch[1]}-year-old`;
  }
  if (/(老年|老人|花白|银发|六十|七十|老大爷|老太太|老头)/.test(text)) {
    return "62-year-old elderly";
  }
  if (/(中年|四十|四五十|沧桑|发福|大叔|所长|董事长|阿姨)/.test(text)) {
    return "44-year-old middle-aged";
  }
  if (/(成熟|三十|30多|沉稳|总裁|掌局)/.test(text)) {
    return "33-year-old mature";
  }
  if (/(少年|少女|学生|十八|十九|二十|青春)/.test(text)) {
    return "20-year-old young";
  }
  return gender === "male" ? "27-year-old" : "25-year-old";
}

/**
 * 12 strongly differentiated real-actor casting archetypes per gender so Flux.1 Dev NEVER
 * collapses different men into the same man or different women into the same woman!
 * Indexed strictly by `castSlot` when available (zero collisions across cast members).
 */
const MALE_CASTING_SIGNATURES = [
  "angular broad square jawline, sharp narrow monolid eyes, thick straight eyebrows, tanned sun-weathered skin with pores, subtle healed brow scar, short military buzz-cut black hair",
  "heavy round-square middle-aged face, slightly puffy shrewd narrow eyes with deep crow's feet, fuller nose, visible nasolabial folds, receding combed-back graying hair, rough salt-and-pepper beard stubble",
  "gaunt narrow oval face, high cheekbones, long slim phoenix eyes, thin silver-rimmed glasses, pale matte complexion, neatly side-parted wavy dark hair, clean-shaven intellectual look",
  "rugged weathered diamond face, deep-set intense dark eyes under heavy bushy brows, strong slightly aquiline nose, bronze rough skin, thick dark full short beard and mustache, ultra-short crew cut",
  "youthful softly rounded face, wide bright double-eyelid eyes, light cheek dimple, faint teenage skin texture, messy tousled dark-brown shaggy hair falling over forehead, clean-shaven",
  "lean bony elderly rectangular face, hollow cheeks, deep-set experienced eyes with heavy wrinkles, prominent straight bony nose, silver-white short hair, neatly trimmed white goatee",
  "friendly plump round face with sturdy jaw, gentle crescent monolid eyes, rounded broad nose, thick black square-frame eyeglasses, plain flat short haircut, faint chin stubble",
  "sharp inverted-triangle gaunt face, narrow upturned fox eyes, pale tired skin with dark tear-drop mole under right eye, long hooked nose, damp center-parted wolf-cut dark hair, thin pencil mustache",
  "earthy rectangular farmer-like face, high sunburned cheekbones, squinty warm eyes with laugh lines, crooked realistic nose, coarse messy black hair, rugged unshaven jaw",
  "aristocratic long sculpted face, deep calm eyes, thick arched brows, smooth olive skin, sleek slicked-back jet-black hair, razor-sharp clean-shaven jaw",
  "stocky wide-cheeked face, bold heavy brow ridge, wide bridge nose, prominent jaw with short chin beard, faded side-shaved dark hair, muscular thick neck",
  "slender delicate boyish face, slightly drooping melancholic eyes, narrow small nose, pale fair skin, soft wavy shoulder-grazing dark hair",
];

const FEMALE_CASTING_SIGNATURES = [
  "crisp oval face, clean refined jawline, bright focused almond eyes, straight natural dark eyebrows, minimal bare-skin realism with fine pores, sleek black hair tied in a practical high ponytail",
  "full sculpted heart-shaped mature face, expressive elongated phoenix eyes, subtle crow's feet, distinctive beauty mark near lower left lip, chestnut-brown shoulder-length wavy curls, warm retro lipstick",
  "youthful round baby face, full apple cheeks, large bright deer-like double-eyelid eyes, tiny button nose with light freckles, chin-length fluffy black bob haircut with wispy bangs",
  "sharp angular diamond face, prominent high cheekbones, cool narrow cat-like eyes, tall sculpted nose, thin gold-rimmed glasses, glossy waist-length center-parted straight black hair",
  "grounded everyday middle-aged round-square face, gentle tired drooping eyes with realistic eye bags and smile wrinkles, natural unretouched warm skin, practical rimmed glasses, short permed dark hair with gray strands",
  "androgynous lean square-jawed face, cool monolid eyes, thick natural straight brows, warm sun-tanned sporty skin, edgy ultra-short layered tomboy pixie haircut, silver ear cuff",
  "slender delicate teardrop face, soft drooping peach-blossom eyes, small neat nose, tiny tear mole beneath left eye, dark tea-black hair loosely gathered in a low bun with framing strands",
  "commanding mature square-heart face, sharp calculating deep-set eyes, well-groomed arched brows, refined straight nose, pearl earrings, sleek collarbone-length dark chestnut straight hair",
  "earthy broad-cheeked rural face, warm honest eyes, sun-kissed freckled cheeks, full natural lips, single thick black braid draped over one shoulder, zero makeup",
  "striking long oval face, deep-set dramatic eyes, bold full lips, matte olive complexion, voluminous messy dark curls pinned half-up",
  "petite triangular chin face, bright lively upturned eyes, cute dimples when smiling, light brown shoulder-length layered hair with side bangs",
  "dignified elderly oval face, gentle wise eyes framed by fine laugh lines, silver-gray hair neatly combed into a classic low chignon, warm authentic skin texture",
];

const PORTRAIT_LIGHTING_ANGLES = [
  "slight 15-degree turn, warm tungsten side key light with cool ambient shadow in a dim corridor",
  "three-quarter facial angle, soft overcast natural daylight beside a tall window",
  "straight-on medium portrait, dramatic Rembrandt side lighting against dark textured plaster wall",
  "candid slight head tilt, realistic urban dusk neon spill and soft streetlamp backlight",
  "composed eye-level medium close-up, crisp neutral fluorescent indoor practical light",
  "low-key moody portrait, warm amber practical lamp light from left with deep teal background shadows",
  "relaxed natural outdoor candid framing, soft late-afternoon golden sun grazing cheek and hair",
  "sharp editorial cinema close-up, cool rainy twilight window light reflecting in eyes",
];

function translateChineseVisualTraits(text: string, gender: VisualGender): string[] {
  const out: string[] = [];

  // Hairstyle
  if (/(寸头|平头|板寸)/.test(text)) out.push("very short military buzz cut black hair");
  else if (/(三七分|侧分|偏分)/.test(text)) out.push("neatly side-parted short black hair");
  else if (/(背头|大背头|油头)/.test(text)) out.push("slicked-back dark hair");
  else if (/(短碎发|碎发|黑短发|短发)/.test(text)) {
    out.push(gender === "male" ? "natural messy short black hair" : "short chin-length black hair");
  } else if (/(高马尾|马尾)/.test(text)) out.push("black hair tied in a high ponytail");
  else if (/(丸子头|盘发|发髻|低马尾)/.test(text)) out.push("dark hair gathered in a neat low bun");
  else if (/(长卷发|波浪|大波浪|微卷)/.test(text)) out.push("long wavy dark hair");
  else if (/(黑长直|长直发|乌黑长发|长发)/.test(text)) {
    out.push(gender === "male" ? "long tied-back dark hair (historical)" : "long straight black hair");
  }
  if (/(花白|白发|银发)/.test(text)) out.push("salt-and-pepper graying hair");

  // Facial hair / male-specific traits / glasses / scars
  if (gender === "male") {
    if (/(胡茬|胡须|络腮胡|青茬)/.test(text)) out.push("visible dark beard stubble on jaw and chin");
    if (/(宽肩|肌肉|壮实|魁梧|硬朗|体格)/.test(text)) out.push("broad shoulders and athletic masculine build");
    if (/(肚腩|微胖|发福|胖)/.test(text)) out.push("stocky middle-aged heavy build");
    if (/(清瘦|瘦削|修长|挺拔)/.test(text)) out.push("lean tall masculine build");
  } else {
    if (/(高挑|修长|苗条|纤细)/.test(text)) out.push("slender graceful posture");
  }
  if (/(眼镜|金丝眼镜|黑框眼镜)/.test(text)) out.push("wearing thin-framed eyeglasses");
  if (/(疤|伤疤|旧疤)/.test(text)) out.push("subtle faint healed scar near eyebrow");
  if (/(小麦色|微麦色|黝黑|晒痕)/.test(text)) out.push("sun-tanned natural skin tone");
  if (/(白皙|苍白|冷白)/.test(text)) out.push("fair natural skin with subtle pores");

  // Wardrobe / Outfit
  if (/(西装|西服|正装)/.test(text)) {
    if (/(黑|深灰|炭灰)/.test(text)) out.push("tailored dark charcoal business suit and crisp shirt");
    else if (/(白|米白)/.test(text)) out.push("tailored off-white blazer");
    else if (/(酒红|暗红)/.test(text)) out.push("burgundy velvet blazer over dark shirt");
    else out.push("tailored formal business suit");
  }
  if (/(风衣|大衣)/.test(text)) {
    if (/(黑|深蓝|藏青)/.test(text)) out.push("long dark tailored trench coat");
    else if (/(卡其|驼色|米)/.test(text)) out.push("matte khaki trench coat");
    else out.push("long wool overcoat");
  }
  if (/(夹克|皮衣|皮夹克|冲锋衣|防风)/.test(text)) {
    if (/(皮)/.test(text)) out.push("worn black leather jacket");
    else if (/(军绿|橄榄)/.test(text)) out.push("washed olive-green utility canvas jacket");
    else out.push("dark practical zip-up utility jacket");
  }
  if (/(衬衫|衬衣)/.test(text)) {
    if (/(浅蓝|蓝)/.test(text)) out.push("fitted light-blue cotton button-up shirt");
    else if (/(白)/.test(text)) out.push("slightly wrinkled white cotton collared shirt");
    else out.push("everyday cotton collared shirt");
  }
  if (/(马甲|背心)/.test(text)) out.push("navy work vest over shirt");
  if (/(卫衣|连帽)/.test(text)) out.push("charcoal cotton hoodie");
  if (/(旗袍)/.test(text)) out.push("traditional silk embroidered qipao dress");
  if (/(汉服|古装|长袍|道袍|道服|玄袍|白衣|锦袍|仙侠)/.test(text)) {
    out.push("authentic historical Chinese flowing robe with woven silk texture");
  }
  if (/(警服|执勤|制服)/.test(text)) out.push("neat dark-navy Chinese patrol utility uniform");
  if (/(棉袄|旧外套|粗布|农装|胶鞋|劳保)/.test(text)) {
    out.push("weathered everyday rural cotton padded work jacket");
  }
  if (/(牛仔裤|工装裤|西裤)/.test(text)) out.push("practical dark trousers");

  // Expression / Emotion / Physical micro-cues
  if (/(冷峻|冷漠|面无表情|锐利|冷静|克制)/.test(text)) out.push("calm intense stoic gaze, composed expression");
  else if (/(愤怒|怒|狠|凶|阴沉|阴鸷)/.test(text)) out.push("tense furious scowl, furrowed brows, sharp intimidating eyes");
  else if (/(悲伤|泪|哭|沧桑|隐忍)/.test(text)) out.push("melancholic guarded expression, heavy tired eyes");
  else if (/(笑|幽默|松弛|温和|温柔)/.test(text)) out.push("subtle relaxed natural half-smile");
  if (/(咬肌|紧咬|绷紧|下颌)/.test(text)) out.push("clenched tight jawline muscles");
  if (/(皱眉|眉心|川字纹|蹙眉|锁紧)/.test(text)) out.push("deeply furrowed brows with vertical frown crease");
  if (/(冷笑|讥讽|嘴角微勾)/.test(text)) out.push("subtle sardonic half-smirk");
  if (/(湿透|雨水|潮湿|水渍|湿痕)/.test(text)) out.push("damp rainwater drops on shoulders and hair");
  if (/(褶皱|磨旧|陈旧|沾灰)/.test(text)) out.push("authentic worn fabric creases and realistic texture");

  // Signature props & handheld items
  if (/(钥匙|铜钥匙|青铜钥匙)/.test(text)) out.push("holding an old tarnished bronze key");
  if (/(文件夹|档案袋|资料袋|病历|公文)/.test(text)) out.push("holding a dark-blue hardcover case folder");
  if (/(工作证|工牌|警官证|挂绳|证件)/.test(text)) out.push("wearing an ID badge lanyard around neck");
  if (/(手枪|枪|配枪|手铐)/.test(text)) out.push("holding a tactical pistol cautiously");
  if (/(电子表|手表|机械表|腕表)/.test(text)) out.push("wearing a wristwatch on left wrist");
  if (/(玉镯|手镯|手链)/.test(text)) out.push("wearing a pale jade bangle on wrist");
  if (/(圆珠笔|钢笔|签字笔|笔记本|记账本)/.test(text)) out.push("carrying a notebook and pen");
  if (/(酒杯|红酒|白酒|茶杯|咖啡杯)/.test(text)) out.push("holding a glass drink cup");
  if (/(行李箱|背包|单肩包|帆布包|公文包)/.test(text)) out.push("carrying a practical shoulder bag");
  if (/(刀|匕首|长剑|佩剑)/.test(text)) out.push("gripping a metallic blade weapon");

  return Array.from(new Set(out));
}

function translateSceneAndCameraToEnglish(text: string): string[] {
  const out: string[] = [];

  // Shot size & camera angle
  if (/(大特写|极特写|眼神特写)/.test(text)) out.push("extreme close-up shot focusing on eyes and facial emotion");
  else if (/(特写)/.test(text)) out.push("cinematic close-up portrait shot, shallow depth of field");
  else if (/(近景)/.test(text)) out.push("medium close-up cinematic shot");
  else if (/(中景)/.test(text)) out.push("medium waist-up cinematic film shot");
  else if (/(全景|远景|大远景|定场)/.test(text)) out.push("wide establishing cinematic film shot showing full environment");
  else if (/(过肩|OTS)/i.test(text)) out.push("over-the-shoulder cinematic framing");
  if (/(仰拍|微仰|低机位)/.test(text)) out.push("low-angle upward camera perspective");
  if (/(俯拍|微俯|高机位)/.test(text)) out.push("high-angle downward camera perspective");
  if (/(三分|三分法|三分线)/.test(text)) out.push("rule-of-thirds balanced film composition");
  if (/(24mm)/i.test(text)) out.push("24mm wide-angle cinema lens with deep spatial perspective");
  else if (/(35mm)/i.test(text)) out.push("35mm prime cinema lens with natural cinematic perspective");
  else if (/(50mm)/i.test(text)) out.push("50mm T1.5 prime lens with creamy shallow depth of field");
  else if (/(85mm)/i.test(text)) out.push("85mm T1.4 portrait telephoto lens with razor-sharp eye focus");

  // Environment / Time / Weather / Depth layers
  if (/(暴雨|大雨|雨夜|下雨|雨幕|雨丝|湿润|积水)/.test(text)) out.push("heavy rain at night, visible falling raindrops, wet reflective pavement and mist");
  if (/(霓虹|都市|摩天楼|天台|楼顶)/.test(text)) out.push("modern Chinese metropolis rooftop with glowing neon skyline");
  if (/(酒店|大堂|走廊|宴会|会所|大厅)/.test(text)) out.push("dim atmospheric hotel lobby and deep hallway with warm wall sconces and wooden doors");
  if (/(玻璃门|落地窗|窗外)/.test(text)) out.push("background glass door and window revealing cool night street lights");
  if (/(办公室|会议室|写字楼|落地窗)/.test(text)) out.push("modern corporate glass office overlooking night city lights");
  if (/(小巷|暗巷|街角|夜市|街道|马路)/.test(text)) out.push("moody narrow urban backstreet with streetlamps and neon signs");
  if (/(车站|火车站|候车室|月台)/.test(text)) out.push("weathered old provincial train station waiting hall with peeling green paint");
  if (/(乡村|农村|田野|麦田|稻田|村口|砖房|土墙|老宅|山村|黄土)/.test(text)) {
    out.push("authentic rural Chinese countryside village, weathered brick house and open fields");
  }
  if (/(古殿|宫殿|竹林|山崖|江湖|古庙|客栈|山峰)/.test(text)) {
    out.push("atmospheric ancient Chinese architectural courtyard with stone pillars and mountain mist");
  }
  if (/(医院|病房|诊所)/.test(text)) out.push("quiet dimly lit local clinic interior");
  if (/(车内|轿车|驾驶室)/.test(text)) out.push("inside a car cabin at night with passing streetlight reflections on windows");

  // Lighting & color temperature
  if (/(冷青|冷蓝|冷色|青绿|5600K|6000K)/i.test(text)) out.push("cool 5600K cyan-blue ambient shadow lighting");
  if (/(暖金|暖黄|琥珀|黄昏|夕阳|落日|暖灯|壁灯|3200K|3000K)/i.test(text)) out.push("warm 3200K golden amber tungsten wall sconce key light");
  if (/(逆光|轮廓光|剪影|伦勃朗)/.test(text)) out.push("dramatic Rembrandt side lighting and rim backlight");
  if (/(日光|阴天|自然光|散射光)/.test(text)) out.push("soft overcast natural daylight");
  if (/(霓虹洋红|红光|暗红)/.test(text)) out.push("subtle magenta-crimson neon rim accent");
  if (/(倒影|反光)/.test(text)) out.push("realistic wet surface specular reflections");

  // Action verbs & blocking cues
  if (/(对峙|逼视|盯|质问|谈判|凝视)/.test(text)) out.push("tense dramatic face-to-face confrontation, locked eye contact");
  if (/(举起|抬起|高举|递出|亮出)/.test(text)) out.push("raising hand forward visibly presenting an object");
  if (/(逼近|上前|迈前|前倾)/.test(text)) out.push("leaning and stepping forward assertively");
  if (/(转身|回头|侧身)/.test(text)) out.push("turning shoulders and torso responsively");
  if (/(低头|扫视|俯视|抬头)/.test(text)) out.push("lowering gaze briefly toward the object then looking back up");
  if (/(抱臂|交叉手臂)/.test(text)) out.push("standing with arms crossed defensively");
  if (/(推门|推开|倚靠|扶着)/.test(text)) out.push("hand bracing against the door frame");
  if (/(撑伞|打伞|雨伞)/.test(text)) out.push("holding a dark umbrella in the rain");
  if (/(奔跑|追逐|突围|逃)/.test(text)) out.push("dynamic urgent running motion");
  if (/(格斗|打斗|出拳|反杀|拔剑|挥剑)/.test(text)) out.push("intense martial-arts action stance with dynamic motion energy");
  if (/(抽烟|香烟|打火机)/.test(text)) out.push("holding a cigarette with faint rising smoke");
  if (/(电话|手机|短信)/.test(text)) out.push("looking down intently at a glowing smartphone");

  return Array.from(new Set(out));
}

/**
 * Builds a deterministic, high-distinctiveness English character block for Flux.1 Dev / SDXL.
 * Ensures explicit biological gender tokens sit at the very front of CLIP-L (first 25 tokens)
 * so male protagonists NEVER collapse into Flux's default female portrait prior,
 * and every cast member gets a distinct face/bone-structure/wardrobe signature.
 */
export function buildEnglishCharacterDescriptor(character: {
  id?: string;
  name: string;
  alias?: string;
  role?: string;
  appearance?: string;
  outfit?: string;
  facialDna?: CharacterFacialDNA;
  personality?: string;
  personalityAnchors?: string;
  signatureProps?: string;
  voiceId?: string;
  castIndex?: number;
}): {
  gender: VisualGender;
  englishSubject: string;
  distinctSeed: number;
  slotIndex: number;
} {
  const gender = inferVisualGender(character);
  const fullText = [
    character.role,
    character.appearance,
    character.outfit,
    character.personality,
    character.personalityAnchors,
    character.signatureProps,
  ]
    .filter(Boolean)
    .join(" ");

  const age = extractAgePhrase(fullText, gender);
  const hash = stableHash(`${character.id ?? ""}|${character.alias ?? character.name}|${gender}`);
  const signaturePool =
    gender === "male" ? MALE_CASTING_SIGNATURES : FEMALE_CASTING_SIGNATURES;
  const slotIndex =
    typeof character.castIndex === "number" && character.castIndex >= 0
      ? character.castIndex
      : typeof character.facialDna?.castSlot === "number" &&
          character.facialDna.castSlot >= 0
        ? character.facialDna.castSlot
        : hash % signaturePool.length;
  const castingSig = signaturePool[slotIndex % signaturePool.length];
  const traits = translateChineseVisualTraits(fullText, gender);

  // Put distinct casting signature BEFORE generic boilerplate so Flux.1 Dev diversifies bone structure!
  const genderLead =
    gender === "male"
      ? `1man, ${age} Chinese adult male, ${castingSig}`
      : `1woman, ${age} Chinese adult female, ${castingSig}`;

  const englishSubject = [genderLead, ...traits].filter(Boolean).join(", ");

  // Wide prime-spaced seeds across 32-bit range combining cast slot & identity hash
  const distinctSeed = ((hash + slotIndex * 7_919_137) % 890_000_000) + 10_000_000;

  return {
    gender,
    englishSubject,
    distinctSeed,
    slotIndex,
  };
}

/**
 * Builds a gender-aware negative prompt for SDXL / Flux workflows.
 */
export function buildGenderAwareNegativePrompt(
  gendersPresent: VisualGender[],
  baseNegative?: string
): string {
  const base =
    baseNegative?.trim() ||
    "anime, cartoon, 3d cgi render, plastic airbrushed skin, deformed face, extra limbs, blurry, lowres, watermark, text";

  const unique = new Set(gendersPresent);
  if (unique.size === 1 && unique.has("male")) {
    return `woman, female, girl, lady, feminine face, makeup, lipstick, long feminine hair, breasts, dress, skirt, ${base}`;
  }
  if (unique.size === 1 && unique.has("female")) {
    return `man, male, boy, beard, mustache, stubble, masculine jawline, ${base}`;
  }
  return base;
}

/**
 * Compiles a 100% Flux/SDXL-readable English casting portrait prompt for a single character.
 * Guarantees male characters are strictly rendered as men and each cast member has a unique face.
 */
export function compileCharacterPortraitPromptForFlux(params: {
  character: {
    id?: string;
    name: string;
    alias?: string;
    role?: string;
    appearance?: string;
    outfit?: string;
    facialDna?: CharacterFacialDNA;
    personality?: string;
    personalityAnchors?: string;
    signatureProps?: string;
    styleTags?: string;
    voiceId?: string;
    castIndex?: number;
  };
  worldContext?: WorldContextBible | null;
}): {
  prompt: string;
  negativePrompt: string;
  gender: VisualGender;
  distinctSeed: number;
} {
  const desc = buildEnglishCharacterDescriptor(params.character);
  const director = getDirectorPreset(params.worldContext?.directorStyleId);
  const framingAndLight =
    PORTRAIT_LIGHTING_ANGLES[desc.slotIndex % PORTRAIT_LIGHTING_ANGLES.length];

  const styleBlock =
    director?.fluxStylePrompt ||
    "unretouched live-action Chinese movie casting photograph, shot on 50mm cinema lens, natural human skin pores and realistic imperfections, authentic film grain, 8k";

  const genderTag =
    desc.gender === "male"
      ? "ONE CHINESE MAN, 1man, adult male"
      : "ONE CHINESE WOMAN, 1woman, adult female";

  const prompt = [
    genderTag,
    desc.englishSubject,
    `solo live-action film portrait, ${framingAndLight}`,
    styleBlock,
  ]
    .filter(Boolean)
    .join(", ");

  return {
    prompt,
    negativePrompt: buildGenderAwareNegativePrompt([desc.gender]),
    gender: desc.gender,
    distinctSeed: desc.distinctSeed,
  };
}

const QWEN_PORTRAIT_ANGLES_ZH = [
  "平视正面半身选角定妆照，柔和均匀自然棚拍漫射光，五官轮廓、眼型眉骨、鼻梁与下颌线清晰无阴影遮挡，简洁中性暖灰虚化背景，表情自然放松直视前方",
  "平视微侧10度半身选角定妆照，均匀中性自然日光照明，清晰呈现眉眼骨相、发际线与皮肤真实毛孔肌理，纯色微虚化棚拍背景",
  "平视正面胸部以上近景定妆照，干净中性柔和双侧眼神光，完整清晰展示双耳、颈部轮廓与完整服装领口，浅灰中性背景",
  "微侧12度中近景选角定妆照，明亮柔和阴天自然散射窗光，五官立体清晰、发丝分明、零强烈暗影偏色，干净深灰实拍背景",
  "正面平视高清影视试镜定妆照，中性柔光箱均匀正面布光，清晰展现年龄纹路、真实肤质与眼瞳高光，无滤镜无重色温偏色",
  "平视微侧15度标准剧组定妆照，柔和平光均匀照亮全脸轮廓与双肩服装廓形，浅焦中性色调虚化背景",
  "正面近景写实演员档案定妆照，柔和均衡室内自然光，清晰呈现真实骨相、唇形与自然肤色，简洁中性柔焦背景",
  "微侧10度标准影视角色卡定妆照，明亮洁净棚拍柔光，发丝清晰、五官比例端正明确、服饰材质清楚可见，中性浅灰背景",
];

/**
 * Compiles a native-Chinese ultra-detailed casting portrait prompt for Qwen-Image 2512
 * (which uses Qwen2.5-VL 7B and faithfully renders every single Chinese facial bone-structure,
 * age wrinkle, mole, scar, hairstyle, and wardrobe detail with zero Flux same-face collapse!).
 */
export function compileCharacterPortraitPromptForQwenImage(params: {
  character: {
    id?: string;
    name: string;
    alias?: string;
    role?: string;
    appearance?: string;
    outfit?: string;
    facialDna?: CharacterFacialDNA;
    personality?: string;
    personalityAnchors?: string;
    signatureProps?: string;
    voiceId?: string;
    castIndex?: number;
  };
  outfitOverride?: CharacterOutfit | null;
  worldContext?: WorldContextBible | null;
}): {
  prompt: string;
  negativePrompt: string;
  gender: VisualGender;
  distinctSeed: number;
} {
  const desc = buildEnglishCharacterDescriptor(params.character);
  const director = getDirectorPreset(params.worldContext?.directorStyleId);
  const angleZh =
    QWEN_PORTRAIT_ANGLES_ZH[desc.slotIndex % QWEN_PORTRAIT_ANGLES_ZH.length];
  const genderHardLock =
    desc.gender === "male"
      ? "单人中国写实男性影视剧照，阳刚男性骨相与清晰喉结"
      : "单人中国写实女性影视剧照，真实细腻女性五官与体态";
  const outfitText = sanitizePositiveVisualText(
    params.outfitOverride?.description ||
      params.character.outfit ||
      "写实日常多层服装"
  );
  const cleanAppearance = sanitizePositiveVisualText(
    params.character.appearance || ""
  );
  const cleanAnchors = params.character.personalityAnchors
    ? sanitizePositiveVisualText(params.character.personalityAnchors)
    : "";
  const cleanProps = params.character.signatureProps
    ? sanitizePositiveVisualText(params.character.signatureProps)
    : "";

  const prompt = [
    genderHardLock,
    angleZh,
    `人物身份：${params.character.role || params.character.name}`,
    cleanAppearance ? `面部骨相与真实肌理：${cleanAppearance}` : "",
    cleanAnchors ? `神态眼神与体态：${cleanAnchors}` : "",
    `身穿服装：${outfitText}`,
    cleanProps ? `随身细节：${cleanProps}` : "",
    director
      ? sanitizePositiveVisualText(`${director.name}影视美学，${director.fluxStylePrompt}`)
      : "真实电影胶片定妆剧照，自然皮肤毛孔与细纹，发丝清晰，光影立体",
  ]
    .filter(Boolean)
    .join("；");

  const negativePrompt =
    desc.gender === "male"
      ? "女性，女人，少女，口红，浓妆，分屏，多格，拼贴，手持相机，摄影机，网红整容脸，塑料磨皮，动漫，3D渲染，多人，变形五官，水印文字"
      : "男性，胡须，胡茬，喉结，分屏，多格，拼贴，手持相机，摄影机，网红整容脸，塑料磨皮，千篇一律AI脸，动漫，3D渲染，多人，变形五官，水印文字";

  return {
    prompt,
    negativePrompt,
    gender: desc.gender,
    distinctSeed: desc.distinctSeed,
  };
}

function stripMetadataAndMentions(raw: string): string {
  return raw
    .split("|")[0]
    .replace(/@([\p{L}\p{N}_-]+)(?:\[[^\]]+\])?/gu, "$1")
    .replace(/#([\p{L}\p{N}_-]+)/gu, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Strips negative constraints, split-screen/collage words, and camera-hardware
 * entity nouns from positive visual prompts so T2I/I2V diffusion encoders do not
 * accidentally hallucinate cameras in hands or split panels, while keeping all
 * concrete positive scene, prop, lighting, and acting descriptions intact.
 */
function sanitizePositiveVisualText(raw: string): string {
  if (!raw) return "";
  let s = stripMetadataAndMentions(raw);
  const forbiddenPatterns = [
    /[（(][^）)]*(?:绝不|严禁|无动漫|无CGI|非网红|非AI|非贴图|分屏|拼贴|撞脸|串脸|ARRI|摄影机)[^）)]*[）)]/gi,
    /(?:ARRI\s*Alexa(?:\s*Mini)?(?:\s*35mm)?|ARRI\s*35mm|ARRI|35mm\s*电影摄影机|电影摄影机|摄影机)/gi,
    /(?:绝不分屏|绝无多格拼贴|严禁分屏或多格拼贴|严禁分屏|绝无拼贴违和感|严禁女性化特征|绝不磨皮|非网红脸|非AI塑料脸|非贴图感|无动漫|无CGI|无畸形多余手指|零变形零闪烁|绝无多余人物)/gi,
    /(?:多格拼贴|多格|分屏|拼贴)/gi,
    /(?:镜头光学参数|镜头质感|电影摄影美学|摄影美学)[：:]/gi,
  ];
  for (const pat of forbiddenPatterns) {
    s = s.replace(pat, "");
  }
  return s
    .replace(/[（(]\s*[）)]/g, "")
    .replace(/\s*[；;，,]\s*[；;，,]+/g, "，")
    .replace(/^[；;，,。:\s]+|[；;，,:\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function balanceTruncatedParens(s: string): string {
  // Strip any unfinished trailing open parenthetical clause like "夹克（袖口微卷露"
  let out = s.replace(/[（(][^）)]*$/u, "").trim();
  // Strip dangling leading close-paren or separators left behind
  out = out
    .replace(/^[）)；;，,\s]+|[；;，,\s]+$/g, "")
    .trim();
  const opens = (out.match(/[（(]/g) ?? []).length;
  const closes = (out.match(/[）)]/g) ?? []).length;
  if (opens > closes) {
    out += "）".repeat(opens - closes);
  }
  return out;
}

function compactTextByClauses(text: string, maxChars: number): string {
  const cleaned = sanitizePositiveVisualText(text);
  if (!cleaned) return "";
  if (cleaned.length <= maxChars) return balanceTruncatedParens(cleaned);
  const clauses = cleaned.split(/[，,；;。]+/).map((c) => c.trim()).filter(Boolean);
  const picked: string[] = [];
  let len = 0;
  for (const c of clauses) {
    if (len + c.length + 1 <= maxChars) {
      picked.push(c);
      len += c.length + 1;
    } else if (picked.length === 0) {
      return balanceTruncatedParens(c.slice(0, maxChars));
    } else {
      break;
    }
  }
  return balanceTruncatedParens(picked.join("，"));
}

function extractCompactFaceSignature(appearance: string, maxChars = 48): string {
  return compactTextByClauses(appearance, maxChars);
}

function extractCompactOutfit(
  activeOutfit: CharacterOutfit | undefined,
  fallbackOutfit: string,
  maxChars = 54
): string {
  if (activeOutfit) {
    const body = compactTextByClauses(activeOutfit.description, maxChars);
    return body ? `【${activeOutfit.name}】（${body}）` : `【${activeOutfit.name}】`;
  }
  return compactTextByClauses(fallbackOutfit, maxChars + 8);
}

/**
 * Compiles an ultra-detailed, pipeline-noise-free native Chinese T2I prompt for Qwen-Image 2512
 * (`qwen_2.5_vl_7b`), preserving every anatomical detail, shot-specific wardrobe, spatial blocking,
 * held props, 3-layer environment dressing, physical lighting temperatures, and micro-expressions.
 */
export function compileShotT2IPromptForQwenImage(params: {
  rawChinesePrompt: string;
  matchedAssets: CharacterAsset[];
  resolvedOutfits?: Record<string, CharacterOutfit>;
  matchedScenes: SceneAsset[];
  matchedProps?: PropAsset[];
  resolvedPropStates?: Record<string, PropStateVariant>;
  shotSpec?: ShotSpec | null;
  worldContext?: WorldContextBible | null;
  continuityAnchor?: string;
  emotion?: string;
}): {
  prompt: string;
  negativePrompt: string;
  gendersPresent: VisualGender[];
} {
  const director = getDirectorPreset(params.worldContext?.directorStyleId);
  const chars = params.matchedAssets.slice(0, 3);
  const gendersPresent = chars.map((a) => inferVisualGender(a));
  const sc = params.matchedScenes[0];
  const sp = params.shotSpec;

  const cleanAction = compactTextByClauses(params.rawChinesePrompt, 95);
  const cleanBlocking = sp?.spatialBlocking
    ? compactTextByClauses(sp.spatialBlocking, 120)
    : "";
  const combinedPoseText = `${cleanBlocking} ${cleanAction}`;
  const hasExplicitHeldProps =
    /拿着|握着|举|举起|高举|左手|右手|手里|夹着|递出|抓着|钥匙|文件夹|手机|枪|刀|伞|杯|文件|箱/.test(
      combinedPoseText
    );
  const hasShotEmotion = Boolean(sp?.microExpression || params.emotion);

  // 1. Unified single-frame scene, framing & lighting FIRST (highest Qwen2.5-VL attention)
  const framingPieces = [
    sp?.shotSize ? `电影实拍单幅画面，${sanitizePositiveVisualText(sp.shotSize)}` : "电影实拍单幅画面",
    sp?.cameraAngle ? sanitizePositiveVisualText(sp.cameraAngle) : "",
    sc ? `场景为${compactTextByClauses(`${sc.name}，${sc.environment}`, 70)}` : "",
    sp?.environmentDetails ? compactTextByClauses(sp.environmentDetails, 72) : "",
    !sp?.environmentDetails && sp?.sceneSetting && (!sc || !sp.sceneSetting.includes(sc.environment.slice(0, 12)))
      ? compactTextByClauses(sp.sceneSetting, 56)
      : "",
    sp?.lightingSpec
      ? `光线为${compactTextByClauses(sp.lightingSpec, 68)}`
      : sc?.lighting
        ? `光线为${compactTextByClauses(sc.lighting, 56)}`
        : "",
  ]
    .filter(Boolean)
    .join("，");

  // 2. Subjects + tightly bound face/outfit + spatial blocking + opening pose + expression + physical state
  const subjectPieces: string[] = [];
  if (chars.length === 1) {
    const a = chars[0];
    const g = gendersPresent[0];
    const face = extractCompactFaceSignature(a.appearance, 52);
    const outfit = extractCompactOutfit(params.resolvedOutfits?.[a.alias], a.outfit, 48);
    const extraParts = [
      `画面主体为一位中国成年${g === "male" ? "男性" : "女性"}「${a.name}」（${face}）`,
      `身穿${outfit}`,
      !hasExplicitHeldProps && a.signatureProps
        ? `随身携带${compactTextByClauses(a.signatureProps, 28)}`
        : "",
      !hasShotEmotion && a.personalityAnchors
        ? compactTextByClauses(a.personalityAnchors, 28)
        : "",
    ]
      .filter(Boolean)
      .join("，");
    subjectPieces.push(extraParts);
  } else if (chars.length >= 2) {
    const charDescriptions = chars.map((a, idx) => {
      const g = gendersPresent[idx];
      const posLabel = idx === 0 ? "左侧" : idx === 1 ? "右侧" : "中后景";
      const face = extractCompactFaceSignature(a.appearance, 42);
      const outfit = extractCompactOutfit(params.resolvedOutfits?.[a.alias], a.outfit, 40);
      const optionalProp =
        !hasExplicitHeldProps && a.signatureProps
          ? `，随身${compactTextByClauses(a.signatureProps, 22)}`
          : "";
      return `${posLabel}为中国成年${g === "male" ? "男性" : "女性"}「${a.name}」（${face}），身穿${outfit}${optionalProp}`;
    });
    subjectPieces.push(`同框${chars.length}位外貌截然不同的中国写实人物：${charDescriptions.join("；")}`);
  }

  const propPieces = (params.matchedProps ?? []).slice(0, 2).map((p) => {
    const st = params.resolvedPropStates?.[p.alias];
    const spec = compactTextByClauses(p.materialSpec || p.description, 48);
    const stNote = st ? `，当前处于「${st.name}」状态（${compactTextByClauses(st.description, 32)}）` : "";
    return `核心道具「${p.name}」外观与物理材质严格保持：${spec}${stNote}`;
  });

  const posePieces = [
    ...propPieces,
    cleanBlocking,
    cleanAction && (!cleanBlocking || !cleanBlocking.includes(cleanAction.slice(0, 12)))
      ? `定格瞬间：${cleanAction}`
      : "",
    sp?.microExpression
      ? `神态表情：${compactTextByClauses(sp.microExpression, 56)}`
      : params.emotion
        ? `神态表情：${sanitizePositiveVisualText(params.emotion)}`
        : "",
    sp?.physicalState ? `质感细节：${compactTextByClauses(sp.physicalState, 52)}` : "",
    params.continuityAnchor ? compactTextByClauses(params.continuityAnchor, 36) : "",
  ]
    .filter(Boolean)
    .join("；");

  // 3. Pure positive film realism close (zero ARRI/camera nouns, zero negative words)
  const realismClose = director
    ? `${sanitizePositiveVisualText(director.name)}电影胶片质感，浅景深自然虚化远景，真实皮肤毛孔与织物褶皱，人物与环境光影自然统一，双手五指自然精准`
    : "实拍电影胶片质感，浅景深自然虚化远景，真实皮肤毛孔与衣料自然褶皱，人物与背景光影自然统一，双手五指自然精准";

  const prompt = [framingPieces, ...subjectPieces, posePieces, realismClose]
    .filter(Boolean)
    .join("。");

  return {
    prompt,
    negativePrompt:
      gendersPresent.length === 1 && gendersPresent[0] === "male"
        ? "女性，女人，少女，口红，浓妆，分屏，多格，拼贴，漫画格，画中画，手持相机，摄影机，举手机，网红整容脸，塑料磨皮，畸形手指，多余手指，动漫，3D渲染，变形五官，水印文字"
        : gendersPresent.length === 1 && gendersPresent[0] === "female"
          ? "男性，胡须，胡茬，喉结，分屏，多格，拼贴，漫画格，画中画，手持相机，摄影机，举手机，网红整容脸，塑料磨皮，畸形手指，多余手指，千篇一律AI脸，动漫，3D渲染，变形五官，水印文字"
          : "分屏，多格，拼贴，漫画格，画中画，手持相机，摄影机，举手机，两人撞脸，串脸，换脸，网红整容脸，塑料磨皮，畸形手指，多余手指，动漫，3D渲染，变形五官，水印文字",
    gendersPresent,
  };
}

/**
 * Builds a precise Chinese-native multi-reference prompt for Qwen-Image-Edit 2511 (`TextEncodeQwenImageEditPlus`)
 * supporting:
 * - 1 character outfit swap / scene placement (`image1` = char face, optional `image2` = scene)
 * - 2 characters in the same scene (`image1` = char A face, `image2` = char B face, optional `image3` = scene)
 */
export function compileMultiCharacterEditPrompt(params: {
  rawChinesePrompt: string;
  characters: Array<{
    asset: CharacterAsset;
    outfit: CharacterOutfit;
    imageSlot: 1 | 2 | 3;
  }>;
  props?: Array<{
    asset: PropAsset;
    state: PropStateVariant;
    imageSlot: 1 | 2 | 3;
  }>;
  scene?: SceneAsset | null;
  sceneImageSlot?: 2 | 3;
  shotSpec?: ShotSpec | null;
  worldContext?: WorldContextBible | null;
  continuityAnchor?: string;
  emotion?: string;
}): { prompt: string; negativePrompt: string } {
  const director = getDirectorPreset(params.worldContext?.directorStyleId);
  const sp = params.shotSpec;
  const parts: string[] = [];

  // 1. Unified scene, framing & lighting upfront
  const framingHead = [
    sp?.shotSize ? `电影实拍单幅画面，${sanitizePositiveVisualText(sp.shotSize)}` : "电影实拍单幅画面",
    sp?.cameraAngle ? sanitizePositiveVisualText(sp.cameraAngle) : "",
    params.scene && params.sceneImageSlot
      ? `背景空间与光影氛围融合参考图${params.sceneImageSlot}（${compactTextByClauses(`${params.scene.name}，${params.scene.environment}`, 54)}）`
      : params.scene
        ? `场景为${compactTextByClauses(`${params.scene.name}，${params.scene.environment}`, 54)}`
        : "",
    sp?.environmentDetails ? compactTextByClauses(sp.environmentDetails, 56) : "",
    sp?.lightingSpec
      ? `光线为${compactTextByClauses(sp.lightingSpec, 56)}`
      : params.scene?.lighting
        ? `光线为${compactTextByClauses(params.scene.lighting, 46)}`
        : "",
  ]
    .filter(Boolean)
    .join("，");
  if (framingHead) parts.push(framingHead);

  // 2. Character identity + full active wardrobe replacement tightly bound per reference image slot
  if (params.characters.length === 1) {
    const c = params.characters[0];
    const gender = inferVisualGender(c.asset) === "male" ? "男性" : "女性";
    const outfitText = extractCompactOutfit(c.outfit, c.asset.outfit, 54);
    parts.push(
      `人物（${c.asset.name}，${gender}）严格保持图${c.imageSlot}中的真实面部五官、脸型骨相、年龄特征与发型完全一致，将其衣着完整更换为${outfitText}`
    );
  } else if (params.characters.length >= 2) {
    const [c1, c2] = params.characters;
    const g1 = inferVisualGender(c1.asset) === "male" ? "男性" : "女性";
    const g2 = inferVisualGender(c2.asset) === "male" ? "男性" : "女性";
    const o1 = extractCompactOutfit(c1.outfit, c1.asset.outfit, 48);
    const o2 = extractCompactOutfit(c2.outfit, c2.asset.outfit, 48);
    parts.push(
      `画面左侧人物（${c1.asset.name}，${g1}）严格保持图${c1.imageSlot}中的真实面部五官与发型、将其服装完整更换为${o1}；画面右侧人物（${c2.asset.name}，${g2}）严格保持图${c2.imageSlot}中的真实面部五官与发型、将其服装完整更换为${o2}，两位面容截然不同（严禁两人撞脸或串脸）`
    );
  }

  // 2b. Pixel-locked Prop / Product identity slot binding (keeps shape, colorway, surface texture & branding steady)
  if (params.props && params.props.length > 0) {
    const propLockDirectives = params.props.map((p) => {
      const mat = compactTextByClauses(p.asset.materialSpec || p.asset.description, 44);
      const st = p.state ? `，状态为「${p.state.name}」` : "";
      return `核心道具/产品「${p.asset.name}」严格以图${p.imageSlot}中的真实造型轮廓、配色材质、比例与局部细节为准（${mat}${st}），严禁私自改动外观形状或颜色`;
    });
    parts.push(propLockDirectives.join("；"));
  }

  // 3. Spatial blocking, opening pose, micro-expression & physical state
  const cleanBlocking = sp?.spatialBlocking
    ? compactTextByClauses(sp.spatialBlocking, 110)
    : "";
  const cleanAction = compactTextByClauses(params.rawChinesePrompt, 85);
  const combinedPoseText = `${cleanBlocking} ${cleanAction}`;
  const hasExplicitHeldProps =
    /拿着|握着|举|举起|高举|左手|右手|手里|夹着|递出|抓着|钥匙|文件夹|手机|枪|刀|伞|杯|文件|箱/.test(
      combinedPoseText
    );
  if (!hasExplicitHeldProps) {
    const sigProps = params.characters
      .map((c) => (c.asset.signatureProps ? `${c.asset.name}携带${compactTextByClauses(c.asset.signatureProps, 22)}` : ""))
      .filter(Boolean);
    if (sigProps.length > 0) parts.push(sigProps.join("，"));
  }
  if (cleanBlocking) parts.push(cleanBlocking);
  if (cleanAction && (!cleanBlocking || !cleanBlocking.includes(cleanAction.slice(0, 12)))) {
    parts.push(`定格瞬间：${cleanAction}`);
  }
  if (sp?.microExpression || params.emotion) {
    parts.push(
      `神态微表情：${compactTextByClauses(sp?.microExpression || params.emotion || "", 52)}`
    );
  }
  if (sp?.physicalState) {
    parts.push(`质感细节：${compactTextByClauses(sp.physicalState, 46)}`);
  }
  if (params.continuityAnchor) {
    parts.push(compactTextByClauses(params.continuityAnchor, 32));
  }

  // 4. Positive cinema texture close
  parts.push(
    director
      ? `${sanitizePositiveVisualText(director.name)}写实电影质感，浅景深自然虚化远景，人物与环境光影自然统一，真实肤质与衣料褶皱，双手五指自然精准`
      : "写实电影单帧剧照，浅景深自然虚化远景，人物与背景光影自然融合，真实皮肤毛孔与织物褶皱，双手五指自然精准"
  );

  return {
    prompt: parts.filter(Boolean).join("。"),
    negativePrompt:
      "分屏，多格，拼贴，漫画格，画中画，手持相机，摄影机，举手机，两人撞脸，串脸，换脸，畸形手指，多余手指，变形人脸，多余肢体，动漫，卡通，塑料磨皮，拼贴抠图感，低画质，模糊，水印文字",
  };
}

/**
 * Compiles a 100% Flux/SDXL-readable English architectural concept prompt for a scene Bible entry.
 */
export function compilePropStudioTurnaroundPrompt(params: {
  prop: PropAsset;
  worldContext?: WorldContextBible | null;
}): { prompt: string; negativePrompt: string } {
  const mat = compactTextByClauses(
    `${params.prop.name}，${params.prop.materialSpec}，${params.prop.description}`,
    120
  );
  const director = getDirectorPreset(params.worldContext?.directorStyleId);
  return {
    prompt: [
      `纯白至浅中性灰无缝商业棚拍背景，独立道具与产品多角度定妆资产参考图`,
      `核心物件「${params.prop.name}」：${mat}`,
      `左侧为正视角特写，右侧为45度微俯立体视角，清晰展现真实结构轮廓、表面纹理反光、配色与材质边缘细节`,
      director
        ? `${sanitizePositiveVisualText(director.name)}级商业静物布光，均匀柔光箱主光加细腻轮廓高光，零多余背景杂物`
        : "专业商业静物摄影棚拍布光，高清晰度微距质感，锐利材质纹理，背景干净无杂物",
    ].join("；"),
    negativePrompt:
      "人物，手指，手掌，人脸，文字水印，混乱背景，材质融化，结构变形，低画质，模糊，过曝，动漫",
  };
}

export function compileMultiangleCameraPrompt(
  preset: NonNullable<ShotSpec["cameraAnglePreset"]>,
  basePrompt: string
): string {
  const directiveMap: Record<NonNullable<ShotSpec["cameraAnglePreset"]>, string> = {
    front: "正面平视机位重新构图，严格保留原场景建筑结构、光线方向、人物服装与道具不变",
    side_45: "向右移动45度侧面近景机位，严格保留原场景、同款服装与道具外观光线完全一致",
    over_shoulder: "过肩反打（OTS）机位构图，前景虚化肩颈轮廓，清晰聚焦对话对象面部表情与手中道具",
    high_angle: "微俯拍约25度机位俯瞰空间站位与桌面道具位置，严格保持光影连续性",
    low_angle: "微仰拍约18度机位增强戏剧张力，严格保持人物容貌服装与环境细节不变",
    prop_insert: "微距特写插入镜，画面中心聚焦核心道具真实造型纹理与接触部位，严格保持原材质配色",
  };
  return `${directiveMap[preset]}。${basePrompt}`;
}

export function compileSceneConceptPromptForFlux(params: {
  scene: SceneAsset;
  worldContext?: WorldContextBible | null;
}): string {
  const raw = `${params.scene.name} ${params.scene.environment} ${params.scene.lighting} ${params.scene.cameraNotes}`;
  const sceneTags = translateSceneAndCameraToEnglish(raw);
  const director = getDirectorPreset(params.worldContext?.directorStyleId);
  return [
    "wide architectural establishing film set concept photograph, empty cinematic location scouting still, NO PEOPLE, no characters",
    ...sceneTags,
    director?.fluxStylePrompt ||
      "shot on 35mm anamorphic cinema lens, practical volumetric lighting, atmospheric depth, photorealistic movie production design, 8k",
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * Compiles a native-Chinese empty-set architectural concept art prompt for Qwen-Image 2512
 * so every shot sharing the same `#scene` receives a culturally authentic, geometrically
 * consistent visual background anchor via `Qwen-Image-Edit 2511`.
 */
export function compileSceneConceptPromptForQwenImage(params: {
  scene: SceneAsset;
  worldContext?: WorldContextBible | null;
}): { prompt: string; negativePrompt: string } {
  const director = getDirectorPreset(params.worldContext?.directorStyleId);
  const env = compactTextByClauses(`${params.scene.name}，${params.scene.environment}`, 96);
  const light = compactTextByClauses(params.scene.lighting, 72);
  const cam = compactTextByClauses(params.scene.cameraNotes, 48);
  const palette = params.worldContext?.colorPalette
    ? compactTextByClauses(params.worldContext.colorPalette, 42)
    : "";

  const prompt = [
    `实拍电影空镜场景设定概念图，广角稳定平视建立镜头，无人空镜，完整呈现空间结构、前景门框地面、中景墙面陈设与远景纵深`,
    env ? `场景空间「${params.scene.name}」：${env}` : "",
    light ? `物理光线与色温：${light}` : "",
    cam ? `空间景别构图：${cam}` : "",
    palette ? `整体色彩基调：${palette}` : "",
    director
      ? `${sanitizePositiveVisualText(director.name)}电影美术实景质感，建筑线条笔直清晰，真实材质反光与景深层次`
      : "写实影视美术实景建筑摄影，真实材质纹理与自然光影反光，横平竖直无畸变",
  ]
    .filter(Boolean)
    .join("；");

  return {
    prompt,
    negativePrompt:
      "人物，人影，男人，女人，行人，路人，角色，剪影，分屏，多格，拼贴，动漫，3D渲染，低画质，模糊，水印文字",
  };
}

/**
 * Compiles a full shot T2I prompt into Flux/SDXL-readable English with strict per-character gender
 * and distinct face descriptors at the front of the prompt (plus optional Live LLM translation
 * when configured, guarded to always preserve gender anchors).
 */
export async function compileShotT2IPromptForFlux(params: {
  rawChinesePrompt: string;
  compiledPrompt: string;
  matchedAssets: CharacterAsset[];
  resolvedOutfits?: Record<string, CharacterOutfit>;
  matchedScenes: SceneAsset[];
  shotSpec?: ShotSpec | null;
  worldContext?: WorldContextBible | null;
  baseNegativePrompt?: string;
  settings?: RuntimeSettings;
}): Promise<{
  prompt: string;
  negativePrompt: string;
  gendersPresent: VisualGender[];
}> {
  const charDescs = params.matchedAssets.slice(0, 2).map((a) => {
    const activeOutfit = params.resolvedOutfits?.[a.alias];
    return {
      asset: a,
      ...buildEnglishCharacterDescriptor({
        ...a,
        outfit: activeOutfit?.description ?? a.outfit,
      }),
    };
  });
  const gendersPresent = charDescs.map((c) => c.gender);

  const sp = params.shotSpec;
  // Extract rich English scene, prop, lighting, blocking & micro-expression tokens
  const sceneRaw = [
    params.rawChinesePrompt,
    sp?.shotSize ?? "",
    sp?.cameraAngle ?? "",
    sp?.lensSpec ?? "",
    sp?.lightingSpec ?? "",
    sp?.spatialBlocking ?? "",
    sp?.environmentDetails ?? "",
    sp?.physicalState ?? "",
    sp?.microExpression ?? "",
    ...params.matchedScenes.map((s) => `${s.name} ${s.environment} ${s.lighting} ${s.cameraNotes}`),
    params.worldContext?.era ?? "",
    params.worldContext?.atmosphere ?? "",
    params.worldContext?.colorPalette ?? "",
  ].join(" ");
  const sceneAndCamTags = translateSceneAndCameraToEnglish(sceneRaw);
  const propAndMoodTags = Array.from(
    new Set(
      translateChineseVisualTraits(sceneRaw, gendersPresent[0] ?? "male")
    )
  );
  const director = getDirectorPreset(params.worldContext?.directorStyleId);

  let subjectHeader = "";
  if (charDescs.length === 1) {
    const c = charDescs[0];
    subjectHeader =
      c.gender === "male"
        ? `CINEMATIC FILM STILL OF ONE CHINESE MAN: ${c.englishSubject}`
        : `CINEMATIC FILM STILL OF ONE CHINESE WOMAN: ${c.englishSubject}`;
  } else if (charDescs.length >= 2) {
    const [c1, c2] = charDescs;
    subjectHeader = `CINEMATIC TWO-SHOT FILM STILL OF TWO DISTINCT PEOPLE: on the left is ${c1.englishSubject}; on the right is ${c2.englishSubject}`;
  } else {
    subjectHeader = "CINEMATIC LIVE-ACTION CHINESE FILM STILL";
  }

  // Optional fast Live LLM scene-action translation (keeps deterministic gender/identity lock intact at front!)
  let llmActionLine = "";
  if (
    params.settings?.mode === "live" &&
    params.settings.llm.baseUrl &&
    params.settings.llm.apiKey &&
    /[\u4e00-\u9fff]/.test(params.rawChinesePrompt)
  ) {
    try {
      const base = params.settings.llm.baseUrl.replace(/\/$/, "");
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.settings.llm.apiKey}`,
        },
        signal: AbortSignal.timeout(7000),
        body: JSON.stringify({
          model: params.settings.llm.model || "gpt-4o-mini",
          temperature: 0.2,
          max_tokens: 520,
          messages: [
            {
              role: "system",
              content:
                "Translate the complete Chinese film shot specification into dense, vivid photorealistic English visual prompt phrases for Flux.1 Dev T5-XXL. MUST preserve every detail: exact left/right spatial blocking, who holds which exact prop in which hand, exact facial micro-expressions, clothing textures/colors, foreground/midground/background set dressing, light direction and color temperatures, and camera lens framing. NEVER change character gender. Output ONLY one dense English paragraph with no Chinese characters and no markdown.",
            },
            {
              role: "user",
              content: `Characters: ${charDescs
                .map((c) => {
                  const o = params.resolvedOutfits?.[c.asset.alias];
                  return `${c.asset.alias}(${c.gender}, outfit=${o?.description ?? c.asset.outfit}, props=${c.asset.signatureProps ?? ""})`;
                })
                .join(" | ") || "none"}
Shot raw: ${stripMetadataAndMentions(params.rawChinesePrompt).slice(0, 700)}
Spatial blocking: ${sp?.spatialBlocking ?? "N/A"}
Micro-expression: ${sp?.microExpression ?? "N/A"}
Environment layers: ${sp?.environmentDetails ?? params.matchedScenes.map((s) => s.environment).join("; ")}
Lighting & Lens: ${sp?.lightingSpec ?? ""} ${sp?.lensSpec ?? ""}
Physical state: ${sp?.physicalState ?? ""}`,
            },
          ],
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const translated = json.choices?.[0]?.message?.content?.trim() ?? "";
        if (translated && !/[\u4e00-\u9fff]/.test(translated)) {
          llmActionLine = translated.slice(0, 1200);
        }
      }
    } catch {
      // Fall back silently to deterministic English visual compiler
    }
  }

  const prompt = [
    subjectHeader,
    llmActionLine,
    ...sceneAndCamTags,
    ...propAndMoodTags,
    director?.fluxStylePrompt ||
      "photorealistic live-action movie still, shot on ARRI Alexa Mini 35mm cinema lens, natural skin texture, practical cinematic lighting, 8k",
  ]
    .filter(Boolean)
    .join(", ");

  return {
    prompt,
    negativePrompt: buildGenderAwareNegativePrompt(
      gendersPresent,
      params.baseNegativePrompt
    ),
    gendersPresent,
  };
}

/**
 * Computes safe GPU video dimensions matching the shot's aspect ratio:
 * - Wan 2.2 requires multiples of 16
 * - LTX-2 requires multiples of 32
 */
export function resolveI2VDimensions(
  aspectRatio: "9:16" | "16:9" | "1:1" | undefined,
  isLtx2: boolean
): { width: number; height: number } {
  if (aspectRatio === "16:9") {
    return isLtx2 ? { width: 896, height: 512 } : { width: 960, height: 544 };
  }
  if (aspectRatio === "1:1") {
    return { width: 704, height: 704 };
  }
  return isLtx2 ? { width: 512, height: 896 } : { width: 544, height: 960 };
}

/**
 * Compiles a high-adherence motion prompt for Wan 2.2 / Wan 2.1 / LTX-2 I2V:
 * - For Wan 2.2 / Wan 2.1 (native bilingual `umt5_xxl`), PRESERVES every detailed Chinese
 *   action, spatial blocking, prop interaction, micro-expression, and camera movement!
 * - For LTX-2 (English-centric Gemma 3 12B), translates all storyboard action/expression/environment
 *   details into dense present-tense English cinematic motion instructions.
 */
export function compileI2VMotionPrompt(params: {
  rawPrompt: string;
  cameraMove: string;
  emotion?: string;
  directorStyleId?: string;
  matchedAssets?: CharacterAsset[];
  shotSpec?: ShotSpec | null;
  scene?: SceneAsset | null;
  dialogue?: string;
  isLtx2?: boolean;
  isContinuationSegment?: boolean;
  hasDialogue?: boolean;
  isS2V?: boolean;
}): string {
  const director = getDirectorPreset(params.directorStyleId);
  const sp = params.shotSpec;
  const cameraMapEn: Record<string, string> = {
    推镜: "slow smooth 35mm cinema dolly push-in toward the subject",
    拉镜: "steady cinematic dolly pull-back smoothly revealing the surrounding set",
    左摇: "fluid Steadicam pan left smoothly tracking the character motion",
    右摇: "fluid Steadicam pan right smoothly tracking the character action",
    环绕: "smooth subtle 35mm arc orbit camera movement around the subject",
    固定: "locked cinema tripod framing with authentic subtle human breathing and micro-expressions",
  };
  const cameraMapZh: Record<string, string> = {
    推镜: "画面镜头从首帧构图平稳缓慢向前推进（dolly push-in）聚焦人物眼神与动作焦点",
    拉镜: "画面镜头平稳缓慢向后拉远（dolly pull-back）逐步展现周遭空间纵深",
    左摇: "画面镜头平稳顺滑向左横摇跟拍（smooth pan left）",
    右摇: "画面镜头平稳顺滑向右横摇跟拍（smooth pan right）",
    环绕: "画面镜头围绕人物执行克制丝滑的小角度弧线环绕（subtle arc orbit）",
    固定: "固定电影构图稳拍机位，画面稳定不动，专注捕捉细微表情与肢体表演",
  };
  const emotionMapEn: Record<string, string> = {
    冷静: "composed intense expression, steady focused eye contact, subtle controlled eyebrow movement and deliberate calm delivery",
    愤怒: "fierce emotional acting, sharply furrowed brows, tense clenched jaw, forceful emphatic head nods and intense eyes while speaking",
    低语: "intimate hushed emotional acting, leaned-in posture, softly parted lips, expressive lowered eyes and visible breathing cadence",
    惊愕: "vivid startled facial reaction, widened eyes, raised eyebrows, sudden sharp intake of breath and tense shoulders",
    悲伤: "poignant emotional acting, glistening eyes, quivering chin and downcast brow tension with slow heavy exhales",
    暧昧张力: "magnetic expressive eye contact, subtle charged half-smile, gentle head tilt and soft rhythmic breathing",
  };
  const emotionMapZh: Record<string, string> = {
    冷静: "神态沉静笃定，眼神锐利聚焦对方瞳孔，呼吸沉稳克制",
    愤怒: "眉头紧锁竖起深川字纹，眼神怒意逼人，说话或发力时头肩有力微倾",
    低语: "身体微前倾压低声线，眼神轻垂紧锁对方，双唇轻启微颤",
    惊愕: "双眉上扬微张嘴唇急促吸气，肩背瞬间绷紧后戒备",
    悲伤: "眼眶泛红湿润，眉梢微垂压抑，嘴唇微抿颤动缓呼",
    暧昧张力: "目光拉丝久久停留于对方眼唇之间，嘴角极淡微挑轻倾头",
  };

  const subjects = (params.matchedAssets ?? []).slice(0, 2);
  const subjectGenders = subjects.map((a) => inferVisualGender(a));

  // LTX-2 path (English-dominant Gemma 3)
  if (params.isLtx2) {
    const richHay = [
      params.rawPrompt,
      sp?.characterAction ?? "",
      sp?.motionPrompt ?? "",
      sp?.spatialBlocking ?? "",
      sp?.environmentDetails ?? "",
      sp?.physicalState ?? "",
      sp?.microExpression ?? "",
      params.scene?.environment ?? "",
      params.scene?.lighting ?? "",
    ].join(" ");
    const sceneAndAction = translateSceneAndCameraToEnglish(richHay);
    const propsAndVisuals = translateChineseVisualTraits(
      richHay,
      subjectGenders[0] ?? "male"
    );
    const speakingDirective =
      params.hasDialogue || params.isS2V
        ? "actively speaking dialogue aloud with natural synchronized mouth, lips, and jaw movement, vivid expressive facial acting, animated eyes and eyebrows matching spoken emphasis, natural subtle head and shoulder cadence while talking"
        : "moving naturally with realistic facial micro-expressions, natural blinking, and subtle head motion";
    const subjectLine =
      subjectGenders.length === 1
        ? `the Chinese ${subjectGenders[0] === "male" ? "man" : "woman"} is ${speakingDirective}`
        : subjectGenders.length >= 2
          ? `the Chinese ${subjectGenders[0] === "male" ? "man" : "woman"} on the left and the Chinese ${subjectGenders[1] === "male" ? "man" : "woman"} on the right interact naturally on screen, the speaker is ${speakingDirective}, maintaining distinct faces and separate silhouettes`
          : `live-action character ${speakingDirective}`;
    const continuationNote = params.isContinuationSegment
      ? "seamless forward temporal continuation from the exact last frame, maintaining identical lighting, clothing, and continuous forward momentum"
      : "smooth continuous live-action motion starting seamlessly from the reference first frame";

    return Array.from(
      new Set(
        [
          continuationNote,
          subjectLine,
          params.emotion ? emotionMapEn[params.emotion] ?? "" : "",
          cameraMapEn[params.cameraMove] ?? cameraMapEn["推镜"],
          ...sceneAndAction,
          ...propsAndVisuals,
          director?.wanMotionPrompt ?? "",
          "realistic live-action cinema performance, natural fabric and hair physics, stable facial bone structure, zero flicker, zero jump cuts",
        ].filter(Boolean)
      )
    ).join(", ");
  }

  // Wan 2.2 / Wan 2.1 native bilingual `umt5_xxl` path — concise ~200-360 char Chinese core + high-impact English motion cues
  const cleanRaw = compactTextByClauses(params.rawPrompt, 68);
  const cleanMotionSpec = sp?.motionPrompt ? compactTextByClauses(sp.motionPrompt, 88) : "";
  const cleanActionSpec = sp?.characterAction ? compactTextByClauses(sp.characterAction, 68) : "";

  const startAnchorZh = params.isContinuationSegment
    ? "无缝衔接上一镜末帧，保持面容、衣着、手持道具与光影连续演进"
    : "基于首帧当前姿态、五官长相、服装与手中道具位置自然连续起动";

  const subjectLineZh =
    subjects.length === 1
      ? `主体${subjects[0].name}（${subjectGenders[0] === "male" ? "男性" : "女性"}）保持首帧五官与当前穿着`
      : subjects.length >= 2
        ? `左侧${subjects[0].name}（${subjectGenders[0] === "male" ? "男性" : "女性"}）与右侧${subjects[1].name}（${subjectGenders[1] === "male" ? "男性" : "女性"}）各自保持独立面容与位置互动`
        : "实拍写实人物自然表演";

  const blockingZh = sp?.spatialBlocking
    ? compactTextByClauses(sp.spatialBlocking, 64)
    : "";

  const actionSegments: string[] = [];
  if (cleanMotionSpec) actionSegments.push(cleanMotionSpec);
  if (cleanActionSpec && !cleanMotionSpec.includes(cleanActionSpec.slice(0, 12))) {
    actionSegments.push(cleanActionSpec);
  }
  if (
    cleanRaw &&
    !cleanMotionSpec.includes(cleanRaw.slice(0, 12)) &&
    !cleanActionSpec.includes(cleanRaw.slice(0, 12))
  ) {
    actionSegments.push(cleanRaw);
  }

  const speakingZh =
    params.hasDialogue || params.isS2V
      ? `自然开口说话${params.dialogue ? `（「${sanitizePositiveVisualText(params.dialogue).slice(0, 28)}」）` : ""}，嘴唇与下颌随语义清晰开合、眼神与眉梢同步演戏 (actively speaking dialogue aloud with natural synchronized mouth, lips, and jaw movement)`
      : "自然眨眼呼吸，眼神专注流动";

  const expressionZh = [
    sp?.microExpression ? compactTextByClauses(sp.microExpression, 42) : "",
    params.emotion ? emotionMapZh[params.emotion] ?? "" : "",
    params.emotion ? emotionMapEn[params.emotion] ?? "" : "",
    speakingZh,
  ]
    .filter(Boolean)
    .join("；");

  const physicsZh = [
    sp?.physicalState ? compactTextByClauses(sp.physicalState, 40) : "",
    sp?.environmentDetails
      ? compactTextByClauses(sp.environmentDetails, 40)
      : params.scene?.environment
        ? compactTextByClauses(params.scene.environment, 34)
        : "",
    "发丝、衣领与衣服褶皱随动作产生物理惯性，人物五官与服装连贯稳定",
  ]
    .filter(Boolean)
    .join("；");

  const cameraZh = [
    cameraMapZh[params.cameraMove] ?? cameraMapZh["推镜"],
    director?.wanMotionPrompt ?? "",
    "24fps live-action cinema footage, consistent character identity, smooth continuous motion",
  ]
    .filter(Boolean)
    .join("，");

  return [
    startAnchorZh,
    subjectLineZh,
    blockingZh,
    actionSegments.join("；"),
    expressionZh,
    physicsZh,
    cameraZh,
  ]
    .filter(Boolean)
    .join("。\n");
}

/**
 * Async wrapper around `compileI2VMotionPrompt`: for LTX-2 in Live LLM mode, translates rich Chinese
 * shot actions/blocking/expressions into cohesive present-tense English directives; for Wan 2.2 / Wan 2.1,
 * uses the full bilingual lossless motion compiler directly with zero latency.
 */
export async function compileI2VMotionPromptAsync(
  params: Parameters<typeof compileI2VMotionPrompt>[0] & {
    settings?: RuntimeSettings;
  }
): Promise<string> {
  const deterministic = compileI2VMotionPrompt(params);
  if (
    params.isLtx2 &&
    params.settings?.mode === "live" &&
    params.settings.llm.baseUrl &&
    params.settings.llm.apiKey &&
    /[\u4e00-\u9fff]/.test(`${params.rawPrompt} ${params.shotSpec?.characterAction ?? ""}`)
  ) {
    try {
      const base = params.settings.llm.baseUrl.replace(/\/$/, "");
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.settings.llm.apiKey}`,
        },
        signal: AbortSignal.timeout(7000),
        body: JSON.stringify({
          model: params.settings.llm.model || "gpt-4o-mini",
          temperature: 0.2,
          max_tokens: 450,
          messages: [
            {
              role: "system",
              content:
                "Convert the Chinese video shot motion script into one dense, sequential present-tense English cinematic video prompt for LTX-2 I2V. Keep exact left/right actor positions, hand props, physical actions, facial micro-expressions, lip movement if speaking, rain/wind physics, and single smooth camera motion. Output ONLY English prose, no Chinese, no markdown.",
            },
            {
              role: "user",
              content: `Camera: ${params.cameraMove}
Emotion: ${params.emotion ?? "calm"}
Has spoken dialogue: ${Boolean(params.hasDialogue || params.isS2V)}
Blocking: ${params.shotSpec?.spatialBlocking ?? ""}
Action: ${params.shotSpec?.characterAction ?? ""} ${params.shotSpec?.motionPrompt ?? params.rawPrompt}
Micro-expression: ${params.shotSpec?.microExpression ?? ""}
Environment/Physics: ${params.shotSpec?.environmentDetails ?? params.scene?.environment ?? ""} ${params.shotSpec?.physicalState ?? ""}`,
            },
          ],
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const translated = json.choices?.[0]?.message?.content?.trim() ?? "";
        if (translated && !/[\u4e00-\u9fff]/.test(translated)) {
          return `${translated}, ${deterministic}`;
        }
      }
    } catch {
      // fall back cleanly to deterministic LTX-2 English prompt
    }
  }
  return deterministic;
}
