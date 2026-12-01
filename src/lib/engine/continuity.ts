import fs from "fs/promises";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import type {
  I2VNodeData,
  ScriptNodeData,
  ShotSpec,
  T2INodeData,
  TTSNodeData,
  WorkflowNode,
  WorldContextBible,
} from "@/types/workflow";
import { resolveLocalMediaPath } from "@/lib/engine/cache";
import { getDirectorPreset } from "@/lib/directors/presets";

const execFileAsync = promisify(execFile);
const GENERATED_DIR = path.join(process.cwd(), "public", "generated");

export const CAMERA_MOTION_DIRECTIVES: Record<ShotSpec["cameraMove"], string> = {
  推镜: "slow smooth 35mm cinema dolly push-in toward subject face, subtle natural breathing and eye micro-expressions, realistic fabric motion",
  拉镜: "steady cinematic dolly pull-back smoothly revealing full surrounding set and spatial blocking, natural atmospheric depth",
  左摇: "fluid Steadicam pan left tracking character movement smoothly, natural filmic motion blur, shallow depth of field",
  右摇: "fluid Steadicam pan right tracking character action smoothly, cinematic composition balance, realistic lighting continuity",
  环绕: "smooth 35mm arc orbit camera movement around subject, dramatic rim light shifting naturally across face and wardrobe",
  固定: "locked cinema tripod shot, subtle authentic human breathing, realistic blinking and tension-filled micro-expressions",
};

export const EMOTION_VISUAL_CUES: Record<ShotSpec["emotion"], string> = {
  冷静: "composed calm expression, steady piercing gaze, controlled restrained posture",
  愤怒: "intense furrowed brows, clenched jaw, fierce confrontational stare, high dramatic tension",
  低语: "intimate close posture, slightly lowered gaze, hushed guarded expression, subtle lip tension",
  惊愕: "widened eyes, sudden startled micro-reaction, tense raised shoulders, dramatic arrest of motion",
  悲伤: "soft glistening eyes, heavy restrained grief, slightly downcast expression, poignant stillness",
  暧昧张力: "lingering magnetic eye contact, subtle half-smile, charged romantic cinematic tension, warm rim highlight",
};

export interface ShotContinuityResult {
  enhancedPrompt: string;
  continuityAnchor?: string;
  plotBeatSummary?: string;
  motionDirective?: string;
}

/**
 * Compiles a plot-grounded, cross-shot visually continuous prompt for T2I and I2V nodes.
 * Automatically links:
 * 1) Current episode story context & exact shot dialogue/emotion acting cues
 * 2) Previous shot (shotIndex - 1) visual & wardrobe continuity anchor
 * 3) Concrete English camera & motion directives optimized for Flux/SDXL/Wan2.2/LTX-2
 */
