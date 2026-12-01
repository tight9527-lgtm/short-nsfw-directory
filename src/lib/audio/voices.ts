export interface CharacterVoiceOption {
  id: string;
  label: string;
  gender: "male" | "female" | "auto";
  timbre: string;
  nativeAccent: "mandarin" | "sichuan" | "beijing" | "english" | "japanese" | "korean";
}

export type CharacterAccentId =
  | "auto"
  | "mandarin"
  | "sichuan"
  | "beijing"
  | "northeast"
  | "cantonese"
  | "shanghai"
  | "northwest"
  | "southwest"
  | "taiwan";

export interface CharacterAccentOption {
  id: CharacterAccentId;
  label: string;
  instructPrefix: string;
}

export const CHARACTER_ACCENT_OPTIONS: CharacterAccentOption[] = [
  { id: "auto", label: "口音：按剧本自动（默认标准普通话）", instructPrefix: "" },
  { id: "mandarin", label: "口音：标准普通话（无方言）", instructPrefix: "标准普通话，吐字纯正，无任何方言口音" },
  { id: "sichuan", label: "口音：四川/重庆口音（川渝方言）", instructPrefix: "带有自然地道四川口音的川普" },
  { id: "beijing", label: "口音：北京口音（京片子）", instructPrefix: "带有地道北京胡同京片子口音" },
  { id: "northeast", label: "口音：东北口音（东北腔）", instructPrefix: "带有爽朗地道东北口音" },
  { id: "cantonese", label: "口音：广东/香港口音（港普/粤腔）", instructPrefix: "带有自然港普粤语口音" },
  { id: "shanghai", label: "口音：上海口音（沪普）", instructPrefix: "带有细腻上海沪普口音" },
  { id: "northwest", label: "口音：陕西/西北口音", instructPrefix: "带有厚重朴实西北陕西口音" },
  { id: "southwest", label: "口音：云贵湘西南口音", instructPrefix: "带有自然西南乡土口音" },
  { id: "taiwan", label: "口音：台湾腔/闽南口音", instructPrefix: "带有柔和自然台湾腔普通话" },
];

export const CHARACTER_VOICE_OPTIONS: CharacterVoiceOption[] = [
  { id: "Uncle_fu", label: "Uncle_fu · 标准普通话男声（沉稳磁性）", gender: "male", timbre: "沉稳男主/硬汉/总裁/旁白", nativeAccent: "mandarin" },
  { id: "Vivian", label: "Vivian · 标准普通话女声（清冷高级）", gender: "female", timbre: "高冷女主/豪门千金", nativeAccent: "mandarin" },
  { id: "Serena", label: "Serena · 标准普通话女声（温润细腻）", gender: "female", timbre: "温柔女主/家庭情感", nativeAccent: "mandarin" },
  { id: "Eric", label: "Eric · 四川/成都口音男声（川味角色专用）", gender: "male", timbre: "川渝角色/市井方言", nativeAccent: "sichuan" },
  { id: "Dylan", label: "Dylan · 北京口音男声（京味角色专用）", gender: "male", timbre: "京味胡同/年代剧男声", nativeAccent: "beijing" },
  { id: "Ryan", label: "Ryan · 青年男声（英文底·中英双语）", gender: "male", timbre: "海归青年/美式角色", nativeAccent: "english" },
  { id: "Aiden", label: "Aiden · 清朗少年男声（英文底）", gender: "male", timbre: "清爽少年/英文台词", nativeAccent: "english" },
  { id: "Sohee", label: "Sohee · 清澈少女女声（韩文底）", gender: "female", timbre: "漫剧少女/韩系角色", nativeAccent: "korean" },
  { id: "Ono_anna", label: "Ono_anna · 柔美文艺女声（日文底）", gender: "female", timbre: "日系文艺/清柔角色", nativeAccent: "japanese" },
];

export type ResolvedAccentId = Exclude<CharacterAccentId, "auto">;

