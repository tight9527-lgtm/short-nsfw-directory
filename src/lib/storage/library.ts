import fs from "fs/promises";
import path from "path";
import type {
  GlobalAssetLibrary,
  GlobalCameraPreset,
  GlobalCharacterCard,
  GlobalLibraryKind,
  GlobalLoraAsset,
} from "@/types/library";
import { evaluateSafetyGuardrail } from "@/lib/engine/guardrail";

const LIBRARY_DIR = path.join(process.cwd(), "data", "library");
const LIBRARY_FILE = path.join(LIBRARY_DIR, "global-library.json");

function createSeedLibrary(): GlobalAssetLibrary {
  const now = new Date().toISOString();
  return {
    version: 1,
    updatedAt: now,
    characters: [
      {
        id: "gchar_linfeng",
        name: "林风",
        alias: "林风",
        role: "男主 · 赛博义体侦探",
        appearance: "东方虚拟男性，轮廓冷峻分明，微湿黑发，右眼银蓝义体微光",
        outfit: "深灰高领防雨机能风衣，金属扣战术肩带",
        styleTags: "neo-noir cyberpunk portrait, wet reflections, anamorphic 8k",
        loraName: "linfeng_cyber_v1.safetensors",
        voiceId: "cosy_male_deep_01",
        accentColor: "#38BDF8",
        referenceImages: [],
        tags: ["赛博", "冷峻男主", "悬疑"],
        sourceProjectName: "官方预置资产",
        usageCount: 3,
        syntheticOnly: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "gchar_suli",
        name: "苏璃",
        alias: "苏璃",
        role: "女主 · 冷艳情报黑客",
        appearance: "东方虚拟女性，冷冽猫系电眼，齐肩银黑挑染短发，红唇微勾",
        outfit: "修身酒红哑光皮衣，暗银全息耳骨夹",
        styleTags: "cinematic portrait, neon rim light, high fashion noir, 8k",
        loraName: "suli_noir_v1.safetensors",
        voiceId: "fish_female_velvet_02",
        accentColor: "#F43F5E",
        referenceImages: [],
        tags: ["冷艳女主", "反转", "都市暗黑"],
        sourceProjectName: "官方预置资产",
        usageCount: 4,
        syntheticOnly: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "gchar_shenmo",
        name: "沈墨",
        alias: "沈墨",
        role: "男主 · 仙侠冷面剑尊",
        appearance: "东方仙侠虚拟男性，剑眉星目，玄黑长发以玉冠束起，额间淡金剑印",
        outfit: "月白暗纹修身广袖道袍，玄铁暗金护腕",
        styleTags: "oriental xianxia cinema, flowing silk, volumetric clouds, 8k",
        loraName: "shenmo_xianxia_v2.safetensors",
        voiceId: "cosy_male_ancient_03",
        accentColor: "#A855F7",
        referenceImages: [],
        tags: ["古风", "仙侠", "高冷剑修"],
        sourceProjectName: "官方预置资产",
        usageCount: 2,
        syntheticOnly: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    loras: [
      {
        id: "glora_wan22_lightning",
        name: "Wan 2.2 4-Step Lightning 极速蒸馏",
        fileName: "wan22_lightning_4step.safetensors",
        baseModel: "wan22-14b",
        category: "motion",
        recommendedStrength: 1.0,
        triggerWords: "smooth cinematic motion, natural physics",
        description: "将 Wan 2.2 14B 推理从 20 步压缩至 4 步，单镜算力成本降低约 5 倍，适合 Draft 快速试错与大批量短剧生产。",
        tags: ["降本5x", "Wan2.2", "极速"],
        usageCount: 12,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "glora_flux_noir_rain",
        name: "电影霓虹雨夜氛围光影 (Flux)",
        fileName: "cinematic_noir_rain_flux.safetensors",
        baseModel: "flux-dev",
        category: "lighting",
        recommendedStrength: 0.75,
        triggerWords: "neo-noir rain, wet asphalt reflections, cyan magenta rim light",
        description: "强化竖屏都市悬疑/情感短剧的冷暖双色霓虹轮廓光与雨水折射质感。",
        tags: ["霓虹雨夜", "Flux", "电影光影"],
        usageCount: 7,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "glora_flux_skin_detail",
        name: "影院级东方人像微距肤质 (Flux)",
        fileName: "film_skin_detail_flux.safetensors",
        baseModel: "flux-dev",
        category: "style",
        recommendedStrength: 0.65,
        triggerWords: "35mm film grain, realistic skin texture, shallow depth of field",
        description: "消除塑料 AI 感，显著提升 9:16 竖屏特写镜头的眼神光、发丝与胶片质感。",
        tags: ["去AI感", "特写", "胶片"],
        usageCount: 9,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "glora_xianxia_silk",
        name: "新国风仙侠衣袂飘动与灵雾",
        fileName: "oriental_xianxia_cloth_v2.safetensors",
        baseModel: "wan22-14b",
        category: "style",
        recommendedStrength: 0.8,
        triggerWords: "flowing silk robe, ethereal mist, golden sword aura",
        description: "专攻古风仙侠/玄幻漫剧的长袍布料物理飘动与体积光云海效果。",
        tags: ["古风", "仙侠", "布料物理"],
        usageCount: 5,
        createdAt: now,
        updatedAt: now,
      },
    ],
    cameraPresets: [
      {
        id: "gcam_3s_hook",
        name: "前3秒黄金钩子 · 骤推眼神特写",
        category: "hook",
        shotSize: "特写",
        cameraMove: "推镜",
        durationSec: 3.2,
        promptTemplate: "极速平滑推轨至角色眼神大特写，浅景深霓虹散景，情绪瞬间拉满，微短剧黄金3秒强吸睛开场",
        lightingHint: "强轮廓逆光 + 瞳孔高光点",
        useLightningLora: true,
        tags: ["黄金3秒", "强钩子", "特写"],
        usageCount: 11,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "gcam_ots_tension",
        name: "双人高张力对峙 · 过肩慢推",
        category: "dialogue",
        shotSize: "近景",
        cameraMove: "推镜",
        durationSec: 4.5,
        promptTemplate: "电影感过肩近景构图，前景人物肩部虚化，焦点牢牢锁定对面人物微表情变化，镜头缓慢压近制造暧昧与压迫感",
        lightingHint: "侧逆伦勃朗光 + 冷暖眼神反差",
        useLightningLora: true,
        tags: ["对手戏", "拉扯感", "近景"],
        usageCount: 8,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "gcam_360_orbit",
        name: "高燃反转名场面 · 环绕运镜",
        category: "action",
        shotSize: "中景",
        cameraMove: "环绕",
        durationSec: 5.0,
        promptTemplate: "低机位 180 度电影环绕跟拍，衣摆与雨滴/光尘在慢动作中飞扬，背景光影高速流转，高潮反转极具史诗冲击力",
        lightingHint: "动态体积光 + 耀斑扫光",
        useLightningLora: false,
        tags: ["名场面", "环绕", "高潮反转"],
        usageCount: 6,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "gcam_establish_aerial",
        name: "开篇世界观定场 · 缓拉全景",
        category: "atmosphere",
        shotSize: "全景",
        cameraMove: "拉镜",
        durationSec: 4.0,
        promptTemplate: "24mm 广角宏大定场全景，镜头由主体缓缓后拉展现完整建筑空间、气象雾气与城市/宗门纵深层次",
        lightingHint: "大气透视纵深光 + 远景高光点缀",
        useLightningLora: true,
        tags: ["定场", "全景", "世界观"],
        usageCount: 5,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "gcam_cliffhanger",
        name: "集尾悬念卡点 · 骤停凝视",
        category: "cliffhanger",
        shotSize: "特写",
        cameraMove: "固定",
        durationSec: 3.0,
        promptTemplate: "紧凑正中构图骤然定格，角色猛然抬头直视镜头，阴影半遮面庞，悬疑未完待续感拉满",
        lightingHint: "高反差明暗切割阴影",
        useLightningLora: true,
        tags: ["卡点悬念", "结尾钩子", "固定"],
        usageCount: 9,
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

export async function loadGlobalLibrary(): Promise<GlobalAssetLibrary> {
  await fs.mkdir(LIBRARY_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(LIBRARY_FILE, "utf-8");
    const parsed = JSON.parse(raw) as Partial<GlobalAssetLibrary>;
    return {
      version: parsed.version ?? 1,
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
      characters: Array.isArray(parsed.characters) ? parsed.characters : [],
      loras: Array.isArray(parsed.loras) ? parsed.loras : [],
      cameraPresets: Array.isArray(parsed.cameraPresets)
        ? parsed.cameraPresets
        : [],
    };
  } catch {
    const seeded = createSeedLibrary();
    await saveGlobalLibrary(seeded);
    return seeded;
  }
}

export async function saveGlobalLibrary(
  lib: GlobalAssetLibrary
): Promise<GlobalAssetLibrary> {
  await fs.mkdir(LIBRARY_DIR, { recursive: true });
  const updated: GlobalAssetLibrary = {
    ...lib,
    updatedAt: new Date().toISOString(),
  };
  const tmpPath = `${LIBRARY_FILE}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(updated, null, 2), "utf-8");
  await fs.rename(tmpPath, LIBRARY_FILE);
  return updated;
}

export async function upsertGlobalCharacter(
  input: Omit<
    GlobalCharacterCard,
    "id" | "createdAt" | "updatedAt" | "usageCount" | "syntheticOnly"
  > & { id?: string; usageCount?: number }
): Promise<{ item: GlobalCharacterCard; library: GlobalAssetLibrary }> {
  const guard = evaluateSafetyGuardrail([
    input.name,
    input.alias,
    input.appearance,
    input.outfit,
    input.styleTags,
  ]);
  if (!guard.allowed) {
    throw new Error(guard.reason ?? "角色资产触发合规安全护栏");
  }

  const lib = await loadGlobalLibrary();
  const now = new Date().toISOString();
  const cleanAlias = input.alias.replace(/^@/, "").trim() || input.name.trim();
  const existing = lib.characters.find(
    (c) => (input.id && c.id === input.id) || c.alias === cleanAlias
  );

  const item: GlobalCharacterCard = existing
    ? {
        ...existing,
        ...input,
        id: existing.id,
        alias: cleanAlias,
        name: input.name.trim() || cleanAlias,
        syntheticOnly: true,
        updatedAt: now,
      }
    : {
        ...input,
        id: input.id || `gchar_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        alias: cleanAlias,
        name: input.name.trim() || cleanAlias,
        tags: input.tags ?? [],
        referenceImages: input.referenceImages ?? [],
        usageCount: input.usageCount ?? 0,
        syntheticOnly: true,
        createdAt: now,
        updatedAt: now,
      };

  const nextChars = existing
    ? lib.characters.map((c) => (c.id === existing.id ? item : c))
    : [item, ...lib.characters];

  const saved = await saveGlobalLibrary({ ...lib, characters: nextChars });
  return { item, library: saved };
}

export async function upsertGlobalLora(
  input: Omit<GlobalLoraAsset, "id" | "createdAt" | "updatedAt" | "usageCount"> & {
    id?: string;
    usageCount?: number;
  }
): Promise<{ item: GlobalLoraAsset; library: GlobalAssetLibrary }> {
  const lib = await loadGlobalLibrary();
  const now = new Date().toISOString();
  const existing = lib.loras.find(
    (l) => (input.id && l.id === input.id) || l.fileName === input.fileName.trim()
  );

  const item: GlobalLoraAsset = existing
    ? {
        ...existing,
        ...input,
        id: existing.id,
        fileName: input.fileName.trim(),
        updatedAt: now,
      }
    : {
        ...input,
        id: input.id || `glora_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        fileName: input.fileName.trim(),
        tags: input.tags ?? [],
        usageCount: input.usageCount ?? 0,
        createdAt: now,
        updatedAt: now,
      };

  const nextLoras = existing
    ? lib.loras.map((l) => (l.id === existing.id ? item : l))
    : [item, ...lib.loras];

  const saved = await saveGlobalLibrary({ ...lib, loras: nextLoras });
  return { item, library: saved };
}

export async function upsertGlobalCameraPreset(
  input: Omit<
    GlobalCameraPreset,
    "id" | "createdAt" | "updatedAt" | "usageCount"
  > & { id?: string; usageCount?: number }
): Promise<{ item: GlobalCameraPreset; library: GlobalAssetLibrary }> {
  const lib = await loadGlobalLibrary();
  const now = new Date().toISOString();
  const existing = lib.cameraPresets.find(
    (p) => (input.id && p.id === input.id) || p.name === input.name.trim()
  );

  const item: GlobalCameraPreset = existing
    ? {
        ...existing,
        ...input,
        id: existing.id,
        name: input.name.trim(),
        updatedAt: now,
      }
    : {
        ...input,
        id: input.id || `gcam_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        name: input.name.trim(),
        tags: input.tags ?? [],
        usageCount: input.usageCount ?? 0,
        createdAt: now,
        updatedAt: now,
      };

  const nextPresets = existing
    ? lib.cameraPresets.map((p) => (p.id === existing.id ? item : p))
    : [item, ...lib.cameraPresets];

  const saved = await saveGlobalLibrary({ ...lib, cameraPresets: nextPresets });
  return { item, library: saved };
}

export async function deleteGlobalLibraryItem(
  kind: GlobalLibraryKind,
  id: string
): Promise<GlobalAssetLibrary> {
  const lib = await loadGlobalLibrary();
  if (kind === "characters") {
    return saveGlobalLibrary({
      ...lib,
      characters: lib.characters.filter((c) => c.id !== id),
    });
  }
  if (kind === "loras") {
    return saveGlobalLibrary({
      ...lib,
      loras: lib.loras.filter((l) => l.id !== id),
    });
  }
  return saveGlobalLibrary({
    ...lib,
    cameraPresets: lib.cameraPresets.filter((p) => p.id !== id),
  });
}

export async function incrementGlobalLibraryUsage(
  kind: GlobalLibraryKind,
  id: string
): Promise<GlobalAssetLibrary> {
  const lib = await loadGlobalLibrary();
  const now = new Date().toISOString();
  if (kind === "characters") {
    return saveGlobalLibrary({
      ...lib,
      characters: lib.characters.map((c) =>
        c.id === id ? { ...c, usageCount: c.usageCount + 1, updatedAt: now } : c
      ),
    });
  }
  if (kind === "loras") {
    return saveGlobalLibrary({
      ...lib,
      loras: lib.loras.map((l) =>
        l.id === id ? { ...l, usageCount: l.usageCount + 1, updatedAt: now } : l
      ),
    });
  }
  return saveGlobalLibrary({
    ...lib,
    cameraPresets: lib.cameraPresets.map((p) =>
      p.id === id ? { ...p, usageCount: p.usageCount + 1, updatedAt: now } : p
    ),
  });
}
