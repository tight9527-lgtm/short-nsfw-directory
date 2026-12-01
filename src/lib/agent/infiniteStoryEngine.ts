import { z } from "zod";
import type {
  CharacterAsset,
  PropAsset,
  RuntimeSettings,
  SceneAsset,
  SceneBlockMeta,
  SegmentCameraCue,
  ShotSpec,
  WorkflowEdge,
  WorkflowNode,
  WorldContextBible,
  WorldStateLedger,
} from "@/types/workflow";
import { getDirectorPreset } from "@/lib/directors/presets";
import { callOpenAICompatibleJSON } from "@/lib/engine/adapters/llm";
import { sanitizePromptExcerpt } from "@/lib/agent/bookIndexer";
import {
  advanceWorldStateLedger,
  createInitialWorldStateLedger,
  formatLedgerForDirectorPrompt,
} from "./worldStateLedger";

const SCENE_BLOCK_SHOTS_SCHEMA = z.object({
  blockTitle: z.string().min(1).default("剧情续演场次"),
  blockSummary: z.string().min(1).default("承接上场因果继续推进剧情"),
  newProps: z
    .array(
      z.object({
        name: z.string().min(1),
        alias: z.string().min(1),
        category: z
          .enum(["product", "prop", "document", "accessory", "vehicle"])
          .catch("prop"),
        materialSpec: z.string().min(2),
        description: z.string().min(2),
      })
    )
    .default([]),
  shots: z
    .array(
      z.object({
        title: z.string().min(1),
        shotSize: z.enum(["特写", "近景", "中景", "全景", "航拍"]).catch("近景"),
        cameraMove: z
          .enum(["推镜", "拉镜", "左摇", "右摇", "环绕", "固定"])
          .catch("推镜"),
        sceneAlias: z.string().optional(),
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
        emotion: z
          .enum(["冷静", "愤怒", "低语", "惊愕", "悲伤", "暧昧张力"])
          .catch("冷静"),
        characterAliases: z.array(z.string()).default([]),
        characterOutfits: z.record(z.string()).optional(),
        propAliases: z.array(z.string()).optional(),
        propStates: z.record(z.string()).optional(),
        cameraAnglePreset: z
          .enum([
            "front",
            "side_45",
            "over_shoulder",
            "high_angle",
            "low_angle",
            "prop_insert",
          ])
          .optional(),
        continuityMode: z
          .enum(["cut", "extend_single_shot", "flf2v_bridge"])
          .optional(),
        cameraSpeed: z.number().min(0.2).max(2.0).optional(),
        estimatedDurationSec: z.number().min(3).max(60).catch(8.0),
      })
    )
    .min(1)
    .max(16),
});

const PROP_ACCENTS = ["#F59E0B", "#06B6D4", "#EC4899", "#10B981", "#A855F7"];
const STEP_SIZE_ALT: ShotSpec["shotSize"][] = ["近景", "特写", "中景", "全景"];

function buildDefaultSegmentSchedule(totalSec: number): SegmentCameraCue[] {
  const segCount = Math.max(1, Math.ceil(totalSec / 4.8));
  if (segCount <= 1) return [];
  return Array.from({ length: segCount }, (_, idx) => {
    if (idx === 0) {
      return {
        segmentIndex: idx,
        cameraMove: "固定",
        promptNote: "稳镜建立空间站位与人物眼神焦点，口型清晰自然",
      };
    }
    if (idx === segCount - 1 && segCount >= 3) {
      return {
        segmentIndex: idx,
        cameraMove: "固定",
        promptNote: "推到位后稳住近景微表情，承接情绪金句落定",
      };
    }
    return {
      segmentIndex: idx,
      cameraMove: "推镜",
      promptNote: "35mm 电影缓慢平稳前推接近人物眼部与核心情绪张力",
    };
  });
}