export function buildShotContinuityPrompt(params: {
  node: WorkflowNode;
  compiledBasePrompt: string;
  allNodes: WorkflowNode[];
  worldContext?: WorldContextBible | null;
}): ShotContinuityResult {
  const { node, compiledBasePrompt, allNodes, worldContext } = params;
  const isI2V = node.data.nodeType === "i2v";
  const isT2I = node.data.nodeType === "t2i";
  if (!isI2V && !isT2I) {
    return { enhancedPrompt: compiledBasePrompt };
  }

  const shotIndex = isI2V
    ? (node.data as I2VNodeData).shotIndex
    : (node.data as T2INodeData).shotIndex;

  // 1) Find episode script, detailed 5–15s storyboard spec, & matching TTS for this shot
  const scriptNode = allNodes.find((n) => n.data.nodeType === "script");
  const scriptData = scriptNode?.data as ScriptNodeData | undefined;
  const storyboardPool =
    scriptData?.storyboardShots ?? scriptData?.output?.shots ?? [];
  const shotSpec = storyboardPool.find((s) => s.shotIndex === shotIndex);
  const matchingTts = allNodes.find(
    (n) =>
      n.data.nodeType === "tts" && (n.data as TTSNodeData).shotIndex === shotIndex
  )?.data as TTSNodeData | undefined;

  // 2) Find previous shot (shotIndex - 1) to anchor seamless visual continuity
  const prevT2i =
    shotIndex > 1
      ? (allNodes.find(
          (n) =>
            n.data.nodeType === "t2i" &&
            (n.data as T2INodeData).shotIndex === shotIndex - 1
        )?.data as T2INodeData | undefined)
      : undefined;
  const prevI2v =
    shotIndex > 1
      ? (allNodes.find(
          (n) =>
            n.data.nodeType === "i2v" &&
            (n.data as I2VNodeData).shotIndex === shotIndex - 1
        )?.data as I2VNodeData | undefined)
      : undefined;

  const segments: string[] = [compiledBasePrompt.trim()];

  // 2b) Inject mainstream 5-section storyboard specs (Camera/Lens + Lighting + Micro-Expression + Blocking + Flux/Wan2.2 Prompt)
  if (shotSpec) {
    if (shotSpec.cameraAngle || shotSpec.lensSpec) {
      segments.push(
        `camera & lens: ${[shotSpec.shotSize, shotSpec.cameraAngle, shotSpec.lensSpec].filter(Boolean).join(", ")}`
      );
    }
    if (shotSpec.sceneSetting) {
      segments.push(`set & atmosphere: ${shotSpec.sceneSetting}`);
    }
    if (shotSpec.lightingSpec) {
      segments.push(`lighting & color grade: ${shotSpec.lightingSpec}`);
    }
    if (shotSpec.microExpression) {
      segments.push(`facial micro-expression & character acting: ${shotSpec.microExpression}`);
    }
    if (shotSpec.characterAction) {
      segments.push(`phased blocking & action: ${shotSpec.characterAction}`);
    }
    if (isI2V && shotSpec.motionPrompt) {
      segments.push(`dynamic video motion: ${shotSpec.motionPrompt}`);
    }
    if (shotSpec.cameraNotes) {
      segments.push(`framing notes: ${shotSpec.cameraNotes}`);
    }
    if (shotSpec.needsLipSync) {
      segments.push(
        "front-facing clear face & unobscured mouth visibility for natural speaking lip-sync"
      );
    }
  }

  // 3) Inject plot & acting emotion cues from matching TTS / script
  let plotBeatSummary: string | undefined;
  if (matchingTts) {
    const emoCue = EMOTION_VISUAL_CUES[matchingTts.emotion];
    const cleanLine = matchingTts.dialogue.replace(/\s+/g, " ").trim().slice(0, 48);
    plotBeatSummary = `角色${matchingTts.speakerAlias || "主角"}情绪「${matchingTts.emotion}」· 台词情境「${cleanLine}」`;
    segments.push(
      `acting & expression: ${emoCue}, synchronized with dramatic beat "${cleanLine}"`
    );
  } else if (scriptData?.storyInput) {
    const storyCue = scriptData.storyInput.replace(/\s+/g, " ").trim().slice(0, 65);
    plotBeatSummary = `剧情主线：${storyCue}`;
    segments.push(`story context: ${storyCue}`);
  }

  // 4) Inject cross-shot visual continuity anchor ONLY when sharing the same scene/character
  // Never bleed an old character's name or a different location's text into the current shot's prompt!
  let continuityAnchor: string | undefined;
  const prevShotSpec =
    shotIndex > 1
      ? storyboardPool.find((s) => s.shotIndex === shotIndex - 1)
      : undefined;
  const prevRaw = prevT2i?.prompt || prevI2v?.prompt;
  if (prevRaw && shotIndex > 1) {
    const curScene = shotSpec?.sceneAlias?.trim();
    const prevScene = prevShotSpec?.sceneAlias?.trim();
    const sameScene =
      Boolean(curScene && prevScene && curScene === prevScene) ||
      (!curScene && !prevScene);

    const curChars = new Set(shotSpec?.characterAliases ?? []);
    const prevChars = prevShotSpec?.characterAliases ?? [];
    const sharedChar =
      curChars.size === 0 ||
      prevChars.length === 0 ||
      prevChars.some((c) => curChars.has(c));

    if (sameScene && sharedChar) {
      const safeSceneLabel = curScene || "同场景";
      continuityAnchor = `承接上一镜 S${shotIndex - 1}（${safeSceneLabel}）的同场景光线方向、服化道质感与电影色板`;
      segments.push(
        `seamless shot-to-shot continuity within the same scene (${safeSceneLabel}): maintain identical lighting direction, wardrobe state, and cinematic color palette`
      );
    } else if (worldContext?.visualStyle || worldContext?.colorPalette) {
      continuityAnchor = `切镜至新场景/新主体，保持全集统一影调（${worldContext.colorPalette || worldContext.visualStyle}）`;
      segments.push(
        `consistent episode visual language across scene cut: ${[worldContext.visualStyle, worldContext.colorPalette].filter(Boolean).join(", ")}`
      );
    }
  } else if (worldContext?.visualStyle || worldContext?.colorPalette) {
    segments.push(
      `consistent episode visual language: ${[worldContext.visualStyle, worldContext.colorPalette].filter(Boolean).join(", ")}`
    );
  }

  // 5) Inject concrete cinematic camera motion directive + selected master director grammar
  const director = getDirectorPreset(worldContext?.directorStyleId);
  let motionDirective: string | undefined;
  if (isI2V) {
    const cam = (node.data as I2VNodeData).cameraMove;
    motionDirective = CAMERA_MOTION_DIRECTIVES[cam] ?? CAMERA_MOTION_DIRECTIVES["推镜"];
    segments.push(
      `camera movement: ${motionDirective}, smooth continuous 24fps live-action cinema footage, zero jump cuts, natural physical inertia`
    );
    if (director) {
      segments.push(
        `director signature motion (${director.englishName}): ${director.wanMotionPrompt}`
      );
      segments.push(`director acting guidance: ${director.actingGuidance}`);
    }
  } else {
    segments.push(
      director
        ? `director photography aesthetic (${director.englishName}): ${director.fluxStylePrompt}`
        : "live-action 35mm cinema still, realistic human skin texture, natural film lighting, consistent wardrobe & set continuity"
    );
  }

  return {
    enhancedPrompt: segments.filter(Boolean).join(" | "),
    continuityAnchor,
    plotBeatSummary,
    motionDirective,
  };
}

