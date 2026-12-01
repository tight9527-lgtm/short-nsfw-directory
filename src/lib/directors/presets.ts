import type { ShotSpec, WorldContextBible } from "@/types/workflow";

export type DirectorCategoryId =
  | "suspense_crime"
  | "urban_action"
  | "romance_drama"
  | "rural_arthouse"
  | "eastern_fantasy"
  | "comedy_stylized"
  | "scifi_horror"
  | "anime_comic";

export interface DirectorCategoryMeta {
  id: DirectorCategoryId;
  label: string;
  accentColor: string;
}

export const DIRECTOR_CATEGORIES: DirectorCategoryMeta[] = [
  { id: "suspense_crime", label: "悬疑罪案", accentColor: "#38BDF8" },
  { id: "urban_action", label: "都市动作", accentColor: "#6366F1" },
  { id: "romance_drama", label: "情感文艺", accentColor: "#F43F5E" },
  { id: "rural_arthouse", label: "乡村文艺", accentColor: "#84CC16" },
  { id: "eastern_fantasy", label: "古风奇幻", accentColor: "#EF4444" },
  { id: "comedy_stylized", label: "喜剧风格", accentColor: "#F59E0B" },
  { id: "scifi_horror", label: "科幻恐怖", accentColor: "#A855F7" },
  { id: "anime_comic", label: "动画漫剧", accentColor: "#06B6D4" },
];

export type DirectorStyleId =
  | "wong_kar_wai"
  | "christopher_nolan"
  | "denis_villeneuve"
  | "zhang_yimou"
  | "david_fincher"
  | "quentin_tarantino"
  | "bong_joon_ho"
  | "johnnie_to"
  | "shunji_iwai"
  | "stephen_chow"
  | "james_wan"
  | "tsui_hark"
  | "chad_stahelski"
  | "hirokazu_koreeda"
  | "wes_anderson"
  | "guillermo_del_toro"
  | "makoto_shinkai"
  | "hayao_miyazaki"
  | "ang_lee"
  | "hou_hsiao_hsien"
  | "jia_zhangke"
  | "bi_gan"
  | "li_ruijun";

export interface DirectorStylePreset {
  id: DirectorStyleId;
  category: DirectorCategoryId;
  name: string;
  englishName: string;
  /** Short genre-lane tagline */
  lane: string;
  representativeWorks: string;
  bestForGenres: string[];
  accentColor: string;
  /** Concise manifest explaining why this director's style is unmistakable */
  signatureSummary: string;
  /** Concrete camera framing & lens grammar */
  cameraAngle: string;
  lensSpec: string;
  /** Concrete physical lighting & 3-color palette grammar */
  lightingSpec: string;
  /** Acting & micro-expression direction */
  actingGuidance: string;
  /** English photography style anchor injected into Flux / SDXL T2I */
  fluxStylePrompt: string;
  /** English physics & camera-motion anchor injected into Wan 2.2 / Seedance / Kling I2V */
  wanMotionPrompt: string;
  /** Signature transition style for timeline assembly */
  preferredTransition: NonNullable<ShotSpec["transitionToNext"]>;
  /** World context bible overrides when adopting this director as style direction */
  worldContextTemplate: Omit<WorldContextBible, "era"> & {
    defaultEraHint: string;
  };
  /** Concise directive injected into Live LLM script/character/adaptation system prompts */
  llmDirective: string;
}

