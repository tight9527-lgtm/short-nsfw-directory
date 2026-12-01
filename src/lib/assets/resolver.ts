import type {
  CharacterAsset,
  CharacterOutfit,
  PropAsset,
  PropStateVariant,
  SceneAsset,
  WorldContextBible,
} from "@/types/workflow";
import { sha256Hex, stableStringify } from "@/lib/dag/hash";
import { getDirectorPreset } from "@/lib/directors/presets";

export interface ResolvedPromptPayload {
  rawPrompt: string;
  compiledPrompt: string;
  matchedAssets: CharacterAsset[];
  matchedAliases: string[];
  /** Resolved per-character active outfit for this shot (supports @alias[outfit] & characterOutfits map) */
  resolvedOutfits: Record<string, CharacterOutfit>;
  matchedScenes: SceneAsset[];
  matchedSceneAliases: string[];
  matchedProps: PropAsset[];
  matchedPropAliases: string[];
  /** Resolved per-prop physical state for this shot (supports $prop[state] & propStates map) */
  resolvedPropStates: Record<string, PropStateVariant>;
  loraList: string[];
  referenceImages: string[];
  assetDigest: string;
}

// Matches both `@林风` and `@林风[雨夜便衣]`
const CHAR_MENTION_REGEX = /@([\p{L}\p{N}_-]+)(?:\[([^\]]+)\])?/gu;
const SCENE_MENTION_REGEX = /#([\p{L}\p{N}_-]+)/gu;
// Matches both `$琥珀香水` and `$琥珀香水[已打开]`
const PROP_MENTION_REGEX = /\$([\p{L}\p{N}_-]+)(?:\[([^\]]+)\])?/gu;

export function resolvePropState(
  prop: PropAsset,
  requestedKey?: string
): PropStateVariant {
  const states = prop.states ?? [];
  const cleanKey = (requestedKey ?? "").trim().toLowerCase();
  if (cleanKey && states.length > 0) {
    const exact = states.find(
      (s) =>
        s.id.toLowerCase() === cleanKey ||
        s.name.toLowerCase() === cleanKey ||
        s.name.toLowerCase().includes(cleanKey)
    );
    if (exact) return exact;
  }
  if (states.length > 0) {
    const def = prop.defaultStateId
      ? states.find((s) => s.id === prop.defaultStateId)
      : undefined;
    return def ?? states[0];
  }
  return {
    id: `${prop.id}_default_state`,
    name: "标准状态",
    description: prop.description || prop.materialSpec,
    referenceImageUrl: prop.referenceImages?.[0],
  };
}

export function resolveOutfitForCharacter(
  asset: CharacterAsset,
  requestedKey?: string
): CharacterOutfit {
  const outfits = asset.outfits ?? [];
  const cleanKey = (requestedKey ?? "").trim().toLowerCase();
  if (cleanKey && outfits.length > 0) {
    const exact = outfits.find(
      (o) =>
        o.id.toLowerCase() === cleanKey ||
        o.name.toLowerCase() === cleanKey ||
        o.name.toLowerCase().includes(cleanKey) ||
        o.sceneContext.toLowerCase().includes(cleanKey)
    );
    if (exact) return exact;
  }
  if (outfits.length > 0) {
    const def = asset.defaultOutfitId
      ? outfits.find((o) => o.id === asset.defaultOutfitId)
      : undefined;
    return def ?? outfits[0];
  }
  return {
    id: `${asset.id}_default_outfit`,
    name: "默认造型",
    sceneContext: "通用场景",
    description: asset.outfit || "写实日常服装",
    referenceImageUrl: asset.referenceImages?.[0],
  };
}

/**
 * Dual-Bible context resolver:
 * Expands `@CharacterAlias` (and `@CharacterAlias[OutfitName]`) plus `#SceneAlias` mentions inside prompts,
 * merges explicitly connected upstream CharacterAssets, resolves per-shot wardrobe overrides,
 * deduplicates LoRAs & reference images, and computes a deterministic SHA-256 assetDigest for cache invalidation.
 */
