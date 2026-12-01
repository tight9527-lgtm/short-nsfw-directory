import type { DirectorStyleId } from "@/lib/directors/presets";

export type ColorGradePresetId =
  | "none"
  | "director_auto"
  | "wkw_emerald"
  | "nolan_steel"
  | "fincher_teal"
  | "wes_pastel"
  | "rural_golden"
  | "bigan_humid"
  | "horror_cold"
  | "eastern_crimson"
  | "anime_vivid";

export interface ColorGradePresetMeta {
  id: ColorGradePresetId;
  label: string;
  description: string;
  ffmpegFilter: string;
}

/**
 * Pure browser-safe registry of subtle cinema FFmpeg color grading filters.
 * Tuned conservatively (no crushed blacks, no blown skin highlights) so AI-generated
 * shots across cuts share a cohesive film look before hard subtitles are burned on top.
 */
export const COLOR_GRADE_PRESETS: ColorGradePresetMeta[] = [
  {
    id: "director_auto",
    label: "调色：自动匹配当前导演风格（推荐）",
    description: "根据已选大师导演自动匹配对应电影级色温、反差与胶片质感",
    ffmpegFilter: "",
  },
  {
    id: "none",
    label: "调色：原片直出（无滤镜）",
    description: "保留原始生成画面不做任何后期调色",
    ffmpegFilter: "",
  },
  {
    id: "wkw_emerald",
    label: "调色：港风翡翠琥珀胶片（王家卫/徐克）",
    description: "暗部微翡翠绿、高光暖琥珀、轻暗角与35mm胶片颗粒",
    ffmpegFilter:
      "eq=contrast=1.08:saturation=1.14:brightness=-0.01,colorbalance=rs=0.02:gs=0.05:bs=0.01:rh=0.06:gh=0.02:bh=-0.04,vignette=PI/6,noise=alls=4:allf=t",
  },
  {
    id: "nolan_steel",
    label: "调色：冷钢蓝 IMAX 硬核质感（诺兰/杜琪峰）",
    description: "低饱和冷钢蓝阴影、高对比锐利高光、克制暗金点缀",
    ffmpegFilter:
      "eq=contrast=1.12:saturation=0.88:brightness=-0.01,colorbalance=rs=-0.04:gs=-0.01:bs=0.06:rm=-0.02:bm=0.03:rh=0.03:bh=-0.02,vignette=PI/6",
  },
  {
    id: "fincher_teal",
    label: "调色：病态青绿暗调罪案（芬奇/奉俊昊）",
    description: "去饱和临床青绿暗部、旧钨丝暗黄中调、深邃低照度层次",
    ffmpegFilter:
      "eq=contrast=1.10:saturation=0.82:brightness=-0.03,colorbalance=rs=-0.04:gs=0.04:bs=0.02:rm=0.02:gm=0.03:bm=-0.03,vignette=PI/5",
  },
  {
    id: "wes_pastel",
    label: "调色：马卡龙复古绘本粉彩（韦斯·安德森/周星驰）",
    description: "通透明快、柔和暖粉与复古明黄提亮，饱满轻喜剧视觉",
    ffmpegFilter:
      "eq=contrast=1.04:saturation=1.18:brightness=0.03,colorbalance=rs=0.04:gs=0.01:bs=-0.02:rh=0.05:gh=0.03:bh=-0.01",
  },
  {
    id: "rural_golden",
    label: "调色：黄土暖阳胶片诗意（李睿珺/侯孝贤/是枝裕和）",
    description: "自然温润落日琥珀、低反差柔和胶片宽容度、真实乡土肌理",
    ffmpegFilter:
      "eq=contrast=1.03:saturation=0.95:brightness=0.01,colorbalance=rs=0.03:gs=0.01:bs=-0.03:rh=0.06:gh=0.03:bh=-0.04,noise=alls=3:allf=t",
  },
  {
    id: "bigan_humid",
    label: "调色：潮湿山城青苔梦境（毕赣/贾樟柯）",
    description: "南方雨雾冷青苔暗调与潮湿微颗粒胶片氛围",
    ffmpegFilter:
      "eq=contrast=1.06:saturation=0.90:brightness=-0.02,colorbalance=rs=-0.03:gs=0.04:bs=0.03:rm=-0.01:gm=0.02:bm=0.01,vignette=PI/6,noise=alls=5:allf=t",
  },
  {
    id: "horror_cold",
    label: "调色：暗黑冷青惊悚暗角（温子仁/维伦纽瓦/德尔·托罗）",
    description: "深沉冷月蓝暗部、强暗角压迫感与克制暗金高光",
    ffmpegFilter:
      "eq=contrast=1.14:saturation=0.78:brightness=-0.04,colorbalance=rs=-0.05:gs=0.01:bs=0.07:rh=0.02:bh=-0.02,vignette=PI/4.5",
  },
  {
    id: "eastern_crimson",
    label: "调色：东方水墨朱红油画（张艺谋/李安/昆汀）",
    description: "凝重油画明暗比、暗金与朱红质感强化、古典胶片厚重感",
    ffmpegFilter:
      "eq=contrast=1.11:saturation=1.08:brightness=-0.01,colorbalance=rs=0.04:gs=-0.01:bs=-0.03:rh=0.05:gh=0.01:bh=-0.03,vignette=PI/6",
  },
  {
    id: "anime_vivid",
    label: "调色：通透澄澈高饱和漫剧（新海诚/宫崎骏/岩井俊二）",
    description: "清澈高光通透感、澄蓝与暖霞饱和提亮、清爽干净影调",
    ffmpegFilter:
      "eq=contrast=1.05:saturation=1.20:brightness=0.025,colorbalance=bs=0.03:rh=0.03:gh=0.02:bh=0.04",
  },
];

