import { z } from "zod";
import type {
  CharacterAsset,
  RuntimeSettings,
  SceneAsset,
  WorldContextBible,
} from "@/types/workflow";
import { callOpenAICompatibleJSON } from "@/lib/engine/adapters/llm";
import { getDirectorPreset } from "@/lib/directors/presets";
import type { EpisodeStoryboardDraft } from "../types";

const LivePromptPolishSchema = z.object({
  shots: z.array(
    z.object({
      shotIndex: z.number().int().min(1),
      visualPrompt: z.string().min(12),
      motionPrompt: z.string().min(12),
    })
  ),
});

const VAGUE_BUZZWORDS = /(?:很有电影感|非常震撼|超高级|极具张力|史诗感十足|画面精美|非常好看)/g;

function cleanBuzzwords(text: string): string {
  return text.replace(VAGUE_BUZZWORDS, "").replace(/[，、；]{2,}/g, "，").trim();
}

export async function runPromptEngineerAgent(params: {
  episodeDrafts: EpisodeStoryboardDraft[];
  characters: CharacterAsset[];
  scenes: SceneAsset[];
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
    scenes,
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
  let anchorFixes = 0;

  const refinedDrafts: EpisodeStoryboardDraft[] = [];

  for (const draft of episodeDrafts) {
    if (signal?.aborted) {
      throw new Error("__MANUAL_CANCEL__");
    }

    if (useLive && settings) {
      try {
        const parsed = await callOpenAICompatibleJSON({
          settings: settings.llm,
          maxTokens: 4096,
          systemPrompt: `你是顶级 AI 影视摄影与双轨提示词工程师（提示词精炼 Agent，精通 Qwen-Image 2512 / Flux.1 静态关键帧 + Wan 2.2 / Wan 2.1 / LTX-2 动态视频提示词）。
${director ? `${director.llmDirective}\n` : ""}请将每镜分镜精炼为信息密度极高、零歧义的双轨工业级 Prompt（严禁压缩丢弃道具、左右站位、服装与动作细节）：
1. visualPrompt（T2I 静态开场关键帧，150~320字）：严格包含 [景别+机位与焦段] + [必须保留所有 @角色别名 及其左右站位、朝向与手中道具] + [五官定格微表情与物理状态] + [必须保留 #场景别名 与前景/中景/背景三层具象陈设] + [物理主辅光源方向色温] + [35mm ARRI 实拍肌理与自然皮肤毛孔]，**只描写第 0 秒定格画面，严禁分屏或出现先后两个动作状态**。
2. motionPrompt（I2V 动态视频演进，120~240字）：严格包含 [无缝延续首帧构图、面容与着装] + [分时单一平稳连续主线物理动作、道具交互与站位微调] + [五官微表情演进] + [发丝/衣料/雨滴/光影物理连续性] + [唯一平稳运镜轨迹] + [若开口则正面清晰自然口型同步]。
严格输出 JSON：{ "shots": [{ "shotIndex", "visualPrompt", "motionPrompt" }] }`,
          userPrompt: `视觉画风：${worldContext.visualStyle}
色板：${worldContext.colorPalette}
${director ? `大师导演 Flux 风格词：${director.fluxStylePrompt}\n大师导演 Wan2.2 运镜词：${director.wanMotionPrompt}\n` : ""}待精炼分镜（请保留全部站位、道具与三层环境细节）：
${JSON.stringify(
  draft.shots.map((s) => ({
    shotIndex: s.shotIndex,
    shotSize: s.shotSize,
    cameraMove: s.cameraMove,
    characterAliases: s.characterAliases,
    characterOutfits: s.characterOutfits,
    sceneAlias: s.sceneAlias,
    cameraAngle: s.cameraAngle,
    lensSpec: s.lensSpec,
    lightingSpec: s.lightingSpec,
    spatialBlocking: s.spatialBlocking,
    environmentDetails: s.environmentDetails,
    physicalState: s.physicalState,
    microExpression: s.microExpression,
    characterAction: s.characterAction,
    needsLipSync: s.needsLipSync,
    visualPrompt: s.visualPrompt,
    motionPrompt: s.motionPrompt,
  }))
)}`,
          schema: LivePromptPolishSchema,
        });

        const byIndex = new Map(parsed.shots.map((s) => [s.shotIndex, s]));
        const nextShots = draft.shots.map((sh) => {
          const p = byIndex.get(sh.shotIndex);
          if (!p) return sh;
          let vp = cleanBuzzwords(p.visualPrompt);
          // Enforce @alias and #sceneAlias anchor presence even after LLM rewrite
          for (const alias of sh.characterAliases) {
            if (!vp.includes(`@${alias}`)) {
              vp = `@${alias}，${vp}`;
              anchorFixes++;
            }
          }
          if (sh.sceneAlias && !vp.includes(`#${sh.sceneAlias}`)) {
            vp = `#${sh.sceneAlias}，${vp}`;
            anchorFixes++;
          }
          return {
            ...sh,
            visualPrompt: vp,
            motionPrompt: cleanBuzzwords(p.motionPrompt),
          };
        });
        refinedDrafts.push({ ...draft, shots: nextShots });
        liveCount++;
        continue;
      } catch {
        fallbackUsed = true;
      }
    }

    // Deterministic industrial dual-track prompt compiler (zero truncation!)
    const nextShots = draft.shots.map((sh) => {
      const scene = scenes.find((sc) => sc.alias === sh.sceneAlias);
      const involvedChars = sh.characterAliases
        .map((a) => characters.find((c) => c.alias === a))
        .filter((c): c is CharacterAsset => Boolean(c));
      const missingCharTags = sh.characterAliases
        .filter((alias) => !sh.visualPrompt.includes(`@${alias}`))
        .map((a) => `@${a}`);
      if (missingCharTags.length > 0) anchorFixes += missingCharTags.length;

      const sceneTag =
        sh.sceneAlias && !sh.visualPrompt.includes(`#${sh.sceneAlias}`)
          ? `#${sh.sceneAlias}`
          : "";
      if (sceneTag) anchorFixes++;

      const propCue = involvedChars
        .map((c) =>
          c.signatureProps ? `@${c.alias}随身细节：${c.signatureProps}` : ""
        )
        .filter(Boolean)
        .join("；");
      const directorFlux = director?.fluxStylePrompt
        ? `；${director.fluxStylePrompt}`
        : "；photorealistic live-action 35mm cinema still, ARRI Alexa, natural skin pores, unretouched realism";
      const directorMotion = director?.wanMotionPrompt
        ? `；${director.wanMotionPrompt}`
        : "；continuous live-action cinema physics, zero facial drift, authentic fabric and hair inertia";

      const baseVisual = cleanBuzzwords(sh.visualPrompt);
      const prefix = [sceneTag, ...missingCharTags].filter(Boolean).join(" ");
      const visualPrompt = [
        prefix,
        baseVisual,
        sh.spatialBlocking && !baseVisual.includes(sh.spatialBlocking.slice(0, 12))
          ? `画面站位与持物：${sh.spatialBlocking}`
          : "",
        sh.environmentDetails &&
        !baseVisual.includes(sh.environmentDetails.slice(0, 12))
          ? `空间三层陈设：${sh.environmentDetails}`
          : "",
        sh.physicalState && !baseVisual.includes(sh.physicalState.slice(0, 12))
          ? `物理服化状态：${sh.physicalState}`
          : "",
        propCue,
        scene && !baseVisual.includes(scene.environment.slice(0, 14))
          ? `场景空间：${scene.environment}`
          : "",
        worldContext.colorPalette
          ? `影调色板：${worldContext.colorPalette}`
          : "",
      ]
        .filter(Boolean)
        .join("，")
        .concat(directorFlux);

      const lipCue = sh.needsLipSync
        ? "正在自然开口说台词，嘴唇与下颌随语音节奏清晰开合，眉眼与情绪同步表达"
        : "自然静默呼吸、规律眨眼与克制目光流动";
      const baseMotion = cleanBuzzwords(
        sh.motionPrompt ||
          `${sh.characterAliases.map((a) => `@${a}`).join("、")} ${sh.characterAction || "平稳推进单一主线动作"}`
      );
      const motionPrompt = [
        baseMotion,
        sh.characterAction && !baseMotion.includes(sh.characterAction.slice(0, 14))
          ? `分时动作轨迹：${sh.characterAction}`
          : "",
        sh.microExpression && !baseMotion.includes(sh.microExpression.slice(0, 12))
          ? `五官微表情演进：${sh.microExpression}`
          : `情绪表演：${sh.emotion}`,
        sh.physicalState ? `物理连贯动态：${sh.physicalState}` : "",
        `单一平稳${sh.cameraMove}运镜，${lipCue}`,
      ]
        .filter(Boolean)
        .join("；")
        .concat(directorMotion);

      return {
        ...sh,
        visualPrompt,
        motionPrompt,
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
      `为 ${totalShots} 镜完成 Flux 关键帧 + Wan 2.2 动态运镜双轨工业提示词编译`,
      anchorFixes > 0
        ? `强制补齐 ${anchorFixes} 处 @角色 / #场景 圣经锚点，清除空泛虚词`
        : "100% 保留 @角色 / #场景 圣经锚点与物理光学参数",
      director
        ? `注入「${director.name}」专属 Flux 胶片词与 Wan2.2 运镜语法`
        : "已注入 35mm 实拍肌理、皮肤毛孔细节与 24fps 物理连贯性约束",
    ],
  };
}
