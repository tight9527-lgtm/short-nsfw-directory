import { z } from "zod";
import type {
  CharacterAsset,
  RuntimeSettings,
  ScriptNodeData,
  ShotSpec,
  WorldContextBible,
} from "@/types/workflow";
import { getDirectorPreset } from "@/lib/directors/presets";

const ShotSchema = z.object({
  id: z.string().optional(),
  shotIndex: z.number().int().min(1),
  title: z.string().min(1),
  shotSize: z.enum(["特写", "近景", "中景", "全景", "航拍"]).catch("中景"),
  cameraMove: z.enum(["推镜", "拉镜", "左摇", "右摇", "环绕", "固定"]).catch("推镜"),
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
  estimatedDurationSec: z.number().min(5).max(15).catch(8),
});

const ScriptBreakdownSchema = z.object({
  summary: z.string().default("LLM 5–15s 详细分镜拆解完成"),
  shots: z.array(ShotSchema).min(1).max(12),
});

function extractJsonBlock(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const firstBrace = raw.indexOf("{");
  const lastBrace = raw.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return raw.slice(firstBrace, lastBrace + 1);
  }
  return raw.trim();
}

export async function callOpenAICompatibleJSON<S extends z.ZodTypeAny>(params: {
  settings: RuntimeSettings["llm"];
  systemPrompt: string;
  userPrompt: string;
  schema: S;
  maxRetries?: number;
  maxTokens?: number;
}): Promise<z.infer<S>> {
  const {
    settings,
    systemPrompt,
    userPrompt,
    schema,
    maxRetries = 2,
    maxTokens = 3200,
  } = params;
  if (!settings.baseUrl || !settings.model) {
    throw new Error("未配置 OpenAI 兼容 LLM 的 Base URL 或 Model");
  }

  const endpoint = `${settings.baseUrl.replace(/\/$/, "")}/chat/completions`;
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(settings.apiKey
            ? { Authorization: `Bearer ${settings.apiKey}` }
            : {}),
        },
        body: JSON.stringify({
          model: settings.model,
          temperature: 0.45,
          max_tokens: maxTokens,
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content:
                attempt === 1
                  ? userPrompt
                  : `${userPrompt}\n\n上次输出未通过 JSON Schema 校验，请严格只输出合法 JSON 对象，不要包含任何解释文字。`,
            },
          ],
        }),
      });

      if (!res.ok) {
        const body = await res.text();
        throw new Error(`LLM HTTP ${res.status}: ${body.slice(0, 200)}`);
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content;
      if (!content) throw new Error("LLM 返回内容为空");

      const parsed = JSON.parse(extractJsonBlock(content));
      return schema.parse(parsed);
    } catch (err) {
      lastErr = err;
    }
  }

  throw new Error(
    `LLM 结构化输出解析失败: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`
  );
}