export function resolveAssetContext(params: {
  prompt: string;
  vaultAssets: CharacterAsset[];
  connectedAssets?: CharacterAsset[];
  vaultScenes?: SceneAsset[];
  vaultProps?: PropAsset[];
  explicitPropAliases?: string[];
  worldContext?: WorldContextBible | null;
  characterOutfits?: Record<string, string>;
  propStates?: Record<string, string>;
}): ResolvedPromptPayload {
  const {
    prompt,
    vaultAssets,
    connectedAssets = [],
    vaultScenes = [],
    vaultProps = [],
    explicitPropAliases = [],
    worldContext,
    characterOutfits = {},
    propStates = {},
  } = params;

  const byAlias = new Map<string, CharacterAsset>();
  for (const a of vaultAssets) byAlias.set(a.alias.toLowerCase(), a);
  for (const a of connectedAssets) byAlias.set(a.alias.toLowerCase(), a);

  const matchedMap = new Map<string, CharacterAsset>();
  const inlineOutfitByAlias = new Map<string, string>();
  let compiled = prompt;
  let match: RegExpExecArray | null;
  const charRegex = new RegExp(CHAR_MENTION_REGEX.source, CHAR_MENTION_REGEX.flags);

  // CRITICAL: Scan explicit @mentions FIRST in exact prompt order!
  // Only fall back to wired `connectedAssets` when the prompt mentions NO @character explicitly.
  while ((match = charRegex.exec(prompt)) !== null) {
    const aliasKey = match[1].toLowerCase();
    const inlineOutfit = match[2]?.trim();
    const found = byAlias.get(aliasKey);
    if (found) {
      matchedMap.set(found.id, found);
      if (inlineOutfit) {
        inlineOutfitByAlias.set(found.alias, inlineOutfit);
      }
    }
  }
  if (matchedMap.size === 0) {
    for (const asset of connectedAssets) {
      matchedMap.set(asset.id, asset);
    }
  }

  const matchedAssets = Array.from(matchedMap.values());
  const resolvedOutfits: Record<string, CharacterOutfit> = {};

  for (const asset of matchedAssets) {
    const requestedOutfit =
      inlineOutfitByAlias.get(asset.alias) ??
      characterOutfits[asset.alias] ??
      characterOutfits[asset.id];
    const activeOutfit = resolveOutfitForCharacter(asset, requestedOutfit);
    resolvedOutfits[asset.alias] = activeOutfit;

    const hasMultiOutfits = Array.isArray(asset.outfits) && asset.outfits.length > 0;
    const outfitText = hasMultiOutfits
      ? `当前着装(${activeOutfit.name}):${activeOutfit.description}`
      : activeOutfit.description;
    const parts = [
      asset.appearance,
      asset.personalityAnchors
        ? `性格视觉锚点:${asset.personalityAnchors}`
        : asset.personality
          ? `性格气质:${asset.personality}`
          : "",
      outfitText,
      asset.signatureProps ? `随身细节:${asset.signatureProps}` : "",
    ].filter(Boolean);
    const inlineDesc = `${asset.name}(${parts.join(", ")})`;
    const escaped = asset.alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const mentionPattern = new RegExp(
      `@${escaped}(?:\\[[^\\]]+\\])?(?![\\p{L}\\p{N}_-])`,
      "gu"
    );
    if (mentionPattern.test(compiled)) {
      compiled = compiled.replace(mentionPattern, inlineDesc);
    } else {
      compiled = `${inlineDesc}; ${compiled}`;
    }
  }

  // Resolve #Scene mentions
  const sceneByAlias = new Map<string, SceneAsset>();
  for (const s of vaultScenes) sceneByAlias.set(s.alias.toLowerCase(), s);

  const matchedSceneMap = new Map<string, SceneAsset>();
  const sceneRegex = new RegExp(SCENE_MENTION_REGEX.source, SCENE_MENTION_REGEX.flags);
  while ((match = sceneRegex.exec(prompt)) !== null) {
    const found = sceneByAlias.get(match[1].toLowerCase());
    if (found) matchedSceneMap.set(found.id, found);
  }

  const matchedScenes = Array.from(matchedSceneMap.values());
  for (const sc of matchedScenes) {
    const sceneDesc = `[场景:${sc.name} | ${sc.environment} | 光照:${sc.lighting} | 镜头:${sc.cameraNotes}]`;
    const escaped = sc.alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`#${escaped}(?![\\p{L}\\p{N}_-])`, "gu");
    compiled = compiled.replace(pattern, sceneDesc);
  }

  // Resolve $Prop mentions ($alias or $alias[state]) + explicit propAliases
  const propByAlias = new Map<string, PropAsset>();
  for (const p of vaultProps) propByAlias.set(p.alias.toLowerCase(), p);
  const matchedPropMap = new Map<string, PropAsset>();
  const inlinePropStateByAlias = new Map<string, string>();
  const propRegex = new RegExp(PROP_MENTION_REGEX.source, PROP_MENTION_REGEX.flags);
  while ((match = propRegex.exec(prompt)) !== null) {
    const aliasKey = match[1].toLowerCase();
    const inlineState = match[2]?.trim();
    const found = propByAlias.get(aliasKey);
    if (found) {
      matchedPropMap.set(found.id, found);
      if (inlineState) {
        inlinePropStateByAlias.set(found.alias, inlineState);
      }
    }
  }
  for (const rawAlias of explicitPropAliases) {
    const clean = rawAlias.replace(/^\$/, "").trim().toLowerCase();
    const found = propByAlias.get(clean);
    if (found) matchedPropMap.set(found.id, found);
  }

  const matchedProps = Array.from(matchedPropMap.values());
  const resolvedPropStates: Record<string, PropStateVariant> = {};
  for (const prop of matchedProps) {
    const requestedState =
      inlinePropStateByAlias.get(prop.alias) ??
      propStates[prop.alias] ??
      propStates[prop.id];
    const activeState = resolvePropState(prop, requestedState);
    resolvedPropStates[prop.alias] = activeState;

    const propDesc = `[核心道具:${prop.name} | 物理不变量:${prop.materialSpec} | 当前状态(${activeState.name}):${activeState.description}]`;
    const escaped = prop.alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(
      `\\$${escaped}(?:\\[[^\\]]+\\])?(?![\\p{L}\\p{N}_-])`,
      "gu"
    );
    if (pattern.test(compiled)) {
      compiled = compiled.replace(pattern, propDesc);
    } else {
      compiled = `${compiled.trim()} | ${propDesc}`;
    }
  }

  const director = getDirectorPreset(worldContext?.directorStyleId);
  const styleSuffixes = Array.from(
    new Set(
      [
        director?.fluxStylePrompt ?? "",
        ...matchedAssets.map((a) => a.styleTags.trim()),
        ...matchedScenes.map((s) => s.styleTags.trim()),
        worldContext?.visualStyle?.trim() ?? "",
        worldContext?.colorPalette?.trim() ?? "",
      ].filter(Boolean)
    )
  );
  if (director) {
    compiled = `${compiled.trim()} | 导演风格定向: ${director.name} (${director.englishName} · ${director.lane})`;
  }
  if (worldContext?.atmosphere?.trim()) {
    compiled = `${compiled.trim()} | 语境氛围: ${worldContext.atmosphere.trim()}`;
  }
  if (styleSuffixes.length > 0) {
    compiled = `${compiled.trim()} | Style Lock: ${styleSuffixes.join(", ")}`;
  }

  const loraList = Array.from(
    new Set(matchedAssets.map((a) => a.loraName.trim()).filter(Boolean))
  );
  const referenceImages = Array.from(
    new Set(
      [
        ...matchedAssets.flatMap((a) => {
          const outfitRef = resolvedOutfits[a.alias]?.referenceImageUrl;
          return [outfitRef ?? "", ...a.referenceImages];
        }),
        ...matchedProps.flatMap((p) => {
          const stateRef = resolvedPropStates[p.alias]?.referenceImageUrl;
          return [stateRef ?? "", ...p.referenceImages];
        }),
        ...matchedScenes.map((s) => s.referenceImageUrl ?? ""),
      ].filter(Boolean)
    )
  );
  const matchedAliases = matchedAssets.map((a) => `@${a.alias}`);
  const matchedSceneAliases = matchedScenes.map((s) => `#${s.alias}`);
  const matchedPropAliases = matchedProps.map((p) => `$${p.alias}`);

  const assetDigest = sha256Hex(
    stableStringify({
      chars: matchedAssets
        .map((a) => ({
          id: a.id,
          alias: a.alias,
          personality: a.personality ?? "",
          personalityAnchors: a.personalityAnchors ?? "",
          signatureProps: a.signatureProps ?? "",
          appearance: a.appearance,
          outfit: a.outfit,
          activeOutfit: resolvedOutfits[a.alias]
            ? {
                id: resolvedOutfits[a.alias].id,
                name: resolvedOutfits[a.alias].name,
                description: resolvedOutfits[a.alias].description,
                referenceImageUrl: resolvedOutfits[a.alias].referenceImageUrl ?? "",
              }
            : null,
          referenceImages: a.referenceImages.slice(0, 2),
          styleTags: a.styleTags,
          loraName: a.loraName,
          voiceId: a.voiceId,
        }))
        .sort((x, y) => x.id.localeCompare(y.id)),
      scenes: matchedScenes
        .map((s) => ({
          id: s.id,
          alias: s.alias,
          environment: s.environment,
          lighting: s.lighting,
          cameraNotes: s.cameraNotes,
          styleTags: s.styleTags,
          referenceImageUrl: s.referenceImageUrl ?? "",
        }))
        .sort((x, y) => x.id.localeCompare(y.id)),
      props: matchedProps
        .map((p) => ({
          id: p.id,
          alias: p.alias,
          materialSpec: p.materialSpec,
          isRealProductPhoto: Boolean(p.isRealProductPhoto),
          activeState: resolvedPropStates[p.alias]
            ? {
                id: resolvedPropStates[p.alias].id,
                name: resolvedPropStates[p.alias].name,
                referenceImageUrl:
                  resolvedPropStates[p.alias].referenceImageUrl ?? "",
              }
            : null,
          referenceImages: p.referenceImages.slice(0, 2),
        }))
        .sort((x, y) => x.id.localeCompare(y.id)),
      worldContext: worldContext ?? null,
    })
  );

  return {
    rawPrompt: prompt,
    compiledPrompt: compiled,
    matchedAssets,
    matchedAliases,
    matchedScenes,
    matchedSceneAliases,
    matchedProps,
    matchedPropAliases,
    loraList,
    referenceImages,
    resolvedOutfits,
    resolvedPropStates,
    assetDigest,
  };
}