/**
 * Deterministic Director Cut vs Push-In Planner:
 * - Long single-speaker beats (> 9s) -> `extend_single_shot` with paced push-in `segmentCameraSchedule`
 * - Speaker swaps on adjacent shots -> `cut` + `l_cut` audio bridge (0.35s) + 180-deg eyeline axis lock
 * - Action hand-off onto key prop -> `prop_insert` angle preset or `flf2v_bridge`
 * - Eliminates consecutive same-shotSize hard cuts across scene blocks
 */
export function planDirectorCutVsPushIn(
  shots: ShotSpec[],
  prevLedger?: WorldStateLedger
): ShotSpec[] {
  let prevShotSize: ShotSpec["shotSize"] | undefined = prevLedger?.lastShotSize;
  let prevSpeaker: string | undefined;

  return shots.map((raw, idx) => {
    const next: ShotSpec = { ...raw };
    const dur = Math.max(3, Number(next.estimatedDurationSec) || 8);
    next.estimatedDurationSec = Number(dur.toFixed(1));

    const speaker = next.characterAliases[0];
    const hasProps = (next.propAliases?.length ?? 0) > 0;
    const isSpeakerSwap = Boolean(prevSpeaker && speaker && prevSpeaker !== speaker);
    const isLongSingleShot =
      dur >= 9.5 && Boolean(next.dialogue?.trim()) && !isSpeakerSwap;

    // 1) Decide continuityMode if not explicitly forced
    if (!next.continuityMode) {
      if (isLongSingleShot) {
        next.continuityMode = "extend_single_shot";
      } else if (
        hasProps &&
        idx > 0 &&
        /拿|拿起|握住|递|推近|展示|特写|瓶|表|盒|协议|戒指/.test(
          `${next.title} ${next.characterAction ?? ""} ${next.visualPrompt}`
        )
      ) {
        next.continuityMode = "prop_insert" === next.cameraAnglePreset ? "flf2v_bridge" : "cut";
        next.cameraAnglePreset = next.cameraAnglePreset ?? "prop_insert";
        if (next.shotSize !== "特写") {
          next.shotSize = "特写";
        }
      } else {
        next.continuityMode = "cut";
      }
    }

    // 2) Assign paced camera schedule for unbounded extended single shots
    if (next.continuityMode === "extend_single_shot") {
      if (!next.segmentCameraSchedule || next.segmentCameraSchedule.length === 0) {
        next.segmentCameraSchedule = buildDefaultSegmentSchedule(dur);
      }
      next.cameraSpeed = next.cameraSpeed ?? 0.55;
    } else {
      next.cameraSpeed = next.cameraSpeed ?? (next.cameraMove === "固定" ? 0.35 : 0.55);
    }

    // 3) Audio Bridge: smooth out hard dialogue cuts with L-Cut / J-Cut
    if (!next.audioBridge) {
      if (isSpeakerSwap) {
        next.audioBridge = "l_cut";
        next.audioBridgeSec = 0.35;
      } else if (idx > 0 && next.continuityMode === "cut") {
        next.audioBridge = "j_cut";
        next.audioBridgeSec = 0.3;
      } else {
        next.audioBridge = "none";
      }
    }

    // 4) Prevent consecutive identical shot sizes across hard cuts
    if (prevShotSize && prevShotSize === next.shotSize) {
      const alt = STEP_SIZE_ALT.find((s) => s !== prevShotSize) ?? "近景";
      next.shotSize = alt;
    }

    // 5) Enforce 180-degree spatial eyeline consistency from previous ledger
    if (prevLedger && speaker) {
      const charState = prevLedger.characterStates[speaker];
      if (
        charState &&
        charState.facingDirection !== "front" &&
        (!next.spatialBlocking || !/朝左|朝右/.test(next.spatialBlocking))
      ) {
        const dirText =
          charState.facingDirection === "right" ? "朝画面右侧" : "朝画面左侧";
        next.spatialBlocking = next.spatialBlocking
          ? `@${speaker} 保持连戏站位（${dirText}），${next.spatialBlocking}`
          : `@${speaker} 严格保持上一场180度视线轴线（${dirText}），动作重心连贯`;
      }
    }

    prevShotSize = next.shotSize;
    prevSpeaker = speaker;
    return next;
  });
}

