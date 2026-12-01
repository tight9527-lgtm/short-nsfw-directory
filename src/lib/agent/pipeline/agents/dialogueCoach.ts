import { z } from "zod";
import type {
  CharacterAsset,
  RuntimeSettings,
  ShotSpec,
  WorldContextBible,
} from "@/types/workflow";
import { callOpenAICompatibleJSON } from "@/lib/engine/adapters/llm";
import { getDirectorPreset } from "@/lib/directors/presets";
import type { EpisodeStoryboardDraft } from "../types";

const LiveDialoguePolishSchema = z.object({
  polishedShots: z.array(
    z.object({
      shotIndex: z.number().int().min(1),
      dialogue: z.string(),
      emotion: z
        .enum(["冷静", "愤怒", "低语", "惊愕", "悲伤", "暧昧张力"])
        .catch("冷静"),
      microExpression: z.string().min(6),
      soundDesign: z.string().min(6),
      estimatedDurationSec: z.number().min(5).max(15).catch(8.0),
      needsLipSync: z.boolean().default(true),
    })
  ),
});

function polishSpokenDialogue(raw: string, emotion: ShotSpec["emotion"]): string {
  const cleaned = raw
    .replace(/^[\u4e00-\u9fa5]{1,4}(?:冷笑|低声|厉声|沉声|轻声|笑着|怒喝|问道)?(?:道|说|喊|问)[：:\s]*/g, "")
    .replace(/[“”「」『』"]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  // Trim overly long prose paragraphs into punchy 12-52 char spoken lines fit for 5-15s acting
  if (cleaned.length > 56) {
    const cut = cleaned.slice(0, 56);
    const lastPunct = Math.max(
      cut.lastIndexOf("。"),
      cut.lastIndexOf("！"),
      cut.lastIndexOf("？"),
      cut.lastIndexOf("，")
    );
    const trimmed = lastPunct >= 14 ? cut.slice(0, lastPunct + 1) : `${cut}。`;
    return trimmed;
  }
  if (!/[。！？…?!]$/.test(cleaned)) {
    return emotion === "愤怒" || emotion === "惊愕"
      ? `${cleaned}！`
      : emotion === "低语" || emotion === "暧昧张力"
        ? `${cleaned}……`
        : `${cleaned}。`;
  }
  return cleaned;
}

function buildDetailedMicroExpression(
  emotion: ShotSpec["emotion"],
  char: CharacterAsset | undefined,
  directorGuidance?: string
): string {
  const anchor =
    char?.personalityAnchors?.slice(0, 54) ||
    char?.personality?.slice(0, 42) ||
    "神态克制有层次";
  const base =
    emotion === "愤怒"
      ? `眉心紧锁竖起川字纹、下颌咬肌绷紧，眼瞳锐利逼视，唇部发力克制怒火；性格视觉锚点：${anchor}`
      : emotion === "惊愕"
        ? `瞳孔骤缩、上眼睑微抬、双唇微张轻吸气，肩颈短暂僵直后迅速转为警觉；性格视觉锚点：${anchor}`
        : emotion === "低语" || emotion === "暧昧张力"
          ? `眼睑微敛视线锁住对方眉眼与唇线之间，嘴角极淡微扬带试探克制，呼吸放缓轻沉；性格视觉锚点：${anchor}`
          : emotion === "悲伤"
            ? `眼眶微红泛起湿润反光、下睫轻颤，嘴唇微抿吞咽情绪波动，视线短暂失焦；性格视觉锚点：${anchor}`
            : `神态沉静笃定、眨眼克制、眼瞳冷静审视全局，下颌微收稳定重心；性格视觉锚点：${anchor}`;
  return directorGuidance ? `${base}；表演美学：${directorGuidance}` : base;
}

function buildLayeredSoundDesign(
  emotion: ShotSpec["emotion"],
  sceneAlias: string | undefined,
  worldSoundscape: string
): string {
  const loc = sceneAlias ? `${sceneAlias}真实空间底噪` : "实景环境底噪";
  const sfx =
    emotion === "愤怒"
      ? "急促脚步踩踏、衣料骤然绷紧与物件轻叩拟音(SFX)"
      : emotion === "惊愕"
        ? "骤停呼吸声、环境瞬间抽空与低频重击拟音(SFX)"
        : emotion === "低语" || emotion === "暧昧张力"
          ? "近距清晰气声、衣料细微摩挲与时钟/心跳拟音(SFX)"
          : "自然脚步声、随身物件碰触拟音(SFX)";
  const bgm =
    emotion === "愤怒"
      ? "低频脉冲弦乐强推，人声清晰居前(-14 LUFS)"
      : emotion === "悲伤"
        ? "极简钢琴单音与克制大提琴长音铺底"
        : `贴合全剧声景（${worldSoundscape.slice(0, 28)}）与自动人声闪避混音`;
  return `Ambient:${loc} | SFX:${sfx} | BGM:${bgm}`;
}

export async function runDialogueCoachAgent(params: {
  episodeDrafts: EpisodeStoryboardDraft[];
  characters: CharacterAsset[];
  worldContext: WorldContextBible;
  directorStyleId?: string;
  settings?: RuntimeSettings;
  signal?: AbortSignal;
}): Promise<{
  episodeDrafts: EpisodeStoryboardDraft[];
  mode: "live" | "sandbox" | "fallback";
  highlights: string[];
}> {
  const {
    episodeDrafts,
    characters,
    worldContext,
    directorStyleId,
    settings,
    signal,
  } = params;

  const director = getDirectorPreset(directorStyleId);
  const useLive =
    settings?.mode === "live" &&
    Boolean(settings.llm.baseUrl) &&
    Boolean(settings.llm.apiKey) &&
    episodeDrafts.length <= 3;

  let liveCount = 0;
  let fallbackUsed = false;
  let lipSyncCount = 0;
  let durationCalibratedCount = 0;

  const refinedDrafts: EpisodeStoryboardDraft[] = [];

  for (const draft of episodeDrafts) {
    if (signal?.aborted) {
      throw new Error("__MANUAL_CANCEL__");
    }

    if (useLive && settings) {
      try {
        const charGuide = characters
          .map(
            (c) =>
              `@${c.alias}：性格[${c.personality?.slice(0, 40) || c.role}] / 视觉锚点[${c.personalityAnchors?.slice(0, 50) || "克制自然"}]`
          )
          .join("\n");

        const parsed = await callOpenAICompatibleJSON({
          settings: settings.llm,
          systemPrompt: `你是短剧台词精修与表演微表情教练（台词口型 Agent）。
${director ? `${director.llmDirective}\n` : ""}你的唯一职责是逐镜精修对白、情绪、五官肌肉微表情、声音设计与口型同步时长：
1. 去除小说叙述旁白感（如“他冷笑道”），改写为极富潜台词、符合角色性格与 5~15s 短剧语速（约 3.4 字/秒）的口语台词。
2. 物理校准 estimatedDurationSec（5.0~15.0s），确保朗读时长与镜头时长严丝合缝。
3. 所有开口镜头必须设置 needsLipSync: true。
4. microExpression 写清眼轮匝肌、眉心、咬肌、唇部呼吸等可拍摄的物理微表情，结合角色性格视觉锚点。
5. soundDesign 分三层写清 Ambient 环境音 + SFX 拟音 + BGM 铺底。
严格输出 JSON：{ "polishedShots": [{ "shotIndex", "dialogue", "emotion", "microExpression", "soundDesign", "estimatedDurationSec", "needsLipSync" }] }`,
          userPrompt: `全剧台词语境：${worldContext.dialogueStyle}
全剧声景：${worldContext.soundscape}
角色性格与视觉锚点：
${charGuide}
待精修分镜列表：
${JSON.stringify(
  draft.shots.map((s) => ({
    shotIndex: s.shotIndex,
    title: s.title,
    speakers: s.characterAliases,
    emotion: s.emotion,
    dialogue: s.dialogue,
    estimatedDurationSec: s.estimatedDurationSec,
    sceneAlias: s.sceneAlias,
  }))
)}`,
          schema: LiveDialoguePolishSchema,
        });

        const byIndex = new Map(parsed.polishedShots.map((p) => [p.shotIndex, p]));
        const nextShots = draft.shots.map((sh) => {
          const p = byIndex.get(sh.shotIndex);
          if (!p) return sh;
          const cleanLine = p.dialogue.trim();
          const speechDur = cleanLine
            ? Number(Math.min(15, Math.max(5, cleanLine.length / 3.4 + 1.6)).toFixed(1))
            : Number(Math.min(15, Math.max(5, p.estimatedDurationSec)).toFixed(1));
          const finalDur = Number(
            Math.min(15, Math.max(5, Math.max(p.estimatedDurationSec, speechDur))).toFixed(1)
          );
          if (Math.abs(finalDur - sh.estimatedDurationSec) >= 0.3) {
            durationCalibratedCount++;
          }
          const needsLipSync = Boolean(cleanLine.length > 0 && p.needsLipSync !== false);
          if (needsLipSync) lipSyncCount++;
          return {
            ...sh,
            dialogue: cleanLine,
            emotion: p.emotion,
            microExpression: p.microExpression,
            soundDesign: p.soundDesign,
            estimatedDurationSec: finalDur,
            needsLipSync,
          };
        });
        refinedDrafts.push({ ...draft, shots: nextShots });
        liveCount++;
        continue;
      } catch {
        fallbackUsed = true;
      }
    }

    // Deep deterministic dialogue + acting micro-expression + pace calibration refiner
    const nextShots = draft.shots.map((sh) => {
      const primaryChar = characters.find((c) => c.alias === sh.characterAliases[0]);
      const polishedLine = polishSpokenDialogue(sh.dialogue, sh.emotion);
      const speechEstimateSec = polishedLine
        ? Number((polishedLine.length / 3.4 + 1.6).toFixed(1))
        : sh.estimatedDurationSec;
      const calibratedDur = Number(
        Math.min(15.0, Math.max(5.0, sh.estimatedDurationSec, speechEstimateSec)).toFixed(1)
      );
      if (Math.abs(calibratedDur - sh.estimatedDurationSec) >= 0.3) {
        durationCalibratedCount++;
      }
      const needsLipSync = Boolean(polishedLine.length > 0);
      if (needsLipSync) lipSyncCount++;

      return {
        ...sh,
        dialogue: polishedLine,
        microExpression: buildDetailedMicroExpression(
          sh.emotion,
          primaryChar,
          director?.actingGuidance
        ),
        soundDesign: buildLayeredSoundDesign(
          sh.emotion,
          sh.sceneAlias,
          worldContext.soundscape
        ),
        estimatedDurationSec: calibratedDur,
        needsLipSync,
      };
    });
    refinedDrafts.push({ ...draft, shots: nextShots });
  }

  const totalShots = refinedDrafts.reduce((s, d) => s + d.shots.length, 0);
  const mode: "live" | "sandbox" | "fallback" =
    useLive && liveCount === refinedDrafts.length
      ? "live"
      : fallbackUsed
        ? "fallback"
        : "sandbox";

  return {
    episodeDrafts: refinedDrafts,
    mode,
    highlights: [
      `精修 ${totalShots} 镜口语化张力台词与五官肌肉微表情（融入性格视觉锚点）`,
      `锁定 ${lipSyncCount}/${totalShots} 个开口镜头启用 LatentSync 口型同步`,
      `按真实表演语速物理校准 ${durationCalibratedCount} 镜时长（严格落在 5–15s 区间）并补齐三层声音设计`,
    ],
  };
}
