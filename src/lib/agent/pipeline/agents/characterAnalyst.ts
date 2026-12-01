import { z } from "zod";
import type {
  CharacterAsset,
  RuntimeSettings,
  WorldContextBible,
} from "@/types/workflow";
import { buildRichCharacterAsset } from "@/lib/agent/characterProfiler";
import { callOpenAICompatibleJSON } from "@/lib/engine/adapters/llm";
import { getDirectorPreset } from "@/lib/directors/presets";
import type { CharacterRelationship, StoryAnalysisReport } from "../types";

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
  if (
    /[的了着过在有是这那我你他她它们都也就很最太更还再又并而与及向往从把被让叫给比和跟去来回上下进出开关打拿看听吃喝睡走跑站坐躺笑哭喊骂问说想念爱恨怕惊怒喜悲愁]/.test(
      cand
    )
  ) {
    return false;
  }
  return true;
}

export function extractCastFromText(
  novelText: string,
  genre: string,
  maxCharacters = 12
): CharacterAsset[] {
  const counts = new Map<string, number>();
  const strongEvidence = new Map<string, number>();
  const sample = novelText.slice(0, 65000);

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

  const vocativeRegex = /[“"「]([\u4e00-\u9fa5]{2,3})(?=[，,！!？?])/g;
  while ((m = vocativeRegex.exec(sample)) !== null) {
    const cand = m[1];
    if (isValidCharacterCandidate(cand)) {
      counts.set(cand, (counts.get(cand) ?? 0) + 3);
      strongEvidence.set(cand, (strongEvidence.get(cand) ?? 0) + 1);
    }
  }

  const honorificRegex =
    /(?:^|[\n，。！？、\s“"「])([\u4e00-\u9fa5]{1,2}[姐哥叔爷总董少嫂姨伯])(?=$|[\n，。！？、\s”"」的说笑问喊叫走看冲瞪让给对向倚站坐])/gm;
  while ((m = honorificRegex.exec(sample)) !== null) {
    const cand = m[1];
    if (isValidCharacterCandidate(cand)) {
      counts.set(cand, (counts.get(cand) ?? 0) + 3);
      strongEvidence.set(cand, (strongEvidence.get(cand) ?? 0) + 1);
    }
  }

  const surnameRegex =
    /([林苏沈陆顾陈叶萧秦江楚谢周白唐梅赵钱孙李吴郑王冯韩杨朱何高徐马罗梁宋曹许邓程蔡袁潘杜丁魏薛余夏钟汪田任姜范方石姚谭廖熊金郝孔崔康毛邱史侯邵孟龙万段雷武汤尹黎易常乔贺傅霍季温司徒欧阳慕容])([\u4e00-\u9fa5]{1,2})/g;
  while ((m = surnameRegex.exec(sample)) !== null) {
    const full = `${m[1]}${m[2]}`;
    if (isValidCharacterCandidate(full)) {
      const weight = full.length === 3 ? 2 : 1.5;
      counts.set(full, (counts.get(full) ?? 0) + weight);
    }
  }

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

  const fallbackNames =
    genre.includes("仙侠") || genre.includes("古风")
      ? ["沈墨", "青瑶"]
      : genre.includes("都市")
        ? ["陆沉", "白薇"]
        : genre.includes("漫剧")
          ? ["星澜", "零号"]
          : ["林风", "苏璃"];

  const names = deduped.length > 0 ? deduped : fallbackNames;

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

const LiveCharacterCastSchema = z.object({
  characters: z
    .array(
      z.object({
        name: z.string().min(1),
        alias: z.string().min(1),
        role: z.string().min(1),
        personality: z.string().min(8),
        personalityAnchors: z.string().min(12),
        signatureProps: z.string().default("随身细节与日常配饰"),
        physicalSpecs: z.string().optional(),
        appearance: z.string().min(20),
        outfit: z.string().min(10),
        outfits: z
          .array(
            z.object({
              name: z.string().min(2),
              sceneContext: z.string().min(2),
              description: z.string().min(10),
            })
          )
          .optional(),
        styleTags: z
          .string()
          .default(
            "photorealistic live-action film still, ARRI Alexa 35mm, natural skin pores, unretouched realism"
          ),
        voiceId: z.string().default("cosy_default_01"),
      })
    )
    .min(1)
    .max(12),
  relationships: z
    .array(
      z.object({
        fromAlias: z.string().min(1),
        toAlias: z.string().min(1),
        relation: z.string().min(2),
        tension: z.string().default("暗流涌动的立场博弈"),
      })
    )
    .default([]),
});

function inferDeterministicRelationships(
  characters: CharacterAsset[],
  text: string
): CharacterRelationship[] {
  const rels: CharacterRelationship[] = [];
  if (characters.length < 2) return rels;
  const lead = characters[0];
  for (let i = 1; i < Math.min(characters.length, 6); i++) {
    const other = characters[i];
    const windowIdx = text.indexOf(other.alias);
    const around =
      windowIdx >= 0 ? text.slice(Math.max(0, windowIdx - 120), windowIdx + 160) : "";
    let relation = i === 1 ? "核心对手 / 命运羁绊" : "关键入局者";
    let tension = "信息差试探与情绪拉扯";
    if (/(保护|守护|救|托付|保镖|雇主)/.test(around)) {
      relation = "守护与被守护关系";
      tension = "暗中护卫与身份隐瞒的微妙拉扯";
    } else if (/(敌人|反派|威胁|暗杀|抢|陷害|冷笑|仇)/.test(around)) {
      relation = "宿敌 / 利益对立";
      tension = "一触即发的强对抗压迫感";
    } else if (/(姐妹|兄弟|搭档|同伙|上司|老板|姐|哥)/.test(around)) {
      relation = "阵营关联 / 同行伙伴";
      tension = "默契配合中夹杂立场分歧";
    }
    rels.push({
      fromAlias: lead.alias,
      toAlias: other.alias,
      relation,
      tension,
    });
  }
  return rels;
}

export async function runCharacterAnalystAgent(params: {
  castSample: string;
  genre: string;
  analysis: StoryAnalysisReport;
  worldContext: WorldContextBible;
  preferredCharacters?: CharacterAsset[];
  directorStyleId?: string;
  settings?: RuntimeSettings;
}): Promise<{
  characters: CharacterAsset[];
  relationships: CharacterRelationship[];
  mode: "live" | "sandbox" | "fallback";
  highlights: string[];
}> {
  const {
    castSample,
    genre,
    analysis,
    worldContext,
    preferredCharacters = [],
    directorStyleId,
    settings,
  } = params;

  const director = getDirectorPreset(directorStyleId);
  const preferred = preferredCharacters.filter((c) => Boolean(c.alias));
  const baselineExtracted = extractCastFromText(castSample, genre, 12);

  if (
    settings?.mode === "live" &&
    settings.llm.baseUrl &&
    settings.llm.apiKey
  ) {
    try {
      const candidateNames = baselineExtracted.map((c) => c.alias).join("、");
      const parsed = await callOpenAICompatibleJSON({
        settings: settings.llm,
        maxTokens: 3800,
        systemPrompt: `你是影视短剧首席选角导演与 18 维解剖级造型师（角色分析 Agent，直接服务于 Qwen-Image 2512 / Flux / Wan2.2 高精度生图与生视频）。
${director ? `${director.llmDirective}\n` : ""}你的唯一任务是深度挖掘并打磨全剧 3~12 位核心与重要配角的人物圣经 + 人物关系图谱：
1. 必须完整覆盖原文全部出场的关键角色与配角（严禁只保留 3 人而遗漏其他角色）。
2. 每位角色必须写清极其具体的物理细节，让文生图模型 100% 精准画出差异化真人：
   - personality（核心性格底色、情绪反差与内心动机）
   - personalityAnchors（80~140字：摄影机可拍的常态眼神落点 + 站姿重心 + 五官微表情基调 + 精确到左右手的标志性习惯动作）
   - signatureProps（40~80字：2~4 件跨镜头锁定的随身物品/印记，写明材质、新旧磨损与佩戴位置）
   - physicalSpecs（50~100字：精准身高、肩腰体格、手部骨节/老茧/指尖细节、步态与习惯性肢体姿态）
   - appearance（180~300字：18 维写实真人锁脸描述——精确年龄/身高/互斥脸型骨相/单双眼皮眼型与瞳孔神色/眉型/鼻梁鼻翼/人中唇型/发际线碎发走向/毛孔晒痕皱纹或旧疤/泪痣眼镜等独特辨识印记，**严禁全剧男女撞脸或千篇一律的网红模板脸**）
   - outfit（主造型穿搭 80~130字：内搭+外衣面料织法+领口袖口状态+下装+鞋履）以及 **outfits（必须提供 3 套不同剧情场景的换装方案，每套含 name、sceneContext、description 80~130字，严禁整部剧只穿同一套衣服！）**
3. 严格输出 JSON：
{
  "characters": [{ "name": "", "alias": "", "role": "", "personality": "", "personalityAnchors": "", "signatureProps": "", "physicalSpecs": "", "appearance": "", "outfit": "", "outfits": [{ "name": "", "sceneContext": "", "description": "" }], "styleTags": "", "voiceId": "" }],
  "relationships": [{ "fromAlias": "", "toAlias": "", "relation": "", "tension": "" }]
}`,
        userPrompt: `剧名：${analysis.projectName}
题材与世界观：${genre} / ${worldContext.era}（${worldContext.visualStyle}）
核心冲突：${analysis.coreConflict}
文本初筛高频人物名单（请核对并补全所有重要配角）：${candidateNames}
原著人物语境摘录：
${castSample.slice(0, 7500)}`,
        schema: LiveCharacterCastSchema,
      });

      const liveChars: CharacterAsset[] = parsed.characters.map((c, idx) => {
        const cleanAlias = c.alias.replace(/^@/, "");
        const fallbackRich = buildRichCharacterAsset({
          id: `asset_agent_${idx + 1}`,
          name: c.name,
          alias: cleanAlias,
          role: c.role,
          genre,
          novelContext: castSample,
          accentColor: CHAR_ACCENTS[idx % CHAR_ACCENTS.length],
          slotIndex: idx,
        });
        const liveOutfits =
          c.outfits && c.outfits.length > 0
            ? c.outfits.map((o, oi) => ({
                id: `outfit_${cleanAlias}_${oi + 1}`,
                name: o.name,
                sceneContext: o.sceneContext,
                description: o.description,
              }))
            : fallbackRich.outfits;
        return {
          id: `asset_agent_${idx + 1}`,
          name: c.name,
          alias: cleanAlias,
          role: c.role,
          personality: c.personality,
          personalityAnchors: c.personalityAnchors,
          signatureProps: c.signatureProps,
          physicalSpecs: c.physicalSpecs || fallbackRich.physicalSpecs,
          facialDna: fallbackRich.facialDna,
          appearance: c.appearance,
          outfit: c.outfit || liveOutfits?.[0]?.description || fallbackRich.outfit,
          outfits: liveOutfits,
          defaultOutfitId: liveOutfits?.[0]?.id,
          styleTags: c.styleTags,
          loraName: `${cleanAlias}_v1.safetensors`,
          voiceId: c.voiceId,
          accentColor: CHAR_ACCENTS[idx % CHAR_ACCENTS.length],
          referenceImages: [],
          syntheticOnly: true,
        };
      });

      // Preserve preferred library characters first, then Live LLM characters, then any missed cast from NLP scan
      const merged: CharacterAsset[] = [];
      const seen = new Set<string>();
      for (const list of [preferred, liveChars, baselineExtracted]) {
        for (const c of list) {
          if (seen.has(c.alias) || merged.length >= 12) continue;
          seen.add(c.alias);
          merged.push(c);
        }
      }

      const relationships =
        parsed.relationships.length > 0
          ? parsed.relationships
          : inferDeterministicRelationships(merged, castSample);

      return {
        characters: merged,
        relationships,
        mode: "live",
        highlights: [
          `深度建档 ${merged.length} 位角色（10 维真人锁脸 + 性格视觉锚点 + 多层穿搭）`,
          `角色全名单：${merged.slice(0, 6).map((c) => `@${c.alias}`).join("、")}${merged.length > 6 ? ` 等 ${merged.length} 人` : ""}`,
          `梳理 ${relationships.length} 组核心人物关系与戏剧张力`,
        ],
      };
    } catch {
      const merged = mergePreferredAndExtracted(preferred, baselineExtracted);
      const relationships = inferDeterministicRelationships(merged, castSample);
      return {
        characters: merged,
        relationships,
        mode: "fallback",
        highlights: [
          `已自动降级为 10 维深度造型引擎，挖掘 ${merged.length} 位全员角色`,
          `角色全名单：${merged.slice(0, 6).map((c) => `@${c.alias}`).join("、")}${merged.length > 6 ? ` 等 ${merged.length} 人` : ""}`,
          `生成 ${relationships.length} 组人物关系张力锚点`,
        ],
      };
    }
  }

  const merged = mergePreferredAndExtracted(preferred, baselineExtracted);
  const relationships = inferDeterministicRelationships(merged, castSample);

  return {
    characters: merged,
    relationships,
    mode: "sandbox",
    highlights: [
      `多章节全员挖掘 ${merged.length} 位角色（含 10 维外貌、性格锚点与随身细节）`,
      `角色全名单：${merged.slice(0, 6).map((c) => `@${c.alias}`).join("、")}${merged.length > 6 ? ` 等 ${merged.length} 人` : ""}`,
      `建立 ${relationships.length} 组人物关系冲突图谱`,
    ],
  };
}

function mergePreferredAndExtracted(
  preferred: CharacterAsset[],
  extracted: CharacterAsset[]
): CharacterAsset[] {
  if (preferred.length === 0) return extracted.slice(0, 12);
  return [
    ...preferred,
    ...extracted.filter(
      (ec) => !preferred.some((pc) => pc.alias === ec.alias || pc.name === ec.name)
    ),
  ].slice(0, 12);
}