function extractInlinePropCandidates(
  storyText: string,
  existingProps: PropAsset[]
): PropAsset[] {
  const existingSet = new Set(existingProps.map((p) => p.alias.toLowerCase()));
  const created: PropAsset[] = [];

  // 1) Explicit `$prop` mentions written by director/user
  const explicitMatches = Array.from(storyText.matchAll(/\$([\p{L}\p{N}_-]{2,16})/gu)).map(
    (m) => m[1]
  );
  // 2) Auto-spot recurring commercial / dramatic props if none explicitly declared
  const autoRegex =
    /(?:手里的|手中的|拿出|递出|戴上|拿起|举起|桌上的|打开)([\u4e00-\u9fa5]{2,8}(?:香水瓶|腕表|戒指|U盘|录音笔|钥匙|合同|协议|咖啡杯|礼盒|手机|箱包|瓶|杯|信))/g;
  const autoMatches = Array.from(storyText.matchAll(autoRegex)).map((m) => m[1]);

  for (const raw of Array.from(new Set([...explicitMatches, ...autoMatches])).slice(0, 3)) {
    const clean = raw.trim();
    if (!clean || existingSet.has(clean.toLowerCase())) continue;
    existingSet.add(clean.toLowerCase());
    created.push({
      id: `prop_auto_${Date.now().toString(36)}_${created.length + 1}`,
      alias: clean,
      name: clean,
      category: /瓶|礼盒|表|杯|包/.test(clean) ? "product" : "prop",
      materialSpec: `${clean}，真实金属/玻璃或高定材质表面微反光，固定几何比例与统一配色，无多余杂标`,
      description: `剧情关键物件「${clean}」，跨镜头严格锁定外观质感与手掌持握比例`,
      referenceImages: [],
      states: [
        {
          id: `st_${created.length + 1}_default`,
          name: "常规状态",
          description: `${clean} 完整呈现在光线焦点中`,
        },
        {
          id: `st_${created.length + 1}_active`,
          name: "使用中",
          description: `${clean} 被主角手持展示或已打开状态`,
        },
      ],
      accentColor: PROP_ACCENTS[(existingProps.length + created.length) % PROP_ACCENTS.length],
    });
  }
  return created;
}