export const DIRECTOR_STYLE_PRESETS: DirectorStylePreset[] = [
  // =========================================================================
  // 既有核心 8 位大师导演
  // =========================================================================
  {
    id: "wong_kar_wai",
    category: "romance_drama",
    name: "王家卫",
    englishName: "Wong Kar-wai",
    lane: "港风霓虹 · 暧昧孤寂文艺",
    representativeWorks: "《花样年华》《重庆森林》《堕落天使》",
    bestForGenres: ["都市悬疑情感微短剧", "民国豪门谍战短剧", "文艺爱情"],
    accentColor: "#F43F5E",
    signatureSummary:
      "杜可风式高饱和翡翠绿/琥珀金/洋红撞色，善用门框、玻璃、雨帘前景遮挡制造暧昧偷窥感，克制凝视、抽帧慢快门情绪拖影与诗意独白留白。",
    cameraAngle:
      "王家卫式贴身过肩与前景遮挡偷窥构图（借门框、百叶窗、雨滴玻璃或镜面分割画幅，人物居非对称边缘留白）",
    lensSpec:
      "ARRI 28mm/35mm 复古变形宽银幕大光圈定焦，极浅景深前景虚化，柔和胶片晕光与真实颗粒质感",
    lightingSpec:
      "高饱和翡翠绿荧光管与3000K暖琥珀钨丝台灯撞色，窗外霓虹洋红散景渗入暗部；杜可风式浓烈胶片明暗对比与潮湿反光",
    actingGuidance:
      "情绪极度克制而暗流汹涌，眼神欲言又止、视线游移停留于对方侧颜与肩颈，嘴角轻抿或极淡苦笑，留白处见深情与孤寂",
    fluxStylePrompt:
      "directed by Wong Kar-wai, Christopher Doyle cinematography, 35mm Kodak Vision3 film grain, emerald green and warm amber tungsten neon color palette, lush foreground framing through glass door or rain-streaked window, intimate melancholic atmosphere, sensual chiaroscuro shadows, authentic unretouched human skin",
    wanMotionPrompt:
      "Wong Kar-wai poetic handheld drifting camera movement, subtle dreamy step-printing rhythm, gentle lingering gaze and restrained breathing, warm neon reflections shifting softly across wet glass, smooth intimate cinematic pacing",
    preferredTransition: "dissolve",
    worldContextTemplate: {
      defaultEraHint: "霓虹雨夜都市 / 潮湿怀旧都会暗调空间",
      atmosphere:
        "湿润暧昧、孤寂克制、霓虹灯影与老旧走廊交错的诗意都市呼吸感",
      visualStyle:
        "王家卫×杜可风 35mm 复古胶片美学，前景门框/玻璃遮挡构图，浓郁明暗对比与真实颗粒肌理",
      colorPalette: "翡翠绿 #10B981、暖琥珀金 #D97706、深洋红 #E11D48 与潮湿炭黑",
      narrativeTone:
        "克制留白、情感暗涌、以眼神与微动作传递未说出口的欲望与遗憾",
      dialogueStyle:
        "富有诗意潜台词与时间感，表面云淡风轻、字里行间暗藏锋芒与执念",
      soundscape:
        "潮湿雨声、老式吊扇与高跟鞋回响、慵懒大提琴与低沉萨克斯爵士铺底",
    },
    llmDirective:
      "【导演风格定向：王家卫】全程采用王家卫×杜可风美学：构图善用门框/玻璃/雨帘前景遮挡与非对称留白；色调锁定翡翠绿+暖琥珀+霓虹洋红高饱和胶片质感；表演强调克制凝视、欲言又止的微表情；台词富有潜台词、时间意象与情感留白。",
  },
  {
    id: "christopher_nolan",
    category: "suspense_crime",
    name: "克里斯托弗·诺兰",
    englishName: "Christopher Nolan",
    lane: "IMAX 硬核悬疑 · 冷峻时间建筑",
    representativeWorks: "《盗梦空间》《蝙蝠侠：黑暗骑士》《奥本海默》",
    bestForGenres: ["都市悬疑情感微短剧", "都市动作悬疑微短剧", "硬核商战推理"],
    accentColor: "#38BDF8",
    signatureSummary:
      "IMAX 65mm 硬朗实拍写实质感，冷钢蓝与暖金低饱和克制色调，强建筑几何纵深构图，沉稳压迫推镜与层层嵌套的高密度悬疑节奏。",
    cameraAngle:
      "诺兰式强建筑纵深与几何对称机位，低角度微仰凸显人物决断力与宏大都市空间压迫感",
    lensSpec:
      "IMAX 65mm / Panavision 35mm 高解析实拍定焦，锐利焦点与自然宽广景深，真实光学质感零数码塑料感",
    lightingSpec:
      "冷冽5600K钢蓝阴天/玻璃幕墙天光为主调，点缀3200K克制暖金室内钨丝反差光；高对比钢蓝、岩灰与暗金写实电影调色",
    actingGuidance:
      "高度理智克制、目光如精密仪器般冷静审视，语速紧凑清晰、咬字果断，高压之下仅以眉峰微锁与呼吸收紧泄露天崩地裂的心理博弈",
    fluxStylePrompt:
      "directed by Christopher Nolan, Hoyte van Hoytema IMAX 65mm practical live-action cinematography, cold steel blue and muted warm amber color grade, razor-sharp architectural symmetry and depth, grounded gritty urban realism, natural skin texture, zero CGI gloss",
    wanMotionPrompt:
      "Christopher Nolan authoritative slow push-in dolly shot with relentless tension, crisp practical camera inertia, controlled intense character focus and precise blocking, steady 24fps IMAX theatrical clarity",
    preferredTransition: "cut",
    worldContextTemplate: {
      defaultEraHint: "冷峻现代都市 / 钢筋玻璃金融与暗流空间",
      atmosphere:
        "高压理性、争分夺秒、精密棋局般层层收紧的冷冽悬疑压迫感",
      visualStyle:
        "诺兰 IMAX 65mm 实拍写实美学，硬朗建筑几何纵深、锐利光影层次与胶片微颗粒",
      colorPalette: "冷钢蓝 #0284C7、水泥岩灰 #475569、深黑与克制焦糖金 #B45309",
      narrativeTone:
        "多线并进、强逻辑悬念钩子、紧凑利落且层层反转的宏大叙事节奏",
      dialogueStyle:
        "理性犀利、信息密度高、直击规则本质与时间底牌的锋利台词",
      soundscape:
        "高频机械秒针滴答脉冲、低频铜管轰鸣渐强与干净利落的实拍环境音",
    },
    llmDirective:
      "【导演风格定向：克里斯托弗·诺兰】全程采用诺兰 IMAX 写实悬疑美学：强调强建筑几何纵深与低饱和钢蓝/岩灰/暖金配色；镜头采用沉稳压迫慢推与干脆硬切；人物表演理性克制、高密逻辑交锋；音效融入时间滴答节拍与低频铜管压迫感。",
  },
  {
    id: "denis_villeneuve",
    category: "scifi_horror",
    name: "丹尼斯·维伦纽瓦",
    englishName: "Denis Villeneuve",
    lane: "巨物极简史诗 · 科幻末世氛围",
    representativeWorks: "《银翼杀手2049》《沙丘》《降临》",
    bestForGenres: ["赛博朋克暗黑短剧", "科幻悬疑", "末世史诗"],
    accentColor: "#F59E0B",
    signatureSummary:
      "罗杰·狄金斯式极致剪影与大气体积雾，单色极简黄沙琥珀或冰冷青灰视觉统治，巨物尺度对比渺小个体，缓慢如仪式般的沉稳滑移运镜。",
    cameraAngle:
      "维伦纽瓦式巨物尺度广角与极简对称剪影构图，大面积负空间凸显孤寂与宿命压迫感",
    lensSpec:
      "ARRI Alexa LF 28mm/40mm 宽银幕电影定焦，极其干净通透的光学反差与克制大气景深",
    lightingSpec:
      "极简主义单一主光源与强烈体积光束（Volumetric Light）穿透薄雾或尘埃，高纯度暗琥珀橙或冰冷青灰单色统治级影调",
    actingGuidance:
      "极度克制深沉的静默表演，大幅减少多余小动作，靠凝固的眼神、缓慢呼吸与轮廓剪影传递史诗级孤独与震撼",
    fluxStylePrompt:
      "directed by Denis Villeneuve, Roger Deakins cinematography, monumental brutalist architectural scale, dramatic volumetric mist and single-source rim silhouette lighting, minimalist desaturated amber-ochre and cold slate blue palette, awe-inspiring atmospheric depth, ARRI Alexa LF 8k film still",
    wanMotionPrompt:
      "Denis Villeneuve hypnotic ultra-slow gliding Steadicam movement, drifting atmospheric haze and dust particles catching volumetric light beams, stoic restrained character motion, monumental cinematic stillness",
    preferredTransition: "fadeblack",
    worldContextTemplate: {
      defaultEraHint: "近未来巨构都市 / 苍茫废土与冷冽赛博空间",
      atmosphere:
        "宏大孤寂、大气雾霭弥漫、带着不可抗拒宿命感的沉静史诗压迫感",
      visualStyle:
        "维伦纽瓦×罗杰·狄金斯极简巨物美学，强烈体积光剪影、干净建筑线条与极致大气透视",
      colorPalette: "沙丘暗琥珀 #D97706、冰冷铅青灰 #334155、雾白与深邃炭黑",
      narrativeTone:
        "沉着克制、以画面尺度和静默张力替代廉价喧闹，步步蓄力至震撼爆发",
      dialogueStyle:
        "惜字如金、凝练而具哲学宿命感，每句台词都带有沉重回响",
      soundscape:
        "浩瀚低频次声波轰鸣、风沙/电流空间共振与极简冰冷电子弦乐",
    },
    llmDirective:
      "【导演风格定向：丹尼斯·维伦纽瓦】全程采用维伦纽瓦×狄金斯极简史诗美学：画面强调巨物建筑尺度、大面积留白、体积光穿透薄雾与单色（暗琥珀或冰冷铅灰）视觉统治；运镜极缓平稳；人物表演深沉克制、台词精炼具宿命回响。",
  },
  {
    id: "zhang_yimou",
    category: "eastern_fantasy",
    name: "张艺谋",
    englishName: "Zhang Yimou",
    lane: "东方极致色彩 · 古风仪轨武侠",
    representativeWorks: "《英雄》《影》《满江红》《十面埋伏》",
    bestForGenres: ["古风仙侠权谋短剧", "武侠悬疑", "东方美学"],
    accentColor: "#EF4444",
    signatureSummary:
      "极具东方视觉冲击力的极致色彩秩序（水墨黑白灰 / 朱红玄黑素白），对称仪轨建筑调度，雨雪竹林与织物飘动的诗意写实物理美学。",
    cameraAngle:
      "张艺谋式东方对称仪轨构图与纵深长廊调度，善用大面积前景纱幔、雨幕、落叶或竹影形成层次画卷",
    lensSpec:
      "ARRI 35mm/85mm 电影定焦交替，大远景写意山水建筑与极近人像特写形成强烈视觉韵律",
    lightingSpec:
      "东方画卷级高对比主色调：水墨青灰+朱红点睛或玄黑+月白素雅统一配色，自然天光结合灯笼暖火光影流动",
    actingGuidance:
      "仪态端方极具古典气韵，情绪外收内炽，眼神锋利如剑、衣袖微动间暗藏权谋杀机与侠骨柔情",
    fluxStylePrompt:
      "directed by Zhang Yimou, Zhao Xiaoding oriental cinema aesthetics, iconic bold Chinese monochrome ink-wash and crimson-gold color discipline, symmetrical classical pavilion architecture, billowing silk and linen fabrics in rain or mist, authentic historical realism, 8k theatrical film still",
    wanMotionPrompt:
      "Zhang Yimou lyrical slow-motion physical elegance, raindrops and drifting silk robes moving with crisp inertia, poised ceremonial camera glide or sweeping track, dramatic eastern visual rhythm",
    preferredTransition: "dissolve",
    worldContextTemplate: {
      defaultEraHint: "东方古典权谋江湖 / 烟雨楼台与水墨山河",
      atmosphere:
        "庄严绮丽、风声鹤唳、充满东方仪轨张力与水墨诗意的史诗氛围",
      visualStyle:
        "张艺谋东方色彩美学，极高色彩纪律（水墨青灰/玄黑/朱红/月白），对称空间调度与真实织物光影",
      colorPalette: "宣纸墨黑 #18181B、水墨青灰 #64748B、宫墙朱红 #DC2626 与素月白",
      narrativeTone:
        "以静制动、权谋反转暗藏杀机，视觉奇观与凌厉情绪节拍交织",
      dialogueStyle:
        "雅致凝练、暗藏机锋、自带古风权谋分寸感与铿锵顿挫",
      soundscape:
        "暴雨竹林沙沙声、战鼓重锤卡点、古琴泛音与箫声苍凉留白",
    },
    llmDirective:
      "【导演风格定向：张艺谋】全程采用张艺谋东方极致色彩与仪轨美学：严格保持画面色彩纪律（如水墨黑白灰或朱红玄黑）；构图讲究东方对称、雨幕/纱幔/竹影层次；动作强调衣袂与自然元素的物理韵律；配乐突出鼓点、古琴与冷冽留白。",
  },
  {
    id: "david_fincher",
    category: "suspense_crime",
    name: "大卫·芬奇",
    englishName: "David Fincher",
    lane: "冷冽罪案手术刀 · 精密控制狂",
    representativeWorks: "《七宗罪》《消失的爱人》《社交网络》《十二宫》",
    bestForGenres: ["都市动作悬疑微短剧", "犯罪推理", "心理惊悚"],
    accentColor: "#10B981",
    signatureSummary:
      "手术刀般冰冷精准的摄影控制：人物不动镜不动、人物一动镜即机械同步滑行；标志性病态青绿/暗黄低照度实用荧光阴影与窒息级心理审讯压迫感。",
    cameraAngle:
      "大卫·芬奇式绝对水平精准对称机位，略低视平线审讯特写与严苛居中几何构图，零多余手持晃动",
    lensSpec:
      "RED V-Raptor / Leica Summilux 29mm~50mm 极锐利电影定焦，高反差暗部细节清晰，冷峻精确景深",
    lightingSpec:
      "标志性病态青绿与暗琥珀低照度实用光：顶置老旧荧光灯管与局部暗暖台灯，极深阴影吞没边缘，去饱和冷冽暗调",
    actingGuidance:
      "极度克制的心理暗战微表情——眼神冰冷穿透、微不可察的吞咽与眼睑抽动、平静语调下藏着令人脊背发凉的算计与危险",
    fluxStylePrompt:
      "directed by David Fincher, Jeff Cronenweth cinematography, clinical precision framing, sickly desaturated teal-green and dark amber tungsten practical lighting, deep moody low-key shadows, razor-sharp interrogation close-up, unnerving psychological realism, 8k digital cinema still",
    wanMotionPrompt:
      "David Fincher mathematically smooth motorized tracking shot locked precisely to subject movement, zero handheld jitter, subtle chilling micro-expressions and unblinking gaze, sterile ominous low-key atmosphere",
    preferredTransition: "fade",
    worldContextTemplate: {
      defaultEraHint: "阴雨灰暗现代都市 / 密闭审讯室、老旧走廊与深夜办公楼",
      atmosphere:
        "冰冷窒息、精密算计、每处阴影都暗藏秘密与背叛的心理惊悚氛围",
      visualStyle:
        "大卫·芬奇临床冷冽罪案美学，绝对平稳精确运镜、低照度实用荧光灯阴影与极致皮肤质感",
      colorPalette: "病态青绿 #0F766E、暗旧琥珀 #92400E、炭黑阴影与冷荧光白",
      narrativeTone:
        "精密剥茧、冷峻冷静、高频信息翻转与令人不安的心理压迫感",
      dialogueStyle:
        "冷静犀利、语速平稳却字字见血、擅长不动声色的逻辑拆穿与心理博弈",
      soundscape:
        "低频电子工业嗡鸣、荧光灯电流微响、Trent Reznor 式冰冷极简脉冲配乐",
    },
    llmDirective:
      "【导演风格定向：大卫·芬奇】全程采用大卫·芬奇冷冽精密罪案美学：零晃动机械同步运镜、绝对水平居中构图；光影锁定低照度病态青绿与暗琥珀实用荧光阴影；表演极度克制冰冷、专注眼神与面部微抽动；台词理性锋利充满心理压迫。",
  },
  {
    id: "quentin_tarantino",
    category: "urban_action",
    name: "昆汀·塔伦蒂诺",
    englishName: "Quentin Tarantino",
    lane: "高反差黑色美学 · 强台词爆发张力",
    representativeWorks: "《低俗小说》《无耻混蛋》《杀死比尔》",
    bestForGenres: ["都市动作悬疑微短剧", "复仇爽剧", "黑色幽默犯罪"],
    accentColor: "#FACC15",
    signatureSummary:
      "35mm 粗颗粒胶片高对比暖黄/猩红美学，标志性极低角度仰拍与凌厉推镜，以漫不经心的强台词拉扯蓄力到极致后一秒引爆高能反杀。",
    cameraAngle:
      "昆汀标志性低角度英雄仰拍（Low-Angle / 后备箱视角）与强迫张力双人正反打对峙构图",
    lensSpec:
      "Panavision 35mm 变形宽银幕复古胶片镜头，粗粝胶片颗粒、强烈色彩反差与戏剧化前中后景调度",
    lightingSpec:
      "高反差35mm复古硬光：浓烈暖琥珀/芥末黄霓虹与深黑阴影强烈撞色，高饱和猩红细节视觉点睛",
    actingGuidance:
      "表面松弛带黑色幽默与玩世不恭的冷笑，话锋一转瞬间眼神凶狠爆发、极具挑衅压迫与戏剧化张力",
    fluxStylePrompt:
      "directed by Quentin Tarantino, Robert Richardson 35mm Panavision anamorphic film cinematography, iconic dramatic low-angle shot, high-contrast saturated warm mustard gold and crimson-black pulp palette, gritty vintage film grain, bold theatrical tension",
    wanMotionPrompt:
      "Quentin Tarantino taut lingering slow build-up suddenly snapping into crisp dramatic push-in or bold whip tracking, charismatic sharp micro-expressions shifting from wry smirk to lethal intensity, 35mm vintage cinema grit",
    preferredTransition: "smoothleft",
    worldContextTemplate: {
      defaultEraHint: "复古霓虹都市 / 公路酒馆、霓虹暗巷与高反差室内对峙场",
      atmosphere:
        "戏谑嚣张、剑拔弩张、笑谈之间随时拔枪掀桌的黑色暴力美学张力",
      visualStyle:
        "昆汀 35mm 复古粗颗粒胶片美学，标志性低角度仰拍、高对比暖黄猩红配色与凌厉调度",
      colorPalette: "复古暖黄 #EAB308、高饱和猩红 #DC2626、深黑与霓虹暖白",
      narrativeTone:
        "先以犀利有趣的强台词漫长蓄力，再在千钧一发之际凌厉爆发彻底反转",
      dialogueStyle:
        "极富个性与黑色幽默、绵里藏针、金句频出且极具挑衅和压迫节奏",
      soundscape:
        "利落脚步与道具重击拟音、突发静默留白、复古冲浪摇滚吉他与西部口哨",
    },
    llmDirective:
      "【导演风格定向：昆汀·塔伦蒂诺】全程采用昆汀黑色暴力美学：构图善用标志性低角度仰拍与强张力双人对峙；视觉保持 35mm 复古粗颗粒胶片与暖黄/猩红高反差色调；台词机锋犀利带黑色幽默，擅长平淡对话突转高能爆发。",
  },
  {
    id: "bong_joon_ho",
    category: "suspense_crime",
    name: "奉俊昊",
    englishName: "Bong Joon-ho",
    lane: "社会写实黑色讽刺 · 阶层空间隐喻",
    representativeWorks: "《寄生虫》《杀人回忆》《母亲》",
    bestForGenres: ["都市悬疑情感微短剧", "现实主义逆袭", "社会悬疑"],
    accentColor: "#22C55E",
    signatureSummary:
      "极度接地气的亚洲现实主义生活肌理，善用窗框、楼梯、门缝切割阶层空间隐喻，在写实生活感、荒诞喜剧与冷酷惊悚之间丝滑切换。",
    cameraAngle:
      "奉俊昊式精密纵向空间构图（善用楼梯高低差、窗框/门缝分割视觉层次与人物地位反差）",
    lensSpec:
      "ARRI Alexa 65 35mm/50mm 写实电影定焦，自然真实焦段透视，精准保留前中后景群像关系与生活细节",
    lightingSpec:
      "高度真实的亚洲当代生活实拍光：底层昏黄绿调荧光灯与上层通透冷暖自然天光形成鲜明阶层质感对比",
    actingGuidance:
      "极其鲜活克制的亚洲生活化写实表演，微表情藏着世故、尴尬、隐忍与瞬间爆发的荒诞张力，拒绝舞台腔",
    fluxStylePrompt:
      "directed by Bong Joon-ho, Hong Kyung-pyo cinematography, razor-sharp contemporary East Asian social realism, architectural vertical framing using doorways windows and staircases as class dividers, authentic everyday practical fluorescent and daylight contrast, raw unretouched textures, ARRI Alexa 65 film still",
    wanMotionPrompt:
      "Bong Joon-ho silky methodical lateral tracking or subtle push-in revealing hidden spatial tension, naturalistic nuanced human micro-expressions shifting seamlessly from dark irony to sudden dread, grounded 24fps realism",
    preferredTransition: "fade",
    worldContextTemplate: {
      defaultEraHint: "真实当代亚洲都市 / 老旧街巷、小旅馆、派出所与现代豪宅阶层对照",
      atmosphere:
        "充满市井烟火气却暗流涌动、在荒诞讽刺与锋利现实冲突间自由切换",
      visualStyle:
        "奉俊昊×洪坰杓当代写实电影美学，精密建筑门窗/阶梯空间构图、自然实拍光影与极强生活肌理",
      colorPalette: "生活荧光青绿 #16A34A、旧街暖黄 #CA8A04、自然冷白与暗灰",
      narrativeTone:
        "层层递进、于日常细节中埋下惊人伏笔，笑中带刺、冷酷精准的现实主义反转",
      dialogueStyle:
        "高度生活化、市井鲜活且充满潜台词与阶层讽刺张力，绝不端着",
      soundscape:
        "真实市井人声、老楼管道与雨声环境底噪、克制弦乐 pizzicato 制造悬疑节奏",
    },
    llmDirective:
      "【导演风格定向：奉俊昊】全程采用奉俊昊当代亚洲现实主义美学：极度贴近真实市井生活肌理与服装细节；善用楼梯、门框、玻璃形成上下/内外阶层构图隐喻；表演自然鲜活拒绝浮夸，台词充满生活锋芒与黑色讽刺。",
  },
  {
    id: "johnnie_to",
    category: "urban_action",
    name: "杜琪峰",
    englishName: "Johnnie To",
    lane: "银河映像冷峻宿命 · 硬派站位动作",
    representativeWorks: "《枪火》《黑社会》《暗战》《放·逐》",
    bestForGenres: ["都市动作悬疑微短剧", "黑帮警匪", "硬派动作"],
    accentColor: "#6366F1",
    signatureSummary:
      "港式银河映像巅峰风格：冷峻靛蓝夜色与硬朗顶光/强轮廓光，极具雕塑感的静止站位对峙与瞬间雷霆爆发，少言寡语却充满男性宿命与江湖压迫感。",
    cameraAngle:
      "杜琪峰银河映像式几何站位群像与凌厉低机位对峙构图，人物走位如棋子落盘般精准利落",
    lensSpec:
      "35mm 宽银幕硬朗电影定焦，高反差光影切割空间，极稳固定机位与突然爆发式横移跟拍交替",
    lightingSpec:
      "银河映像标志性硬朗顶光与午夜靛蓝冷调，暗巷侧逆强轮廓光勾勒人物剪影，深蓝黑与冷白/暗红高对比影调",
    actingGuidance:
      "极度冷酷克制、惜字如金，靠静止站位、微斜眼神、夹烟或抬手瞬间的果决气场压倒对手",
    fluxStylePrompt:
      "directed by Johnnie To, Milkyway Image Hong Kong neo-noir cinematography, stark overhead practical spotlight and midnight indigo blue night shadows, geometric ensemble blocking and dramatic silhouette rim light, gritty urban tension, 35mm theatrical film still",
    wanMotionPrompt:
      "Johnnie To razor-sharp poised stillness snapping into explosive decisive action, disciplined geometric camera pan or locked-off high-tension frame, crisp coat movement and steely unwavering gaze",
    preferredTransition: "fadeblack",
    worldContextTemplate: {
      defaultEraHint: "午夜霓虹港城都市 / 暗巷、天台、茶餐厅与冷峻警匪对峙场",
      atmosphere:
        "冷峻肃杀、宿命感拉满、静默蓄势一触即发的硬派江湖与警匪张力",
      visualStyle:
        "杜琪峰银河映像黑色电影美学，午夜靛蓝暗影、硬朗顶光轮廓与精准几何站位调度",
      colorPalette: "午夜靛蓝 #3730A3、冷硬钢白 #CBD5E1、炭黑暗影与警示暗红 #B91C1C",
      narrativeTone:
        "言简意赅、以站位和眼神完成力量交锋，静如磐石、动如雷霆的硬派爽感",
      dialogueStyle:
        "短促冷峻、不废话、自带江湖分寸感与千钧重量的宿命台词",
      soundscape:
        "午夜冷风、金属落锁与靴步回响、标志性口哨声与低沉吉他贝斯节拍",
    },
    llmDirective:
      "【导演风格定向：杜琪峰（银河映像）】全程采用银河映像硬派黑色电影美学：视觉锁定午夜靛蓝暗影+硬朗顶光/强轮廓光；构图讲究精准几何站位对峙；表演冷峻克制少废话，擅长静默蓄力后的瞬间爆发。",
  },

  // =========================================================================
  // 新增 11 位全赛道顶级大师导演
  // =========================================================================
  {
    id: "shunji_iwai",
    category: "romance_drama",
    name: "岩井俊二",
    englishName: "Shunji Iwai",
    lane: "青春纯爱 · 日系逆光透明感",
    representativeWorks: "《情书》《花与爱丽丝》《燕尾蝶》",
    bestForGenres: ["校园奇幻青春短剧", "纯爱甜宠", "青春成长"],
    accentColor: "#FDA4AF",
    signatureSummary:
      "筱田升式唯美高调过曝逆光摄影，白纱窗帘随风拂动、漫天飞雪或夏日午后空气感，捕捉青涩悸动、呼吸停顿与清澈透明的青春诗意。",
    cameraAngle:
      "岩井俊二式呼吸感贴身手持特写与逆光仰拍，借飘动白窗帘、书架缝隙或雪地留白营造梦幻轻盈感",
    lensSpec:
      "35mm/50mm 复古大光圈柔焦定焦，高光柔和溢出（Halation）与空气透明浅景深，发丝泛着金白光晕",
    lightingSpec:
      "高调通透自然逆光：过曝窗光与清澈天青冷调交融，柔和柔光板补面，清冷雪白、淡青蓝与樱粉暖肤色基调",
    actingGuidance:
      "青涩真诚、微风拂过发丝时的瞬间回眸、睫毛轻颤、欲言又止的害羞微笑与清澈眼波，绝不油腻做作",
    fluxStylePrompt:
      "directed by Shunji Iwai, Noboru Shinoda dreamy backlit cinematography, overexposed ethereal window sunlight, billowing white sheer curtains and drifting snow or dust motes, translucent pale cyan and pastel daylight palette, delicate nostalgic Japanese youth film still, 35mm soft halation",
    wanMotionPrompt:
      "Shunji Iwai airy floating handheld camera breathing gently with the subject, wind lifting hair and white curtains in slow poetic sunlight, sparkling translucent lens flare, tender lingering glance",
    preferredTransition: "fade",
    worldContextTemplate: {
      defaultEraHint: "清澈校园、海边小镇、图书馆与冬雪/初夏午后街道",
      atmosphere:
        "清澈透明、微风轻拂、带着青春悸动与淡淡怀旧余温的纯爱诗意氛围",
      visualStyle:
        "岩井俊二×筱田升日系高调逆光胶片美学，柔和过曝光晕、干净留白与透明空气感",
      colorPalette: "晴空淡青 #7DD3FC、透亮雪白 #F8FAFC、柔光浅粉 #FDA4AF 与暖米色",
      narrativeTone:
        "细腻轻盈、以微小日常细节与回眸瞬间直击心底，温柔而极具情绪后劲",
      dialogueStyle:
        "清澈真挚、带点青春笨拙与含蓄试探，留白处满是未说出口的心动",
      soundscape:
        "微风掠过树叶与窗帘沙沙声、单车铃铛、清澈极简钢琴独奏与大提琴轻弦",
    },
    llmDirective:
      "【导演风格定向：岩井俊二】全程采用岩井俊二纯爱逆光美学：强调高调过曝窗光、发丝金白轮廓光、飘动白窗帘与清澈透明色彩；表演捕捉青涩回眸与微风心动瞬间；台词清澈真挚、配乐以极简钢琴铺底。",
  },
  {
    id: "hirokazu_koreeda",
    category: "romance_drama",
    name: "是枝裕和",
    englishName: "Hirokazu Kore-eda",
    lane: "东方治愈 · 细腻家庭生活肌理",
    representativeWorks: "《海街日记》《小偷家族》《步履不停》",
    bestForGenres: ["都市温情治愈", "家庭伦理", "现实情感短剧"],
    accentColor: "#FB923C",
    signatureSummary:
      "润物无声的东亚生活美学：自然窗光洒落木质餐桌与老屋走廊，借吃饭、走路、晒衣等日常烟火细节层层蓄力，于最平淡处引爆令人破防的温柔泪点。",
    cameraAngle:
      "是枝裕和式平视低矮榻榻米/餐桌视平线构图，温润中景包容家人互动，静观而不打扰的纪实镜头距离",
    lensSpec:
      "ARRI 35mm/50mm 温润自然电影定焦，柔和焦外与真实生活空间层次，还原食物热气与织物肌理",
    lightingSpec:
      "全自然写实天光与室内暖木漫反射：清晨斜阳穿窗、黄昏暖橙室内灯火，温暖克制的低饱和胶片影调",
    actingGuidance:
      "极度自然松弛的日常化表演，情绪藏在盛饭、叠衣、低头抿茶与克制哽咽的细微停顿里，真实感拉满",
    fluxStylePrompt:
      "directed by Hirokazu Kore-eda, Yutaka Yamazaki naturalistic cinematography, warm afternoon sunlight streaming through wooden window onto lived-in home table, tender East Asian domestic realism, muted warm earth tones and soft leafy green, intimate authentic human expressions, 35mm film grain",
    wanMotionPrompt:
      "Hirokazu Kore-eda gentle unhurried observational camera movement, subtle natural breathing and everyday hand gestures, dappled sunlight shifting across wooden floor, quiet emotional warmth",
    preferredTransition: "dissolve",
    worldContextTemplate: {
      defaultEraHint: "海边老木屋、烟火气居民楼、社区小馆与绿荫坡道",
      atmosphere:
        "温暖松弛、充满人间烟火与四季流转气息，藏着温柔治愈与隐忍深情",
      visualStyle:
        "是枝裕和自然主义生活电影美学，柔和窗光、真实木质生活空间与极细腻皮肤/衣料质感",
      colorPalette: "暖木琥珀 #D97706、初夏叶绿 #4ADE80、柔和米白与淡暮蓝",
      narrativeTone:
        "以小见大、拒绝狗血嘶吼，通过日常细节与沉默对视释放直击人心的情感共鸣",
      dialogueStyle:
        "家常自然、看似闲聊却句句牵挂，平淡口吻里藏着最深的体谅与遗憾",
      soundscape:
        "厨房煎炒与碗筷轻碰、夏日蝉鸣与海风、温暖原声木吉他与轻柔手风琴",
    },
    llmDirective:
      "【导演风格定向：是枝裕和】全程采用是枝裕和东方生活治愈美学：以自然窗光、餐桌/走廊烟火细节承载人物情感；镜头温和平视克制；表演追求极度生活化松弛感，用细微停顿与日常动作引爆温柔共情。",
  },
  {
    id: "ang_lee",
    category: "romance_drama",
    name: "李安",
    englishName: "Ang Lee",
    lane: "东方隐忍欲念 · 民国权谋文戏巅峰",
    representativeWorks: "《色，戒》《卧虎藏龙》《饮食男女》",
    bestForGenres: ["民国豪门谍战短剧", "情感权谋", "古典东方文戏"],
    accentColor: "#B45309",
    signatureSummary:
      "华语电影隐忍情感与心理暗涌最高峰：精致考究的时代陈设与低饱和暗金翡翠光影，牌桌/车厢/竹海间看似风平浪静、实则步步杀机与情欲拉扯。",
    cameraAngle:
      "李安式精密心理正反打与深焦双人构图，善用牌桌、车窗、屏风与镜面映照人物表里不一的内心暗流",
    lensSpec:
      "35mm/50mm 经典胶片定焦，极细腻肤质与旗袍/呢绒织物解析力，克制推轨精准锁住眼神微澜",
    lightingSpec:
      "罗德里戈·普列托式古典油画布光：3000K 丝绸台灯暖金光影与深墨绿/暗青阴影交织，质感厚重典雅",
    actingGuidance:
      "极度细腻克制的眼神戏与呼吸张力：指尖轻颤、眼尾含光、克制礼貌的外壳下是压抑到极致的爱恨与警觉",
    fluxStylePrompt:
      "directed by Ang Lee, Rodrigo Prieto classical 35mm film cinematography, refined 1940s Shanghai / Eastern period interior, warm golden silk lamp light against deep jade-green chiaroscuro shadows, painterly restrained sensual tension, exquisite fabric and skin realism, theatrical film still",
    wanMotionPrompt:
      "Ang Lee poised graceful slow dolly push-in capturing unspoken psychological duel, subtle trembling fingers and intensely restrained eye contact, refined classical film rhythm and atmospheric stillness",
    preferredTransition: "dissolve",
    worldContextTemplate: {
      defaultEraHint: "民国上海滩公馆、烟雨牌局、古雅书斋与幽深庭院",
      atmosphere:
        "典雅克制、暗流汹涌、礼教分寸之下暗藏致命试探与炽热隐忍的情感张力",
      visualStyle:
        "李安古典油画级 35mm 电影美学，考究时代器物陈设、暖金台灯与深墨绿暗影层次",
      colorPalette: "古典暖金 #B45309、深墨翡翠 #065F46、檀木暗棕与象牙白",
      narrativeTone:
        "文戏如剑、张弛有度，在不动声色的礼貌寒暄中层层推高情感与生死危机",
      dialogueStyle:
        "含蓄得体却暗藏锋芒与试探，一句话三层意思，极具时代质感与心理深度",
      soundscape:
        "麻将/茶杯轻叩、留声机老唱片底噪、克制大提琴与低沉钢琴交织暗涌",
    },
    llmDirective:
      "【导演风格定向：李安】全程采用李安古典隐忍文戏美学：讲究精致时代陈设与暖金台灯/深墨绿油画光影；镜头稳重优雅聚焦眼神心理交锋；台词含蓄双关、情绪外冷内炽，擅长于静默处引爆情感惊雷。",
  },
  {
    id: "tsui_hark",
    category: "eastern_fantasy",
    name: "徐克",
    englishName: "Tsui Hark",
    lane: "妖冶奇幻武侠 · 凌厉仙侠奇观",
    representativeWorks: "《青蛇》《新龙门客栈》《狄仁杰之通天帝国》",
    bestForGenres: ["古风仙侠权谋短剧", "东方玄幻修仙", "奇幻武侠"],
    accentColor: "#EC4899",
    signatureSummary:
      "区别于张艺谋的庄严仪轨：徐克是妖冶浓烈、诡谲瑰丽、天马行空的东方奇幻宗师！高饱和青翠/绯红/幽紫雾光、凌厉快切与破风衣袂，仙气与江湖野气兼具。",
    cameraAngle:
      "徐克式极富侵略性的大仰拍/大俯拍斜角构图与贴地急推跟拍，制造御风破浪、奇诡莫测的仙侠视觉冲击",
    lensSpec:
      "18mm~28mm 夸张广角透视与长焦压缩凌厉切换，强化法器/兵刃贴近镜头的破屏立体感",
    lightingSpec:
      "浓艳奇幻东方色光：幽碧青雾、绯红纱灯与月白剑气逆光剧烈碰撞，潮湿烟雨中水汽流光四溢",
    actingGuidance:
      "眉眼带邪魅或侠气灵动，身法轻盈矫健、拂袖回眸极具戏剧妖娆与洒脱不羁的奇幻生命力",
    fluxStylePrompt:
      "directed by Tsui Hark, flamboyant Hong Kong wuxia fantasy cinema, lush emerald mist and crimson silk lantern lighting, dramatic Dutch low-angle framing, billowing diaphanous robes and swirling rain sparks, sensual mystical Eastern aesthetic, 35mm theatrical epic film still",
    wanMotionPrompt:
      "Tsui Hark kinetic sweeping camera swoop and razor-sharp martial arts motion, billowing crimson and jade silk fabrics whipping through glowing mist, dramatic wind and water physics, exhilarating wuxia fantasy pacing",
    preferredTransition: "smoothright",
    worldContextTemplate: {
      defaultEraHint: "烟雨诡谲江湖、大唐奇观夜市、云海仙宗与迷雾客栈",
      atmosphere:
        "妖冶瑰丽、风起云涌、兼具仙气飘逸与暗夜奇谋的极致东方奇幻张力",
      visualStyle:
        "徐克奇幻武侠美学，浓艳青红雾光撞色、夸张广角透视与漫天飞纱水汽奇观",
      colorPalette: "妖冶青碧 #14B8A6、霓裳绯红 #EC4899、玄夜幽紫 #7C3AED 与炽金",
      narrativeTone:
        "奇情诡谲、节奏凌厉飞扬、招式与反转均出人意料充满想象力",
      dialogueStyle:
        "潇洒不羁、带几分狂气与诗意讽刺，江湖气与仙侠意境兼备",
      soundscape:
        "疾风破空剑鸣、琵琶急扫与唢呐笛箫交错、雷雨波涛与奇幻灵力嗡鸣",
    },
    llmDirective:
      "【导演风格定向：徐克】全程采用徐克妖冶奇幻武侠美学：突破平庸写实，强调青碧雾光+绯红灯火浓艳撞色、大仰大俯凌厉机位、翻飞衣袂与水汽流光；节奏迅猛飞扬，人物潇洒带邪魅灵气，最契合仙侠/玄幻/武侠奇观。",
  },
  {
    id: "chad_stahelski",
    category: "urban_action",
    name: "查德·斯塔赫斯基",
    englishName: "Chad Stahelski",
    lane: "霓虹枪斗术 · 近身硬核动作爽剧",
    representativeWorks: "《疾速追杀 John Wick》系列",
    bestForGenres: ["都市动作悬疑微短剧", "保镖护卫爽剧", "现代杀手动作"],
    accentColor: "#818CF8",
    signatureSummary:
      "现代近身动作片世界天花板：标志性深蓝紫/电光青/绯红高饱和霓虹俱乐部光影，干净利落的全景宽画幅实拍连招，拳拳到肉零碎剪，顶级保镖/杀手动作爽感。",
    cameraAngle:
      "疾速追杀式稳定宽画幅中全景跟拍（完整交代肢体格斗空间与走位连招，绝不靠晃动糊弄动作戏）",
    lensSpec:
      "ARRI Alexa Mini LF 28mm/35mm 变形宽银幕电影镜头，霓虹横向拉丝光斑（Anamorphic Flare）与锐利湿润反光",
    lightingSpec:
      "标志性电光靛蓝、霓虹紫罗兰与炽烈品红双色硬光对撞，湿润大理石/雨地全镜面霓虹倒影，极黑暗部高反差",
    actingGuidance:
      "如上膛武器般冷冽专注、动作极度干脆高效，面对强敌面无波澜、呼吸沉稳，举手投足皆是顶级职业高手的致命压迫",
    fluxStylePrompt:
      "directed by Chad Stahelski, Dan Laustsen John Wick cinematography, sleek hyper-stylized electric blue violet and crimson neon club lighting, wet reflective obsidian floor, razor-sharp tailored dark suit, anamorphic lens flare, high-octane modern neo-noir action film still, 8k",
    wanMotionPrompt:
      "Chad Stahelski fluid uninterrupted Steadicam tracking shot following crisp close-quarters tactical action, lethal clean body mechanics and jacket movement, glowing neon reflections across rain-slicked surfaces, smooth theatrical 24fps clarity",
    preferredTransition: "cut",
    worldContextTemplate: {
      defaultEraHint: "霓虹奢华地下世界 / 酒店大堂、暗夜会所、暴雨街头与玻璃美术馆",
      atmosphere:
        "凌厉酷炫、肾上腺素飙升、霓虹光影与致命优雅并存的硬核动作爽感",
      visualStyle:
        "《疾速追杀》式电光霓虹动作美学，变形宽银幕拉丝光斑、镜面湿地反光与精准全景打斗构图",
      colorPalette: "电光靛紫 #6366F1、霓虹品红 #E11D48、冰冷青蓝 #06B6D4 与曜石黑",
      narrativeTone:
        "干脆利落、毫不拖泥带水，用行云流水的实力碾压制造顶级爽剧快感",
      dialogueStyle:
        "极简硬核、冷幽默带江湖契约规矩感，能动手绝不多废话",
      soundscape:
        "拳脚破风与金属上膛重击、低音合成器工业电子鼓点（Synthwave/Techno）卡点推进",
    },
    llmDirective:
      "【导演风格定向：查德·斯塔赫斯基（疾速追杀风格）】全程采用 John Wick 硬核霓虹动作美学：电光蓝紫与品红霓虹湿润反光；宽画幅稳健跟拍清晰展现近身动作与气场压制；台词极简酷炫、剪辑硬切卡点、充满保镖/高手碾压爽感。",
  },
  {
    id: "stephen_chow",
    category: "comedy_stylized",
    name: "周星驰",
    englishName: "Stephen Chow",
    lane: "无厘头喜剧 · 市井小人物热血逆袭",
    representativeWorks: "《功夫》《喜剧之王》《食神》《少林足球》",
    bestForGenres: ["喜剧逆袭爽剧", "都市市井轻喜剧", "功夫热血"],
    accentColor: "#FBBF24",
    signatureSummary:
      "华语喜剧与草根逆袭天花板：鲜活温暖的市井烟火色调，漫画式夸张反差构图与节奏停顿，先用一本正经的荒诞喜剧拉满笑点，再瞬间切换高燃逆袭或笑中带泪的赤子深情。",
    cameraAngle:
      "周星驰式漫画感夸张正反打、极速急推表情特写与市井群像低机位仰拍，自带强烈节奏反差与喜剧张力",
    lensSpec:
      "24mm 广角近距微畸变强化喜剧神态 + 85mm 深情逆光特写无缝切换，色彩饱满明快",
    lightingSpec:
      "温暖明快市井复古暖金与高饱和日常实用光，高燃逆袭时刻切为强烈英雄金光逆光剪影",
    actingGuidance:
      "一本正经地一本胡说、瞬间破功的反差微表情（挑眉/瞪眼/故作深沉），而在被轻视后的寂静瞬间眼神清澈倔强令人动容",
    fluxStylePrompt:
      "directed by Stephen Chow, vibrant Hong Kong nostalgic street-level cinema, warm golden sunlight and lively saturated retro urban textures, expressive comic timing framing with dramatic heroic low-angle contrast, authentic lively human charisma, 35mm theatrical film still",
    wanMotionPrompt:
      "Stephen Chow snappy comedic whip-zoom or crisp beat pause suddenly snapping into exuberant high-energy physical action, expressive deadpan-to-shocked facial timing, lively buoyant cinematic rhythm",
    preferredTransition: "smoothleft",
    worldContextTemplate: {
      defaultEraHint: "烟火气老街坊、市井茶餐厅、城寨小院与热闹街头擂台",
      atmosphere:
        "鲜活热辣、脑洞大开、笑点密集又藏着小人物不屈尊严的热血温情",
      visualStyle:
        "周星驰港式复古喜剧电影美学，饱满暖金市井色调、漫画式节奏构图与英雄逆光反转",
      colorPalette: "市井暖金 #F59E0B、招牌朱红 #EF4444、复古砖青 #0D9488 与晴空蓝",
      narrativeTone:
        "密集反差包袱 + 荒诞解构权威 + 绝境热血反转，笑中带泪极具感染力",
      dialogueStyle:
        "金句频出、一本正经的幽默反讽、接地气市井机智与猝不及防的深情暴击",
      soundscape:
        "夸张喜剧音效点缀、突然静音留白制造包袱、民乐唢呐与燃情交响英雄主题",
    },
    llmDirective:
      "【导演风格定向：周星驰】全程采用周星驰无厘头喜剧与小人物逆袭美学：画面饱满温暖充满市井烟火；构图善用急推反差与漫画式停顿；台词幽默犀利、反差包袱密集，同时在关键节点保留草根尊严与高燃反转的动人底色。",
  },
  {
    id: "wes_anderson",
    category: "comedy_stylized",
    name: "韦斯·安德森",
    englishName: "Wes Anderson",
    lane: "复古童话 · 强迫症中轴对称美学",
    representativeWorks: "《布达佩斯大饭店》《月升王国》《法兰西特派》",
    bestForGenres: ["风格化轻喜剧", "奇幻童话短剧", "复古文艺冒险"],
    accentColor: "#F472B6",
    signatureSummary:
      "全球影史辨识度最高的视觉强迫症大师：绝对 90° 中轴对称平面构图、马卡龙复古粉彩撞色、娃娃屋式精准横向平移运镜与冷面幽默（Deadpan）表演。",
    cameraAngle:
      "韦斯·安德森式绝对居中平面正视构图（One-Point Perspective）与垂直 90° 俯拍道具微距（Flat-Lay）",
    lensSpec:
      "35mm 复古变形宽银幕全深焦定焦，前中后景几何建筑与复古道具全部清晰如精致绘本",
    lightingSpec:
      "柔和均匀的绘本级复古柔和日光与精致平面布光，高辨识度樱花粉、薄荷绿、芥末黄与皇家紫马卡龙粉彩色板",
    actingGuidance:
      "标志性冷面幽默（Deadpan）：面对极度荒诞离奇的事件依然仪态板正、直视镜头、语速轻快工整地吐出犀利台词",
    fluxStylePrompt:
      "directed by Wes Anderson, Robert Yeoman cinematography, strict mathematical one-point central symmetry, curated pastel color palette of millennial pink mint green and mustard yellow, whimsical vintage diorama production design, crisp deep focus 35mm Kodak film still",
    wanMotionPrompt:
      "Wes Anderson precision horizontal whip-pan or lateral dollhouse tracking shot locked to geometric plane, deadpan poised character timing with crisp symmetrical blocking, charming storybook pacing",
    preferredTransition: "smoothright",
    worldContextTemplate: {
      defaultEraHint: "复古欧风旅馆、精致列车车厢、童话海岛小镇与奇趣收藏室",
      atmosphere:
        "精致古怪、童话般轻盈浪漫，带着淡淡怀旧忧伤与机智冷面幽默",
      visualStyle:
        "韦斯·安德森绝对中轴对称美学，马卡龙粉彩复古色板、精密平面几何构图与考究微缩道具质感",
      colorPalette: "马卡龙樱粉 #F472B6、薄荷绿 #34D399、复古芥末黄 #EAB308 与勃艮第红",
      narrativeTone:
        "章节式精致叙事、节奏轻快俏皮，以优雅荒诞消解现实烦恼",
      dialogueStyle:
        "礼貌工整、妙趣横生、带点古怪书卷气与一本正经的冷面反差感",
      soundscape:
        "复古巴拉莱卡琴、拨弦室内乐、清脆打字机与门铃声效卡点",
    },
    llmDirective:
      "【导演风格定向：韦斯·安德森】全程采用韦斯·安德森对称童话美学：画面必须严格中轴对称、配色锁定马卡龙粉/薄荷绿/芥末黄复古绘本色板；运镜采用平面横移与精确俯拍道具；表演保持优雅冷面幽默（Deadpan），台词工整俏皮。",
  },
  {
    id: "james_wan",
    category: "scifi_horror",
    name: "温子仁",
    englishName: "James Wan",
    lane: "暗黑恐怖 · 窒息级民俗/空间惊悚",
    representativeWorks: "《招魂》《潜伏》《电锯惊魂》《死寂》",
    bestForGenres: ["恐怖惊悚短剧", "中式民俗怪谈", "密室悬疑"],
    accentColor: "#9333EA",
    signatureSummary:
      "现代恐怖悬疑世界第一梯队：极其克制的慢速探屋长镜头与暗角大片负空间留白，用极低照度手电/烛光、渐弱环境音与突然死寂将恐惧拉到窒息顶点。",
    cameraAngle:
      "温子仁式缓慢穿墙/探角长镜头与偏置构图（故意将主角放于画幅一侧，另一侧大片漆黑走廊/门缝留给未知威胁）",
    lensSpec:
      "ARRI 24mm/32mm 广角深景深镜头，令背景阴影里若隐若现的轮廓细节隐约可辨，制造草木皆兵感",
    lightingSpec:
      "极低照度恐怖布光：冷幽青灰月光穿透窗格 + 摇曳手电/老旧暖黄壁灯孤立光斑，浓重吞噬级暗影",
    actingGuidance:
      "瞳孔放大、呼吸放轻急促、缓慢僵硬转头试探暗处，极度克制的惊恐颤栗感与突发惊愕爆发",
    fluxStylePrompt:
      "directed by James Wan, eerie gothic horror cinematography, ominous asymmetrical wide framing leaving vast dark hallway negative space, cold pale moonlight and flickering single warm practical lamp, heavy dread-filled shadows, atmospheric fog and chilling realism, 8k film still",
    wanMotionPrompt:
      "James Wan creeping suspenseful slow push-in or gliding hallway pan peering into deep shadows, subtle uncanny flicker in background darkness, tense trembling character breath, chilling atmospheric pacing",
    preferredTransition: "fadeblack",
    worldContextTemplate: {
      defaultEraHint: "阴森老宅、午夜废弃医院、老旧民俗村落与漆黑密闭走廊",
      atmosphere:
        "阴冷压抑、未知威胁藏于每处暗角与门缝之后的窒息级心理惊悚氛围",
      visualStyle:
        "温子仁古典恐怖美学，大片暗角负空间留白、冷月青灰与孤立暖光点光源高反差影调",
      colorPalette: "阴冷月青 #1E3A5F、死寂炭黑 #09090B、病态幽绿与孤灯暗黄 #A16207",
      narrativeTone:
        "先慢火煎熬制造绝对静默与疑神疑鬼，再以出其不意的视觉/声音反转击穿心理防线",
      dialogueStyle:
        "压低声线、短促紧绷、充满不安试探与诡异伏笔暗示",
      soundscape:
        "老木地板吱呀声、远处低沉敲门、突然抽空的绝对死寂与尖锐不协和弦乐滑音",
    },
    llmDirective:
      "【导演风格定向：温子仁】全程采用温子仁经典恐怖惊悚美学：构图善用偏置留白把大片黑暗走廊/门缝留在画面中制造未知压迫；光影锁定冷青月光+孤立手电/壁灯；节奏强调慢速蓄力、突发死寂与反转惊悚（保持合规无血腥猎奇）。",
  },
  {
    id: "guillermo_del_toro",
    category: "scifi_horror",
    name: "吉尔莫·德尔·托罗",
    englishName: "Guillermo del Toro",
    lane: "暗黑哥特童话 · 华丽奇幻怪诞",
    representativeWorks: "《潘神的迷宫》《水形物语》《猩红山峰》",
    bestForGenres: ["西幻暗黑童话", "奇幻悬疑", "哥特浪漫短剧"],
    accentColor: "#14B8A6",
    signatureSummary:
      "暗黑童话与哥特奇幻大师：深邃翡翠水绿与暖金烛光交织的华丽油画质感，雨夜古堡、发条秘境与残酷又深情的异界浪漫，如翻开一本精装暗黑绘本。",
    cameraAngle:
      "德尔·托罗式华丽哥特拱门纵深构图与丝滑游走升降跟拍，以精雕细琢的古物前景框住奇幻世界",
    lensSpec:
      "35mm 变形电影定焦，高质感油画色彩饱和度、潮湿反光石壁与浮尘体积光束",
    lightingSpec:
      "标志性深翡翠青绿（Teal）阴影与3000K摇曳古堡暖琥珀烛火/壁炉光华丽对撞，巴洛克油画级明暗层次",
    actingGuidance:
      "眼神藏着对未知世界的好奇、脆弱与孤勇，动作带童话仪式感与深情凝视，残酷境遇中闪烁浪漫微光",
    fluxStylePrompt:
      "directed by Guillermo del Toro, Dan Laustsen lush gothic dark-fantasy cinematography, sumptuous deep emerald-teal shadows clashing with glowing amber candlelight, ornate rain-drenched Victorian architecture, floating dust motes and painterly fairy-tale texture, 8k theatrical film still",
    wanMotionPrompt:
      "Guillermo del Toro sumptuous fluid floating camera glide weaving through ornate arches and glowing mist, flickering warm candlelight dancing over wet stone and velvet, lyrical dark fairy-tale wonder",
    preferredTransition: "dissolve",
    worldContextTemplate: {
      defaultEraHint: "雨夜哥特古堡、潮湿神秘地下秘境、复古实验室与幽暗迷宫",
      atmosphere:
        "神秘瑰丽、华丽幽暗、在残酷现实与奇幻童话间流淌着深沉浪漫与敬畏",
      visualStyle:
        "德尔·托罗哥特暗黑童话美学，翡翠青绿阴影×琥珀烛火油画质感与繁复精致古物陈设",
      colorPalette: "深海翡翠青 #0D9488、古堡烛火琥珀 #D97706、丝绒暗红 #881337 与午夜黑",
      narrativeTone:
        "寓言式暗黑童话结构，温柔与残酷并存、奇幻意象与真挚情感共振",
      dialogueStyle:
        "充满寓言诗意与神秘仪式感，冷冽中透出温柔悲悯与浪漫执念",
      soundscape:
        "八音盒空灵摇篮曲、雨打彩绘玻璃、古老钟表发条声与华丽弦乐圆舞曲",
    },
    llmDirective:
      "【导演风格定向：吉尔莫·德尔·托罗】全程采用德尔·托罗哥特暗黑童话美学：深翡翠青绿阴影与暖金烛火油画撞色；构图繁复精致带拱门/古物前景层次；氛围神秘深情，融合暗黑寓言与浪漫奇幻诗意。",
  },
  {
    id: "makoto_shinkai",
    category: "anime_comic",
    name: "新海诚",
    englishName: "Makoto Shinkai",
    lane: "极致光影漫剧 · 现代青春奇幻动画",
    representativeWorks: "《你的名字。》《天气之子》《铃芽之旅》",
    bestForGenres: ["二次元漫剧", "青春奇幻动画", "高燃都市动漫"],
    accentColor: "#06B6D4",
    signatureSummary:
      "现代二次元动画光影天花板：超高精度手绘云海晚霞、流星划破紫粉黄昏（逢魔时刻）、雨滴折射彩虹光斑与通透丁达尔光线，完美适配高颜值现代漫剧。",
    cameraAngle:
      "新海诚式超广角天空仰拍（天空占画幅 2/3）与极具纵深感的电车/坡道/天台高速跟拍构图",
    lensSpec:
      "2D 剧场版动画电影光学模拟：极致光晕（Bloom）、炫目镜头眩光（Lens Flare）与细腻景深粒子反光",
    lightingSpec:
      "标志性高饱和「逢魔时刻」紫粉晚霞×澄澈钴蓝晴空，耀眼丁达尔圣光穿透积雨云，水面与玻璃霓虹璀璨折射",
    actingGuidance:
      "极具动漫电影感染力的情绪张力：迎风奔跑、眼眶泛起高光泪珠、伸手触碰天空或彼此指尖的宿命定格",
    fluxStylePrompt:
      "directed by Makoto Shinkai, CoMix Wave Films theatrical 2D anime masterpiece, breathtaking hyper-detailed cumulus clouds and twilight purple-gold magic hour sky, dazzling Tyndall sunbeams and crystalline rain reflections, luminous lens flare, vibrant clean anime character art",
    wanMotionPrompt:
      "Makoto Shinkai sweeping soaring anime camera pan across glowing clouds and rushing wind, sparkling rain droplets and fluttering hair catching golden twilight light, exhilarating emotional crescendo",
    preferredTransition: "fade",
    worldContextTemplate: {
      defaultEraHint: "现代繁华都市天台、海滨电车站、黄昏山坡与奇幻星空云海",
      atmosphere:
        "璀璨浪漫、浩瀚壮丽、时间与距离交错下的极致青春宿命感与震撼光影",
      visualStyle:
        "新海诚剧场版 2D 极致光影漫剧美学，超高精天空云层、逢魔时刻紫金晚霞与炫目丁达尔光线",
      colorPalette: "澄澈钴蓝 #0284C7、黄昏霓粉 #EC4899、圣光鎏金 #F59E0B 与星夜深紫",
      narrativeTone:
        "宿命羁绊与奇迹交织，日常微光铺垫后在云海与星光下迎来情绪大爆发",
      dialogueStyle:
        "直击心灵的青春独白与宿命呼喊，清澈热烈、充满遗憾与奔赴的勇气",
      soundscape:
        "电车鸣笛与蝉鸣雨滴、清透钢琴琶音渐入高燃日系摇滚弦乐副歌",
    },
    llmDirective:
      "【导演风格定向：新海诚（现代漫剧）】全程采用新海诚剧场版 2D 动画光影美学：画面采用高精二次元动漫风格，大面积展现壮丽云海/黄昏晚霞/星轨与耀眼丁达尔光晕；构图充满天空留白与奔赴动势；台词深情热烈具青春宿命感。",
  },
  {
    id: "hayao_miyazaki",
    category: "anime_comic",
    name: "宫崎骏",
    englishName: "Hayao Miyazaki",
    lane: "吉卜力手绘诗意 · 奇幻冒险治愈漫剧",
    representativeWorks: "《千与千寻》《哈尔的移动城堡》《幽灵公主》",
    bestForGenres: ["治愈奇幻漫剧", "冒险动画", "东方童话漫剧"],
    accentColor: "#10B981",
    signatureSummary:
      "吉卜力手绘动画永恒标杆：温暖饱满的水彩厚涂笔触、生机勃勃的翠绿草海与蓬松云团、充满想象力的奇幻建筑与蒸汽机械，传递纯粹勇敢与自然治愈力量。",
    cameraAngle:
      "宫崎骏式辽阔航拍俯瞰与温暖平视冒险构图，画面充满丰富可爱的环境小生物与呼吸感自然景致",
    lensSpec:
      "经典吉卜力手绘 2D 赛璐璐与水彩水粉背景质感，温润笔触、柔和自然空气透视，绝无廉价 3D 塑料感",
    lightingSpec:
      "阳光明媚的自然田园暖光与神秘汤屋/夜空暖灯笼光晕，高舒适度翠绿、蔚蓝、暖橙与奶油白配色",
    actingGuidance:
      "灵动真挚、充满生命力的细腻肢体动画感：迎风张开双臂、惊喜睁大的清澈眼眸、发丝与衣角随风欢快飘扬",
    fluxStylePrompt:
      "directed by Hayao Miyazaki, Studio Ghibli hand-painted gouache watercolor anime masterpiece, lush emerald rolling meadows and towering fluffy summer clouds, whimsical handcrafted fantasy architecture, warm sunlit nostalgic charm, expressive cel animation artwork",
    wanMotionPrompt:
      "Hayao Miyazaki joyful lyrical hand-animated camera glide over billowing grass waves and drifting clouds, expressive hair and scarf fluttering in warm breeze, magical floating embers, timeless Studio Ghibli wonder",
    preferredTransition: "dissolve",
    worldContextTemplate: {
      defaultEraHint: "海天一线奇幻小镇、云端城堡、绿野山谷与神秘汤屋异世界",
      atmosphere:
        "温暖治愈、生机勃勃、满载童年想象力与勇敢前行的东方奇幻冒险气息",
      visualStyle:
        "宫崎骏×吉卜力手绘水彩动画美学，温润水粉厚涂自然风光、精致奇幻机械建筑与灵动赛璐璐人物",
      colorPalette: "吉卜力翠绿 #10B981、夏日晴蓝 #38BDF8、暖灯琥珀 #F59E0B 与奶油白",
      narrativeTone:
        "纯真而富有深度的成长冒险，在奇幻试炼中学会爱、勇气与守护自然",
      dialogueStyle:
        "质朴温暖、清澈坚定，充满童心奇思与治愈人心的真诚力量",
      soundscape:
        "草海风声、木船水浪与蒸汽轻鸣、久石让式恢弘温柔的钢琴与管弦交响",
    },
    llmDirective:
      "【导演风格定向：宫崎骏（吉卜力漫剧）】全程采用吉卜力手绘水彩奇幻动画美学：温暖手绘笔触、翠绿草海、蓬松云朵与富想象力的奇幻世界观；人物灵动真诚充满生命力；配乐强调久石让式温暖钢琴与管弦韵律。",
  },

  // =========================================================================
  // 新增 4 位乡村文艺大师导演（乡土诗意 · 县城纪实 · 迷幻山城 · 黄土田野）
  // =========================================================================
  {
    id: "hou_hsiao_hsien",
    category: "rural_arthouse",
    name: "侯孝贤",
    englishName: "Hou Hsiao-hsien",
    lane: "东亚山村田野 · 静谧怀旧长镜头",
    representativeWorks: "《恋恋风尘》《童年往事》《悲情城市》",
    bestForGenres: ["乡村文艺短片", "年代青春成长", "家族岁月记忆"],
    accentColor: "#84CC16",
    signatureSummary:
      "东亚乡土文艺宗师：克制沉静的固定远景长镜头、穿堂门窗画中画构图，山村铁道、稻田蝉鸣、木屋穿堂风与昏黄钨丝灯火，将岁月流逝拍成一首温柔隽永的散文诗。",
    cameraAngle:
      "侯孝贤式静观固定长镜头与景深远景构图，常隔着木屋门框、走廊立柱或远山稻田安静凝望人物日常",
    lensSpec:
      "李屏宾式 35mm 复古胶片中长焦定焦，温润柔和自然空气感，深景深呈现山村屋舍与远山云雾层次",
    lightingSpec:
      "纯自然山村天光与老屋微弱暖黄钨丝灯泡：阴晴薄雾下的青翠稻田、黄昏灶台炊烟与柔和暗部胶片韵味",
    actingGuidance:
      "极度松弛质朴的非职业演员般自然状态，不刻意煽情，在静坐纳凉、等火车、默默吃饭与远眺山谷中流露悠长乡愁",
    fluxStylePrompt:
      "directed by Hou Hsiao-hsien, Mark Lee Ping-bing poetic 35mm film cinematography, tranquil East Asian rural mountain village and misty rice paddies, contemplative static long-shot framing through weathered wooden doorway, soft natural overcast daylight and warm tungsten porch bulb, timeless nostalgic realism",
    wanMotionPrompt:
      "Hou Hsiao-hsien serene locked-off or imperceptibly slow drifting long take, gentle summer breeze rippling rice fields and hanging laundry, distant train rolling past misty green hills, quiet meditative passing of time",
    preferredTransition: "dissolve",
    worldContextTemplate: {
      defaultEraHint: "青翠山村铁道、木瓦老屋院落、稻田乡间小路与老镇车站",
      atmosphere:
        "静谧温润、蝉鸣悠长、带着岁月沉淀与淡淡乡愁的东亚田园诗意",
      visualStyle:
        "侯孝贤×李屏宾东亚乡村文艺胶片美学，固定远景长镜头、木屋门框层次与自然山野天光",
      colorPalette: "山野稻青 #65A30D、老木暖褐 #92400E、薄雾天青 #94A3B8 与灶火暖黄",
      narrativeTone:
        "散文诗般从容克制，不追逐狗血冲突，以静观日常与岁月变迁直击人心深处的怀旧共鸣",
      dialogueStyle:
        "朴实家常、语速平缓带乡音质感，留白极多、言有尽而意无穷",
      soundscape:
        "夏日蝉鸣蛙声、远方山谷火车汽笛、木屋穿堂风声与极简清淡的吉他单音",
    },
    llmDirective:
      "【导演风格定向：侯孝贤（乡村文艺）】全程采用侯孝贤×李屏宾静谧乡土诗意美学：多用固定远景静观与老屋门框构图；呈现山村铁道、稻田、薄雾与暖黄门灯的自然光影；表演极度质朴克制、台词家常留白，营造悠长岁月感与乡愁。",
  },
  {
    id: "jia_zhangke",
    category: "rural_arthouse",
    name: "贾樟柯",
    englishName: "Jia Zhangke",
    lane: "中国县城乡土 · 时代纪实烟火气",
    representativeWorks: "《三峡好人》《山河故人》《小武》《站台》",
    bestForGenres: ["乡村县城年代剧", "现实主义草根逆袭", "时代众生相"],
    accentColor: "#A3A3A3",
    signatureSummary:
      "中国县城与乡土纪实电影标杆：余力为式真实灰调自然天光、老县城红砖街巷/渡口/长途车站与烟火众生相，宽画幅平视慢摇长镜头记录时代洪流下普通人的倔强与苍凉。",
    cameraAngle:
      "贾樟柯式平视纪实宽画幅构图与 180° 缓慢水平摇镜，将小人物置身于真实的乡镇集市、砖瓦老街与江畔渡口之中",
    lensSpec:
      "35mm 纪实写实电影定焦，自然全深焦不刻意虚化背景，让身后的乡镇标语、电线杆与行人构成真实时代纹理",
    lightingSpec:
      "零修饰的中国乡镇自然阴天灰调天光、老旧白炽灯与街头红蓝廉价霓虹招牌，真实粗粝的泥土与尘埃质感",
    actingGuidance:
      "极度真实接地气的中国县城/乡村普通人神态——憨厚、局促、倔强、蹲在街角抽烟或提着编织袋默默赶路，拒绝任何精致偶像包袱",
    fluxStylePrompt:
      "directed by Jia Zhangke, Yu Lik-wai gritty Chinese rural county-town realism cinematography, authentic overcast natural daylight, weathered brick streets county bus station and misty Yangtze river ferry, candid unretouched working-class textures, desaturated slate grey ochre and faded red signage, 35mm documentary film still",
    wanMotionPrompt:
      "Jia Zhangke patient horizontal slow pan across bustling authentic Chinese small-town street, naturalistic unhurried everyday movement, drifting coal smoke and passing motorbikes, raw poignant social realism",
    preferredTransition: "fade",
    worldContextTemplate: {
      defaultEraHint: "中国北方/江畔老县城、乡镇集市、红砖院落、渡口与长途汽车站",
      atmosphere:
        "粗粝真实、烟火扑面、时代变迁之下既苍凉又充满生命韧性的乡土纪实感",
      visualStyle:
        "贾樟柯县城乡土纪实美学，自然灰调天光、全深焦真实市井环境纹理与克制水平慢摇长镜头",
      colorPalette: "县城灰青 #64748B、红砖旧赭 #9A3412、褪色蓝绿与昏黄白炽灯",
      narrativeTone:
        "冷静克制却饱含悲悯，在普通人奔波、重逢与告别中折射时代浪潮与草根尊严",
      dialogueStyle:
        "极度贴近真实乡镇口语，直白实在、偶尔冒出几句令人心酸又会心一笑的生活金句",
      soundscape:
        "乡镇大喇叭、摩托车与绿皮火车轰鸣、街头麻将声与画外飘来的怀旧港台流行老歌",
    },
    llmDirective:
      "【导演风格定向：贾樟柯（县城乡土纪实）】全程采用贾樟柯中国乡镇/县城现实主义美学：严禁悬浮网红滤镜，真实呈现红砖街巷、集市、渡口、粗粝灰调自然天光与朴实穿着；采用平视深焦与慢摇长镜头，台词地道实在充满时代烟火气。",
  },
  {
    id: "bi_gan",
    category: "rural_arthouse",
    name: "毕赣",
    englishName: "Bi Gan",
    lane: "潮湿山城雾雨 · 迷幻乡土诗意梦境",
    representativeWorks: "《路边野餐》《地球最后的夜晚》",
    bestForGenres: ["南方乡村文艺", "诗意悬疑文艺", "怀旧梦境短片"],
    accentColor: "#2DD4BF",
    signatureSummary:
      "独树一帜的中国南方迷幻乡土诗人：黔东南潮湿山雾、青苔滴水石阶、绿皮火车隧道、废旧舞厅霓虹与如梦似幻的漂移长镜头，将乡野记忆与诗意独白融为一体。",
    cameraAngle:
      "毕赣式如梦漂移跟随长镜头与潮湿镜面/水洼倒影构图，穿梭于狭窄山城石梯、老旧理发店与雾气弥漫的江岸",
    lensSpec:
      "28mm/35mm 复古大光圈镜头，潮湿水汽漫射出迷离柔润的霓虹光晕与深邃绿蓝暗部层次",
    lightingSpec:
      "潮湿山城雨夜青绿荧光、暗红/幽紫老舞厅霓虹与山间白雾漫射天光交错，湿润青苔与滴水反光迷幻动人",
    actingGuidance:
      "略带倦意与梦游般的诗意松弛感，低声念白、微微仰头看雨、在烟雾与山风中流露对过往记忆的执着追寻",
    fluxStylePrompt:
      "directed by Bi Gan, Kaili Blues dreamy subtropical rural Guizhou cinema, damp moss-covered mountain town alleys in misty rain, emerald fluorescent tube and faded crimson neon reflections on wet cobblestones, poetic surreal melancholic atmosphere, lush 35mm humid film grain",
    wanMotionPrompt:
      "Bi Gan hypnotic floating continuous tracking shot drifting through misty mountain alleyways and rain-slicked staircases, swirling valley fog and shimmering neon puddles, dreamy poetic memory rhythm",
    preferredTransition: "dissolve",
    worldContextTemplate: {
      defaultEraHint: "黔东南雾雨山城、青苔老屋、绿皮火车隧道、吊脚楼与雨夜江畔",
      atmosphere:
        "潮湿迷离、雾气氤氲、记忆与梦境在南方山村雨夜里缓缓重叠的诗意文艺感",
      visualStyle:
        "毕赣潮湿乡土迷幻美学，青苔湿石板、山间白雾、老旧霓虹倒影与梦境漂移长镜头",
      colorPalette: "青苔墨绿 #0F766E、山雾青灰 #64748B、霓虹暗红 #BE123C 与微湿暖黄",
      narrativeTone:
        "打破线性时间、以记忆碎片、旧物件与诗意画外音编织令人沉醉的乡土梦境",
      dialogueStyle:
        "克制缓慢、带南方方言韵律与现代诗意象，像在雨夜炉火旁低声讲述旧梦",
      soundscape:
        "山涧细雨滴答、绿皮火车穿隧回响、老旧磁带卡带声与迷幻悠远的民谣吉他",
    },
    llmDirective:
      "【导演风格定向：毕赣（迷幻山城乡村文艺）】全程采用毕赣南方潮湿乡土诗意美学：融入山雾、青苔石阶、老屋雨滴、旧荧光与霓虹倒影；镜头强调如梦漂移跟随感；台词富有诗意独白与记忆意象，氛围潮湿迷离动人。",
  },
  {
    id: "li_ruijun",
    category: "rural_arthouse",
    name: "李睿珺",
    englishName: "Li Ruijun",
    lane: "西北黄土田野 · 四季农耕质朴深情",
    representativeWorks: "《隐入尘烟》《家在水草丰茂的地方》",
    bestForGenres: ["北方乡村文艺", "乡土治愈深情", "田野人物志"],
    accentColor: "#D97706",
    signatureSummary:
      "中国西北田野最动人的诗意凝视：广袤金黄麦田与戈壁落日逆光、土坯老屋窗格透入的柔和光柱、四季播种筑墙的静谧劳作，于极简质朴中绽放出震撼心灵的土地深情。",
    cameraAngle:
      "李睿珺式开阔地平线大远景（大地占画幅三分之二、人物如禾苗般扎根泥土）与安静工整的土屋窗框中近景",
    lensSpec:
      "ARRI 35mm/50mm 自然清透电影定焦，高动态范围精准留住黄土尘埃、逆光麦芒、粗糙手掌纹理与沧桑面庞",
    lightingSpec:
      "纯粹壮美的西北自然四时光影：清晨微凉淡蓝天光、正午通透日光与黄昏 3200K 融金落日大逆光，温暖厚重如古典油画",
    actingGuidance:
      "极度质朴笨拙却真诚到令人落泪的克制情感：微红的粗糙面颊、低头腼腆浅笑、默默递过热水或一同在黄昏田埂并肩走过的深厚相依",
    fluxStylePrompt:
      "directed by Li Ruijun, Return to Dust poetic northwest Chinese rural cinema, vast golden wheat fields and earthen adobe courtyard bathed in glowing amber sunset backlight, gentle dust particles in warm window sunbeams, dignified unretouched farmers and weathered textures, painterly 35mm naturalism",
    wanMotionPrompt:
      "Li Ruijun tranquil grounded static frame or unhurried gentle lateral glide across golden swaying wheat fields at dusk, sunlit dust motes floating inside quiet adobe room, tender understated human warmth and seasonal rhythm",
    preferredTransition: "fade",
    worldContextTemplate: {
      defaultEraHint: "西北广袤黄土田野、金色麦浪、土坯小院、乡间土路与落日地平线",
      atmosphere:
        "苍茫辽阔、宁静厚重、泥土与麦香中流淌着最质朴坚韧的人间深情",
      visualStyle:
        "李睿珺西北田野自然主义美学，低地平线广袤构图、融金落日大逆光与土坯屋格自然光柱",
      colorPalette: "黄土麦金 #D97706、落日暖赭 #B45309、西北晴蓝 #38BDF8 与泥土深棕",
      narrativeTone:
        "以四季农事流转映照命运悲欢，克制克俭、不嘶吼不卖惨却拥有直抵灵魂的温柔力量",
      dialogueStyle:
        "朴素厚道、如土地般沉静实在，带着农人对庄稼、天气与相伴之人的深切体恤",
      soundscape:
        "旷野风吹麦浪、泥砖夯土与脚步沙沙声、远处驴铃鸟鸣与极简苍凉的大提琴/笛音",
    },
    llmDirective:
      "【导演风格定向：李睿珺（西北田野乡村文艺）】全程采用李睿珺《隐入尘烟》式西北乡土自然主义美学：开阔麦田与黄土地平线构图、融金落日逆光与土坯屋窗格光束；人物质朴真诚、细节刻画双手与四季农耕，以克制安静传递直击心灵的深情。",
  },
];

export function getDirectorPreset(
  directorStyleId?: string | null
): DirectorStylePreset | undefined {
  if (!directorStyleId) return undefined;
  return DIRECTOR_STYLE_PRESETS.find((d) => d.id === directorStyleId);
}

/**
 * Merges a selected director style into an existing WorldContextBible,
 * preserving project-specific era when present while locking visual/lighting/narrative direction.
 */
export function mergeWorldContextWithDirector(
  existing: WorldContextBible | null | undefined,
  director: DirectorStylePreset
): WorldContextBible {
  return {
    era: existing?.era?.trim() || director.worldContextTemplate.defaultEraHint,
    atmosphere: director.worldContextTemplate.atmosphere,
    visualStyle: director.worldContextTemplate.visualStyle,
    colorPalette: director.worldContextTemplate.colorPalette,
    narrativeTone: director.worldContextTemplate.narrativeTone,
    dialogueStyle: director.worldContextTemplate.dialogueStyle,
    soundscape: director.worldContextTemplate.soundscape,
    directorStyleId: director.id,
    directorStyleName: `${director.name} · ${director.lane}`,
  };
}