export async function runLiveLLMScriptBreakdown(params: {
  data: ScriptNodeData;
  vaultAssets: CharacterAsset[];
  worldContext?: WorldContextBible | null;
  settings: RuntimeSettings["llm"];
}): Promise<{ summary: string; shots: ShotSpec[] }> {
  const director = getDirectorPreset(params.worldContext?.directorStyleId);
  const aliases = params.vaultAssets
    .map(
      (a) =>
        `@${a.alias}(定位:${a.role}${a.personality ? ` | 性格:${a.personality.slice(0, 120)}` : ""}${a.personalityAnchors ? ` | 视觉性格锚点:${a.personalityAnchors.slice(0, 150)}` : ""}${a.signatureProps ? ` | 随身道具:${a.signatureProps.slice(0, 100)}` : ""})`
    )
    .join("\n");
  const systemPrompt = `你是顶级 AI 影视/短剧工业级分镜导演（精通 Qwen-Image 2512 / Flux 关键帧摄影构图 + Wan2.2 / Wan2.1 / LTX-2 视频运镜高遵循度提示词规范）。
${director ? `${director.llmDirective}\n` : ""}请将用户故事拆解为 ${params.data.shotCount} 个 **5~15 秒** 极致精细的电影级分镜，让文生图(T2I)与图生视频(I2V)能够 100% 精准还原画面站位、道具、表情与动作：
1. 绝不使用空泛形容词（如“很生气/很震撼/电影感/氛围拉满”），必须全部拆解为摄影机物理可见要素：机位高度、焦段景深、三层环境陈设、左右空间站位与手部持物、具体光源方向色温、三色主色调、五官肌肉微表情、衣物发丝物理状态，以及单镜单一连续主线动作。
2. 必须严格区分 **静态开场关键帧 (visualPrompt)**（只描述第 0 秒定格画面：谁在左谁在右、手里拿着什么、面部什么表情、背景有什么，严禁在关键帧里混写前后多个时间段动作导致分屏重影）与 **动态视频演进 (motionPrompt)**（写清从第 0 秒起如何移动、如何操作道具、五官与口型如何演进、雨风衣料如何飘动、单一摄影机如何平稳运动）。
3. 严格输出如下 JSON：
{
  "summary": "一句话概述本集分镜节奏、视觉基调与总时长",
  "shots": [
    {
      "shotIndex": 1,
      "title": "分镜标题",
      "shotSize": "特写|近景|中景|全景|航拍",
      "cameraMove": "推镜|拉镜|左摇|右摇|环绕|固定",
      "sceneAlias": "场景简称不带#",
      "sceneSetting": "精确地点+时间+天气+光线总览（40~80字）",
      "spatialBlocking": "精确画面站位与持物：写清画面左侧/中央/右侧人物、面向角度、视线落点、人物距离、以及左右手拿着/触碰的具体道具位置（45~100字）",
      "environmentDetails": "前景/中景/背景三层具体陈设材质、地面干湿反光、空气雨雾尘埃粒子（45~100字）",
      "physicalState": "当前衣物褶皱、领口袖口/雨水湿痕/沾灰/发丝风动与随身道具状态（30~70字）",
      "cameraAngle": "机位高度+构图法则（如：平视微过肩OTS，前景虚化门框三分法构图）",
      "lensSpec": "电影镜头物理参数（如：50mm T1.5 定焦浅景深，焦点锐利锁定主角眼瞳）",
      "lightingSpec": "物理主光/轮廓光方向、色温与3色主调（如：左侧窗外5600K冷青天光+右侧3200K暖金台灯伦勃朗侧光，青灰与暗琥珀低饱和写实调色）",
      "microExpression": "物理五官肌肉微表情+角色性格视觉锚点（如：眉心紧锁起川字纹、下颌咬肌绷紧、眼睑微眯、薄唇紧抿，鼻翼微煽）",
      "characterAction": "按 5~15s 分时拆解单一主线动作（如：0-3s 停步举起右手旧青铜钥匙；3-9s 正面开口质问并眼神逼视对方；9-12s 话音落定手腕微沉、眼神冷锁不退）",
      "visualPrompt": "T2I 静态开场关键帧提示词：[景别+机位]+[必须保留 @角色别名 与本镜定格姿态/手中道具]+[必须保留 #场景别名 + 前景中景背景陈设]+[物理主辅光色温]+[ARRI 35mm 实拍肌理]",
      "motionPrompt": "Wan2.2/I2V 动态视频演进提示词：[从首帧静态起势]+[角色分时物理动作与道具交互]+[五官微表情与说话口型连续变化]+[发丝/衣料/雨滴/光影物理连续性]+[单一平稳运镜轨迹]",
      "dialogue": "完整角色台词（贴合 5~15 秒时长，通常 15~55 字）",
      "soundDesign": "环境底噪 + 动作拟音(SFX) + 情绪配乐铺底",
      "cameraNotes": "焦段/机位与上下镜衔接要点",
      "transitionToNext": "fade|dissolve|smoothleft|smoothright|fadeblack|cut",
      "needsLipSync": true,
      "emotion": "冷静|愤怒|低语|惊愕|悲伤|暧昧张力",
      "characterAliases": ["角色别名不带@"],
      "estimatedDurationSec": 8.5
    }
  ]
}`;

  const userPrompt = `题材风格：${params.data.genre}
已注册纯虚拟角色圣经（含性格视觉锚点与随身道具）：
${aliases || "无（可自行命名为 @林风、@苏璃）"}
故事大纲：
${params.data.storyInput}`;

  const parsed = await callOpenAICompatibleJSON({
    settings: params.settings,
    systemPrompt,
    userPrompt,
    schema: ScriptBreakdownSchema,
    maxTokens: 4096,
  });

  return {
    summary: parsed.summary,
    shots: parsed.shots.map((s, idx) => ({
      ...s,
      id: s.id ?? `shot_${idx + 1}`,
      shotIndex: idx + 1,
      needsLipSync: s.needsLipSync ?? Boolean(s.dialogue && s.dialogue.trim().length > 0),
      estimatedDurationSec: Number(
        Math.min(15, Math.max(5, s.estimatedDurationSec || 8)).toFixed(1)
      ),
    })),
  };
}