export interface LipSyncGateDecision {
  shouldRun: boolean;
  reason: string;
}

/**
 * Smart gating for LatentSync 1.5:
 * LatentSync tracks only the single largest face in frame. Running it blindly on wide establishing
 * shots, back-of-head shots, or two-character OTS confrontations either blurs tiny faces or pastes
 * the speaker's mouth onto the foreground listener!
 */
export function evaluateLipSyncGate(params: {
  shotSpec?: ShotSpec | null;
  visualPrompt?: string;
  matchedCharacterCount?: number;
  syncStrength?: number;
  upstreamProvider?: string;
}): LipSyncGateDecision {
  const {
    shotSpec,
    visualPrompt = "",
    syncStrength = 1.5,
    upstreamProvider = "",
  } = params;

  // Explicit user override (syncStrength >= 2.0 forces LatentSync even on tricky framings or S2V outputs)
  if (syncStrength >= 2.0) {
    return { shouldRun: true, reason: "用户高强度口型参数强制启用 LatentSync" };
  }

  // Upstream Wan 2.2 S2V already generated full speaking mouth + emotional facial performance natively from audio!
  if (/wan22-s2v/i.test(upstreamProvider)) {
    return {
      shouldRun: false,
      reason: "上游已由 Wan 2.2 S2V 14B 原生音频驱动完成口型与面部演戏，无损直通避免二次贴嘴模糊",
    };
  }

  if (shotSpec && shotSpec.needsLipSync === false) {
    return { shouldRun: false, reason: "分镜标记为非对白/画外音镜头（needsLipSync=false），直出原画+配音" };
  }

  const hay = `${shotSpec?.shotSize ?? ""} ${shotSpec?.cameraAngle ?? ""} ${shotSpec?.visualPrompt ?? ""} ${visualPrompt}`;

  // Only skip truly non-face shots (extreme wide establishing, pure scenery, back-of-head / silhouette).
  // Do NOT skip regular speaking shots or confrontations so characters actually talk!
  if (/(大远景|纯空镜|空镜|背影|背对镜头|后脑勺|剪影)/.test(hay)) {
    return {
      shouldRun: false,
      reason: "检测到纯空镜/大远景/背影镜头（无正面人脸），跳过 LatentSync 避免糊脸贴片",
    };
  }

  return {
    shouldRun: true,
    reason: "包含台词人物画面，启用 LatentSync 1.6 精准口型同步",
  };
}

/**
 * Extracts the exact final frame from a generated video (e.g. ComfyUI Wan2.2 / LTX-2 MP4)
 * so downstream shots can perform genuine First-Last Frame Chaining for visual continuity.
 */
export async function extractLastFrameFromVideo(params: {
  videoUrl: string;
  contentHash: string;
}): Promise<string | undefined> {
  const videoPath = resolveLocalMediaPath(params.videoUrl);
  if (!videoPath) return undefined;
  try {
    await fs.access(videoPath);
  } catch {
    return undefined;
  }

  await fs.mkdir(GENERATED_DIR, { recursive: true });
  const lastFrameName = `comfy_last_${params.contentHash.slice(0, 12)}.jpg`;
  const lastFramePath = path.join(GENERATED_DIR, lastFrameName);

  try {
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-sseof",
        "-0.10",
        "-i",
        videoPath,
        "-vframes",
        "1",
        "-q:v",
        "2",
        lastFramePath,
      ],
      { timeout: 12_000, windowsHide: true }
    );
    return `/api/media/${lastFrameName}`;
  } catch {
    return undefined;
  }
}