function buildDeterministicBlockShots(params: {
  storyChunk: string;
  startingShotIndex: number;
  sceneBlockId: string;
  ledger: WorldStateLedger;
  characters: CharacterAsset[];
  scenes: SceneAsset[];
  props: PropAsset[];
  directorStyleId?: string;
}): ShotSpec[] {
  const cleanText = sanitizePromptExcerpt(params.storyChunk);
  const sentences = cleanText
    .split(/(?<=[。！？!?\n])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);
  const units = sentences.length > 0 ? sentences : [cleanText || "剧情推进"];
  const shotCount = Math.min(8, Math.max(3, Math.ceil(units.length / 1.5)));

  const director = getDirectorPreset(params.directorStyleId);
  const activeScene =
    params.scenes.find((s) => s.alias === params.ledger.currentSceneAlias) ??
    params.scenes[0] ?? {
      id: "scene_cont",
      alias: params.ledger.currentSceneAlias || "主场景",
      name: params.ledger.currentSceneAlias || "主场景",
      environment: "电影级连续空间",
      lighting: params.ledger.currentLightingAnchor,
      cameraNotes: "35mm",
      styleTags: "cinematic",
      accentColor: "#06B6D4",
    };

  const shotSizes: ShotSpec["shotSize"][] = ["中景", "近景", "特写", "近景", "全景"];
  const cameraMoves: ShotSpec["cameraMove"][] = ["推镜", "左摇", "固定", "推镜", "拉镜"];
  const emotions: ShotSpec["emotion"][] = ["冷静", "暧昧张力", "低语", "愤怒", "惊愕"];

  const out: ShotSpec[] = [];
  for (let i = 0; i < shotCount; i++) {
    const unit = units[i % units.length];
    const quotes = Array.from(unit.matchAll(/[“「『"]([^”」』"\n]{2,80})[”」』"]/g)).map(
      (m) => m[1].trim()
    );
    const dialogue = quotes[0] || unit.replace(/[“”「」]/g, "").slice(0, 64);

    const mentionedChars = params.characters
      .filter((c) => unit.includes(c.alias) || unit.includes(c.name))
      .map((c) => c.alias);
    const charAliases =
      mentionedChars.length > 0
        ? mentionedChars
        : params.characters.length > 0
          ? [params.characters[i % params.characters.length].alias]
          : ["林风"];

    const mentionedProps = params.props
      .filter((p) => unit.includes(p.alias) || unit.includes(`$${p.alias}`))
      .map((p) => p.alias);
    const propAliases =
      mentionedProps.length > 0
        ? mentionedProps
        : i === Math.floor(shotCount / 2) && params.props[0]
          ? [params.props[0].alias]
          : [];

    const charOutfits: Record<string, string> = {};
    for (const cAlias of charAliases) {
      const ledgerOutfit = params.ledger.characterStates[cAlias]?.outfitName;
      if (ledgerOutfit) charOutfits[cAlias] = ledgerOutfit;
    }

    const isLongMonologue = i === 1 && dialogue.length >= 22;
    const estDur = isLongMonologue
      ? 12.0
      : Number(Math.max(5.0, Math.min(10.0, dialogue.length * 0.25 + 2.2)).toFixed(1));
    const shotSize = propAliases.length > 0 && i === Math.floor(shotCount / 2)
      ? "特写"
      : shotSizes[i % shotSizes.length];
    const cameraMove = isLongMonologue ? "推镜" : cameraMoves[i % cameraMoves.length];
    const emotion = emotions[i % emotions.length];
    const charMentions = charAliases.map((a) => `@${a}`).join(" 与 ");
    const propMentions = propAliases.map((p) => `$${p}`).join(" 与 ");

    out.push({
      id: `shot_${params.startingShotIndex + i}`,
      shotIndex: params.startingShotIndex + i,
      title: unit.replace(/[“”「」，。！？\s]/g, "").slice(0, 12) || `续演镜头 ${params.startingShotIndex + i}`,
      shotSize,
      cameraMove,
      sceneAlias: activeScene.alias,
      sceneSetting: `${activeScene.environment}；${params.ledger.currentLightingAnchor}`,
      cameraAngle: shotSize === "特写" ? "特写锁焦点构图" : "平视三分法对切构图",
      lensSpec: shotSize === "特写" ? "85mm T1.4 浅景深" : "35mm T1.8 电影定焦",
      lightingSpec: params.ledger.currentLightingAnchor,
      microExpression: `眼神紧随台词，微表情贴合情绪「${emotion}」自然变化`,
      characterAction: `承接「${params.ledger.lastShotEndPose}」，执行情节：${unit.slice(0, 56)}`,
      spatialBlocking: `${charMentions} 延续上一场站位与视线朝向${propMentions ? `，手部精准交互 ${propMentions}` : ""}`,
      environmentDetails: activeScene.environment,
      physicalState: "服装、发丝与道具物理状态严格承接前序场次账本",
      visualPrompt: `${shotSize}，#${activeScene.alias}，${charMentions}${propMentions ? `，${propMentions}` : ""}，${unit.slice(0, 72)}，${params.ledger.currentLightingAnchor}`,
      motionPrompt: `${charMentions} 自然说话微表情配合连续肢体动作，摄影机 ${cameraMove} 平稳推进，服装与道具零变形`,
      dialogue,
      emotion,
      characterAliases: charAliases,
      characterOutfits: charOutfits,
      propAliases,
      cameraAnglePreset: propAliases.length > 0 && shotSize === "特写" ? "prop_insert" : undefined,
      continuityMode: isLongMonologue ? "extend_single_shot" : "cut",
      sceneBlockId: params.sceneBlockId,
      needsLipSync: Boolean(dialogue.trim()),
      transitionToNext: director?.preferredTransition ?? "cut",
      estimatedDurationSec: estDur,
    });
  }

  return out;
}

/**
 * Unbounded Plot-Driven Scene Block Generator:
 * Consumes the persistent `WorldStateLedger` + Tri-Bible (Characters @, Scenes #, Props $) +
 * new plot text, generates the next block of shots with Director Cut-vs-PushIn pacing,
 * materializes appendable DAG nodes/edges positioned seamlessly below existing blocks,
 * and returns the updated ledger for infinite further extension.
 */
export async function generateNextSceneBlock(params: {
  storyText: string;
  worldStateLedger?: WorldStateLedger;
  characters: CharacterAsset[];
  scenes: SceneAsset[];
  props: PropAsset[];
  worldContext?: WorldContextBible | null;
  existingNodes: WorkflowNode[];
  existingShotCount: number;
  sceneBlockIndex: number;
  aspectRatio?: "9:16" | "16:9";
  enableLipSync?: boolean;
  settings?: RuntimeSettings;
}): Promise<{
  sceneBlock: SceneBlockMeta;
  newShots: ShotSpec[];
  newProps: PropAsset[];
  newNodes: WorkflowNode[];
  newEdges: WorkflowEdge[];
  updatedLedger: WorldStateLedger;
}> {
  const baseLedger =
    params.worldStateLedger ??
    createInitialWorldStateLedger({
      characters: params.characters,
      scenes: params.scenes,
      props: params.props,
    });

  const sceneBlockId = `block_${params.sceneBlockIndex}_${Date.now().toString(36)}`;
  const extractedProps = extractInlinePropCandidates(params.storyText, params.props);
  let allProps = [...params.props, ...extractedProps];

  let blockTitle = `第 ${params.sceneBlockIndex} 场续演`;
  let blockSummary = params.storyText.replace(/\s+/g, " ").trim().slice(0, 90) || blockTitle;
  let rawShots: ShotSpec[] | null = null;

  if (
    params.settings?.mode === "live" &&
    params.settings.llm.baseUrl &&
    params.settings.llm.apiKey
  ) {
    try {
      const ledgerPrompt = formatLedgerForDirectorPrompt(baseLedger);
      const charMenu = params.characters.map((c) => `@${c.alias}(${c.role})`).join("、");
      const sceneMenu = params.scenes.map((s) => `#${s.alias}`).join("、");
      const propMenu = allProps.map((p) => `$${p.alias}`).join("、");
      const llmRes = await callOpenAICompatibleJSON({
        settings: params.settings.llm,
        schema: SCENE_BLOCK_SHOTS_SCHEMA,
        systemPrompt: `你是支持无限时长连续剧与长剧情广告的影视执行导演。严格承接世界状态账本，杜绝穿帮/失忆/越轴/换道具外观。
角色库：${charMenu || "无"}；场景库：${sceneMenu || "无"}；道具库：${propMenu || "无"}。
导演调度规则：
1. 若某人物连续阐述或独白需要情绪慢推，设 continuityMode="extend_single_shot" 并给 9-25s；
2. 若换人正反打，设 continuityMode="cut" 且相邻镜头景别必须跨级（禁止同景别连切）；
3. 提及核心道具时务必在 propAliases 填入道具别名，关键特写设 cameraAnglePreset="prop_insert"。
只返回 JSON。`,
        userPrompt: `${ledgerPrompt}\n\n【本场新增剧情输入】\n${params.storyText}`,
      });

      if (llmRes.newProps.length > 0) {
        const known = new Set(allProps.map((p) => p.alias.toLowerCase()));
        for (const np of llmRes.newProps) {
          const cleanAlias = np.alias.replace(/^\$/, "").trim();
          if (!cleanAlias || known.has(cleanAlias.toLowerCase())) continue;
          known.add(cleanAlias.toLowerCase());
          const item: PropAsset = {
            id: `prop_llm_${Date.now().toString(36)}_${extractedProps.length + 1}`,
            alias: cleanAlias,
            name: np.name,
            category: np.category,
            materialSpec: np.materialSpec,
            description: np.description,
            referenceImages: [],
            accentColor: PROP_ACCENTS[allProps.length % PROP_ACCENTS.length],
          };
          extractedProps.push(item);
          allProps = [...allProps, item];
        }
      }
      blockTitle = llmRes.blockTitle || blockTitle;
      blockSummary = llmRes.blockSummary || blockSummary;
      rawShots = llmRes.shots.map((sh, idx) => ({
        ...sh,
        id: `shot_${params.existingShotCount + idx + 1}`,
        shotIndex: params.existingShotCount + idx + 1,
        sceneBlockId,
        needsLipSync: Boolean(sh.dialogue?.trim()),
      })) as ShotSpec[];
    } catch {
      rawShots = null;
    }
  }

  if (!rawShots) {
    rawShots = buildDeterministicBlockShots({
      storyChunk: params.storyText,
      startingShotIndex: params.existingShotCount + 1,
      sceneBlockId,
      ledger: baseLedger,
      characters: params.characters,
      scenes: params.scenes,
      props: allProps,
      directorStyleId: params.worldContext?.directorStyleId,
    });
  }

  // Re-index deterministically & apply adaptive Cut vs Push-In rules
  const indexedShots = rawShots.map((s, idx) => ({
    ...s,
    id: `shot_${params.existingShotCount + idx + 1}`,
    shotIndex: params.existingShotCount + idx + 1,
    sceneBlockId,
  }));
  const plannedShots = planDirectorCutVsPushIn(indexedShots, baseLedger);

  const updatedLedger = advanceWorldStateLedger(
    baseLedger,
    plannedShots,
    blockSummary,
    params.characters,
    params.scenes,
    allProps
  );

  // Materialize appendable DAG nodes/edges wired into existing Character & Timeline nodes
  const timelineNode = params.existingNodes.find((n) => n.data.nodeType === "timeline");
  const tlId = timelineNode?.id;
  const charNodeIdByAlias = new Map<string, string>();
  let maxY = 0;
  for (const n of params.existingNodes) {
    if (n.position.y > maxY) maxY = n.position.y;
    if (n.data.nodeType === "character") {
      charNodeIdByAlias.set(n.data.alias, n.id);
    }
  }
  const baseY = maxY + 420;
  const blockCode = `B${params.sceneBlockIndex}`;
  const aspectRatio = params.aspectRatio ?? "9:16";
  const newNodes: WorkflowNode[] = [];
  const newEdges: WorkflowEdge[] = [];

  plannedShots.forEach((shot, i) => {
    const num = shot.shotIndex;
    const rowY = baseY + i * 380;
    const pfx = `${blockCode}_s${num}`;
    const t2iId = `${pfx}_t2i`;
    const ttsId = `${pfx}_tts`;
    const i2vId = `${pfx}_i2v`;

    newNodes.push(
      {
        id: t2iId,
        type: "t2i",
        position: { x: 460, y: rowY },
        data: {
          label: `${blockCode} S${num} 关键帧 · ${shot.shotSize}`,
          nodeType: "t2i",
          status: "idle",
          progress: 0,
          shotIndex: num,
          prompt: shot.visualPrompt,
          negativePrompt: "low quality, deformed face, deformed hands, watermark",
          model: "sandbox-flux",
          aspectRatio,
          seed: 710000 + num * 37,
          steps: 24,
          loraStrength: 0.78,
          characterOutfits: shot.characterOutfits,
          propAliases: shot.propAliases,
          propStates: shot.propStates,
          cameraAnglePreset: shot.cameraAnglePreset,
          sceneBlockId,
        },
      },
      {
        id: ttsId,
        type: "tts",
        position: { x: 460, y: rowY + 185 },
        data: {
          label: `${blockCode} S${num} 配音 · @${shot.characterAliases[0] ?? "旁白"}`,
          nodeType: "tts",
          status: "idle",
          progress: 0,
          shotIndex: num,
          dialogue: shot.dialogue,
          speakerAlias: shot.characterAliases[0] ?? params.characters[0]?.alias ?? "旁白",
          emotion: shot.emotion,
          speed: 1.0,
          provider: "local-speech",
        },
      },
      {
        id: i2vId,
        type: "i2v",
        position: { x: 840, y: rowY },
        data: {
          label: `${blockCode} S${num} 视频 · ${shot.cameraMove}`,
          nodeType: "i2v",
          status: "idle",
          progress: 0,
          shotIndex: num,
          prompt: shot.motionPrompt || shot.visualPrompt,
          model: "sandbox-wan22",
          cameraMove: shot.cameraMove,
          durationSec: shot.estimatedDurationSec,
          fps: 24,
          seed: 820000 + num * 53,
          useLightningLora: true,
          continuityMode: shot.continuityMode,
          cameraSpeed: shot.cameraSpeed,
          segmentCameraSchedule: shot.segmentCameraSchedule,
          audioBridge: shot.audioBridge,
          audioBridgeSec: shot.audioBridgeSec,
          sceneBlockId,
        },
      }
    );

    newEdges.push(
      {
        id: `e_${t2iId}_${i2vId}`,
        source: t2iId,
        sourceHandle: "out_image",
        target: i2vId,
        targetHandle: "in_image",
        data: { portType: "image" },
      },
      {
        id: `e_${ttsId}_${i2vId}`,
        source: ttsId,
        sourceHandle: "out_audio",
        target: i2vId,
        targetHandle: "in_audio",
        data: { portType: "audio" },
      }
    );

    for (const alias of shot.characterAliases) {
      const cid = charNodeIdByAlias.get(alias);
      if (cid) {
        newEdges.push({
          id: `e_${cid}_${t2iId}`,
          source: cid,
          sourceHandle: "out_asset",
          target: t2iId,
          targetHandle: "in_asset",
          data: { portType: "asset" },
        });
      }
    }

    let tailId = i2vId;
    if (params.enableLipSync !== false && shot.dialogue.trim()) {
      const lipId = `${pfx}_lipsync`;
      newNodes.push({
        id: lipId,
        type: "lipsync",
        position: { x: 1200, y: rowY },
        data: {
          label: `${blockCode} S${num} 口型同步 (LatentSync)`,
          nodeType: "lipsync",
          status: "idle",
          progress: 0,
          model: "comfy-latentsync",
          syncStrength: 1.5,
          enhanceFace: true,
        },
      });
      newEdges.push(
        {
          id: `e_${tailId}_${lipId}`,
          source: tailId,
          sourceHandle: "out_video",
          target: lipId,
          targetHandle: "in_video",
          data: { portType: "video" },
        },
        {
          id: `e_${ttsId}_${lipId}`,
          source: ttsId,
          sourceHandle: "out_audio",
          target: lipId,
          targetHandle: "in_audio",
          data: { portType: "audio" },
        }
      );
      tailId = lipId;
    }

    if (tlId) {
      newEdges.push({
        id: `e_${tailId}_${tlId}`,
        source: tailId,
        sourceHandle: "out_video",
        target: tlId,
        targetHandle: "in_video",
        data: { portType: "video" },
      });
    }
  });

  const blockDurationSec = Number(
    plannedShots.reduce((s, sh) => s + sh.estimatedDurationSec, 0).toFixed(1)
  );
  const sceneBlock: SceneBlockMeta = {
    id: sceneBlockId,
    blockIndex: params.sceneBlockIndex,
    title: blockTitle,
    sceneAlias: updatedLedger.currentSceneAlias,
    shotCount: plannedShots.length,
    estimatedDurationSec: blockDurationSec,
    summary: blockSummary,
    createdAt: new Date().toISOString(),
  };

  return {
    sceneBlock,
    newShots: plannedShots,
    newProps: extractedProps,
    newNodes,
    newEdges,
    updatedLedger,
  };
}