const ACCENT_PATTERNS: Array<{
  id: Exclude<ResolvedAccentId, "mandarin">;
  /** Explicit accent/speaking pattern (must explicitly indicate spoken accent/dialect, NOT mere birthplace) */
  explicitSpeakingRegex: RegExp;
  /** Origin/place keyword used when combined with generic speaking-accent cue ("带地方口音/带乡音/操着一口家乡话") */
  originRegex: RegExp;
}> = [
  {
    id: "sichuan",
    explicitSpeakingRegex:
      /(?:四川口音|四川话|川渝口音|川渝方言|川味口音|川味儿|川普|成都口音|成都话|重庆口音|重庆话|巴蜀方言|满口川话|一口川音)/,
    originRegex: /(?:四川|成都|重庆|川渝|巴蜀)/,
  },
  {
    id: "beijing",
    explicitSpeakingRegex:
      /(?:北京口音|北京话|京片子|一口京腔|京味儿|京腔京韵|浓重儿化音)/,
    originRegex: /(?:北京|胡同|老北京|京城)/,
  },
  {
    id: "northeast",
    explicitSpeakingRegex:
      /(?:东北口音|东北话|东北腔|满口大碴子味|沈阳口音|哈尔滨口音|辽吉黑方言)/,
    originRegex: /(?:东北|沈阳|哈尔滨|长春|辽宁|吉林|黑龙江)/,
  },
  {
    id: "cantonese",
    explicitSpeakingRegex:
      /(?:粤语口音|广东口音|广普|港普|粤腔|香港口音|一口粤语|白话口音)/,
    originRegex: /(?:广东|香港|广州|深圳|岭南|粤)/,
  },
  {
    id: "shanghai",
    explicitSpeakingRegex: /(?:上海口音|上海话|沪普|吴侬软语|苏沪口音)/,
    originRegex: /(?:上海|苏州|沪上)/,
  },
  {
    id: "northwest",
    explicitSpeakingRegex:
      /(?:陕西口音|陕西话|陕西方言|西北口音|关中方言|陕北口音|甘肃口音|兰银官话)/,
    originRegex: /(?:陕西|西安|陕北|甘肃|西北|黄土高原)/,
  },
  {
    id: "southwest",
    explicitSpeakingRegex:
      /(?:贵州口音|贵州话|黔东南方言|云南口音|云南话|湖南口音|湖南话|湘音|湘语|西南口音)/,
    originRegex: /(?:贵州|凯里|黔东南|云南|湖南|长沙)/,
  },
  {
    id: "taiwan",
    explicitSpeakingRegex: /(?:台湾腔|台湾口音|闽南口音|闽南语口音|台普)/,
    originRegex: /(?:台湾|台北|高雄|闽南)/,
  },
];

const GENERIC_SPEAKING_ACCENT_CUE =
  /(?:带(?:着|有)?(?:浓重|明显|地道|一口)?(?:地方|家乡|本土)?口音|操着一口|满口(?:方言|乡音)|说话(?:带|夹杂)(?:着)?(?:口音|方言|乡音)|浓重乡音|方言口音)/;

/**
 * Strictly resolves a character's spoken accent:
 * - Explicit `character.speechAccent` (non-"auto") wins immediately.
 * - Otherwise, ONLY enables a regional accent when the character sheet or script sentences
 *   about that character EXPLICITLY state that the character speaks with that regional accent
 *   (e.g., "四川口音" / "来自成都，说话带着浓重口音"). Mere birthplace or director style never
 *   triggers an unwanted dialect.
 * - Defaults to pure standard Mandarin (`"mandarin"`).
 */
export function detectExplicitCharacterAccent(params: {
  character?: {
    name?: string;
    alias?: string;
    role?: string;
    personality?: string;
    appearance?: string;
    speechAccent?: string;
  } | null;
  dialogue?: string;
  scriptText?: string;
}): ResolvedAccentId {
  const c = params.character;
  const explicit = c?.speechAccent?.trim() as CharacterAccentId | undefined;
  if (explicit && explicit !== "auto") {
    if (CHARACTER_ACCENT_OPTIONS.some((o) => o.id === explicit)) {
      return explicit;
    }
  }

  // Collect character-specific text: character sheet + dialogue + script lines mentioning this character
  const parts: string[] = [
    c?.role ?? "",
    c?.personality ?? "",
    c?.appearance ?? "",
    params.dialogue ?? "",
  ];

  if (params.scriptText && (c?.name || c?.alias)) {
    const names = [c.name, c.alias].filter((x): x is string => Boolean(x && x.trim()));
    const sentences = params.scriptText.split(/[。！？\n\r]+/);
    for (const s of sentences) {
      if (names.some((n) => s.includes(n))) {
        parts.push(s);
      }
    }
  }

  const hay = parts.join(" ");
  if (!hay.trim()) return "mandarin";

  // 1) Explicit regional speaking accent phrase (e.g. "四川口音", "京片子", "一口东北话")
  for (const rule of ACCENT_PATTERNS) {
    if (rule.explicitSpeakingRegex.test(hay)) {
      return rule.id;
    }
  }

  // 2) Explicit regional origin + explicit speaking-accent cue together (e.g. "成都老保安，说话带着浓重地方口音")
  if (GENERIC_SPEAKING_ACCENT_CUE.test(hay)) {
    for (const rule of ACCENT_PATTERNS) {
      if (rule.originRegex.test(hay)) {
        return rule.id;
      }
    }
  }

  return "mandarin";
}

export function getAccentInstructPrefix(accent: ResolvedAccentId): string {
  return (
    CHARACTER_ACCENT_OPTIONS.find((o) => o.id === accent)?.instructPrefix ||
    "标准普通话，吐字纯正，无任何方言口音"
  );
}