export const DIRECTOR_TO_GRADE: Record<DirectorStyleId, Exclude<ColorGradePresetId, "none" | "director_auto">> = {
  wong_kar_wai: "wkw_emerald",
  tsui_hark: "wkw_emerald",
  christopher_nolan: "nolan_steel",
  johnnie_to: "nolan_steel",
  chad_stahelski: "nolan_steel",
  david_fincher: "fincher_teal",
  bong_joon_ho: "fincher_teal",
  wes_anderson: "wes_pastel",
  stephen_chow: "wes_pastel",
  li_ruijun: "rural_golden",
  hou_hsiao_hsien: "rural_golden",
  hirokazu_koreeda: "rural_golden",
  bi_gan: "bigan_humid",
  jia_zhangke: "bigan_humid",
  james_wan: "horror_cold",
  denis_villeneuve: "horror_cold",
  guillermo_del_toro: "horror_cold",
  zhang_yimou: "eastern_crimson",
  ang_lee: "eastern_crimson",
  quentin_tarantino: "eastern_crimson",
  makoto_shinkai: "anime_vivid",
  hayao_miyazaki: "anime_vivid",
  shunji_iwai: "anime_vivid",
};

export function resolveColorGradePreset(
  gradeId?: ColorGradePresetId | string | null,
  directorStyleId?: string | null
): ColorGradePresetMeta | null {
  if (gradeId === "none") return null;

  const effectiveId: ColorGradePresetId =
    !gradeId || gradeId === "director_auto"
      ? directorStyleId && directorStyleId in DIRECTOR_TO_GRADE
        ? DIRECTOR_TO_GRADE[directorStyleId as DirectorStyleId]
        : "none"
      : (gradeId as ColorGradePresetId);

  if (effectiveId === "none") return null;
  return COLOR_GRADE_PRESETS.find((p) => p.id === effectiveId) ?? null;
}

export function resolveFfmpegColorFilter(
  gradeId?: ColorGradePresetId | string | null,
  directorStyleId?: string | null
): string {
  return resolveColorGradePreset(gradeId, directorStyleId)?.ffmpegFilter ?? "";
}
