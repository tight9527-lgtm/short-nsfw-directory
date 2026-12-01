import type {
  CharacterAsset,
  CharacterLedgerState,
  PropAsset,
  PropLedgerState,
  SceneAsset,
  ShotSpec,
  WorldStateLedger,
} from "@/types/workflow";

/**
 * Creates the initial persistent continuity ledger for a DramaProject so subsequent
 * plot-driven scene blocks never forget character outfits, held props, 180-degree
 * eyelines, or physical lighting anchors across unbounded total durations.
 */
export function createInitialWorldStateLedger(params: {
  characters: CharacterAsset[];
  scenes: SceneAsset[];
  props?: PropAsset[];
  initialShots?: ShotSpec[];
}): WorldStateLedger {
  const defaultScene = params.scenes[0];
  const baseLedger: WorldStateLedger = {
    sceneBlockCount: 0,
    totalAccumulatedSec: 0,
    currentSceneAlias: defaultScene?.alias ?? "主场景",
    currentLightingAnchor:
      defaultScene?.lighting ?? "实用电影主光与冷暖轮廓光，真实皮肤与环境反光",
    lastShotEndPose: "开场建立姿态，重心稳固面向镜头",
    characterStates: Object.fromEntries(
      params.characters.map((c, idx) => {
        const defaultOutfit =
          (c.defaultOutfitId
            ? c.outfits?.find((o) => o.id === c.defaultOutfitId)?.name
            : undefined) ??
          c.outfits?.[0]?.name ??
          "默认造型";
        const state: CharacterLedgerState = {
          alias: c.alias,
          name: c.name,
          location: defaultScene?.alias ?? "主场景",
          outfitName: defaultOutfit,
          emotion: "冷静",
          facingDirection: idx % 2 === 0 ? "right" : "left",
          heldPropAliases: [],
          physicalState: "仪态自然，衣料干净整洁",
        };
        return [c.alias, state];
      })
    ),
    propStates: Object.fromEntries(
      (params.props ?? []).map((p) => {
        const stName =
          (p.defaultStateId
            ? p.states?.find((s) => s.id === p.defaultStateId)?.name
            : undefined) ??
          p.states?.[0]?.name ??
          "标准状态";
        const st: PropLedgerState = {
          alias: p.alias,
          name: p.name,
          holderOrLocation: defaultScene?.alias ?? "桌面/场景中",
          physicalState: stName,
        };
        return [p.alias, st];
      })
    ),
    plotSummaryRolling: [],
    updatedAt: new Date().toISOString(),
  };

  if (params.initialShots && params.initialShots.length > 0) {
    return advanceWorldStateLedger(
      baseLedger,
      params.initialShots,
      "起始场次 (Block 1)",
      params.characters,
      params.scenes,
      params.props
    );
  }
  return baseLedger;
}

/**
 * Advances the WorldStateLedger deterministically after each newly planned batch of shots.
 * Tracks location, active outfits, 180-degree facing axis, prop holders/states, and rolling plot summary.
 */
export function advanceWorldStateLedger(
  prev: WorldStateLedger,
  newShots: ShotSpec[],
  blockSummary: string,
  characters: CharacterAsset[] = [],
  scenes: SceneAsset[] = [],
  props: PropAsset[] = []
): WorldStateLedger {
  const nextCharStates: Record<string, CharacterLedgerState> = {
    ...structuredClone(prev.characterStates),
  };
  const nextPropStates: Record<string, PropLedgerState> = {
    ...structuredClone(prev.propStates),
  };

  for (const c of characters) {
    if (!nextCharStates[c.alias]) {
      nextCharStates[c.alias] = {
        alias: c.alias,
        name: c.name,
        location: prev.currentSceneAlias,
        outfitName: c.outfits?.[0]?.name ?? "默认造型",
        emotion: "冷静",
        facingDirection:
          Object.keys(nextCharStates).length % 2 === 0 ? "right" : "left",
        heldPropAliases: [],
        physicalState: "仪态自然",
      };
    }
  }
  for (const p of props) {
    if (!nextPropStates[p.alias]) {
      nextPropStates[p.alias] = {
        alias: p.alias,
        name: p.name,
        holderOrLocation: prev.currentSceneAlias,
        physicalState: p.states?.[0]?.name ?? "标准状态",
      };
    }
  }

  let curScene = prev.currentSceneAlias;
  let curLight = prev.currentLightingAnchor;
  let lastPose = prev.lastShotEndPose;
  let lastSize = prev.lastShotSize;
  let addedSec = 0;

  for (const sh of newShots) {
    addedSec += Number(sh.estimatedDurationSec) || 6;
    if (sh.sceneAlias?.trim()) {
      curScene = sh.sceneAlias.trim();
      const matchedScene = scenes.find((s) => s.alias === curScene);
      if (sh.lightingSpec?.trim()) {
        curLight = sh.lightingSpec.slice(0, 80);
      } else if (matchedScene?.lighting) {
        curLight = matchedScene.lighting;
      }
    } else if (sh.lightingSpec?.trim()) {
      curLight = sh.lightingSpec.slice(0, 80);
    }

    const activeProps = sh.propAliases ?? [];
    for (const cAlias of sh.characterAliases ?? []) {
      const existing = nextCharStates[cAlias] ?? {
        alias: cAlias,
        name: cAlias,
        location: curScene,
        outfitName: "默认造型",
        emotion: sh.emotion,
        facingDirection: "front" as const,
        heldPropAliases: [],
        physicalState: "自然",
      };

      const blocking = sh.spatialBlocking ?? "";
      let facing = existing.facingDirection;
      if (/朝右|向右|右侧面/.test(blocking)) facing = "right";
      else if (/朝左|向左|左侧面/.test(blocking)) facing = "left";
      else if (/正面/.test(blocking)) facing = "front";

      nextCharStates[cAlias] = {
        ...existing,
        location: curScene,
        outfitName: sh.characterOutfits?.[cAlias] ?? existing.outfitName,
        emotion: sh.emotion,
        facingDirection: facing,
        heldPropAliases:
          activeProps.length > 0 ? [...activeProps] : existing.heldPropAliases,
        physicalState: sh.physicalState
          ? sh.physicalState.slice(0, 64)
          : existing.physicalState,
      };
    }

    for (const pAlias of activeProps) {
      const existingProp = nextPropStates[pAlias] ?? {
        alias: pAlias,
        name: pAlias,
        holderOrLocation: curScene,
        physicalState: "标准状态",
      };
      nextPropStates[pAlias] = {
        ...existingProp,
        holderOrLocation: sh.characterAliases?.[0]
          ? `@${sh.characterAliases[0]} 手中`
          : curScene,
        physicalState: sh.propStates?.[pAlias] ?? existingProp.physicalState,
      };
    }

    lastPose =
      sh.characterAction?.split("；").pop()?.trim().slice(0, 72) ||
      sh.spatialBlocking?.slice(0, 72) ||
      sh.visualPrompt.slice(0, 72);
    lastSize = sh.shotSize;
  }

  const nextRolling = [
    ...prev.plotSummaryRolling,
    blockSummary.trim().slice(0, 120),
  ]
    .filter(Boolean)
    .slice(-8);

  return {
    sceneBlockCount: prev.sceneBlockCount + 1,
    totalAccumulatedSec: Number((prev.totalAccumulatedSec + addedSec).toFixed(1)),
    currentSceneAlias: curScene,
    currentLightingAnchor: curLight,
    lastShotEndPose: lastPose,
    lastShotSize: lastSize,
    characterStates: nextCharStates,
    propStates: nextPropStates,
    plotSummaryRolling: nextRolling,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Formats the ledger into a dense continuity anchor block for LLM / deterministic directors.
 */
export function formatLedgerForDirectorPrompt(ledger: WorldStateLedger): string {
  const charLines = Object.values(ledger.characterStates).map(
    (c) =>
      `@${c.alias}（位置:${c.location} | 服装:${c.outfitName} | 180度朝向:${c.facingDirection} | 情绪:${c.emotion} | 手持:${c.heldPropAliases.join(",") || "空手"} | 状态:${c.physicalState}）`
  );
  const propLines = Object.values(ledger.propStates).map(
    (p) => `$${p.alias}（位置/归属:${p.holderOrLocation} | 物理状态:${p.physicalState}）`
  );
  return [
    `【当前剧集累计进度】第 ${ledger.sceneBlockCount} 场完成 · 累计时长 ${ledger.totalAccumulatedSec}s`,
    `【当前场景与固定光源】#${ledger.currentSceneAlias} · ${ledger.currentLightingAnchor}`,
    `【上一镜结束定格】景别:${ledger.lastShotSize ?? "中景"} · ${ledger.lastShotEndPose}`,
    charLines.length > 0 ? `【角色连续性状态】${charLines.join("；")}` : "",
    propLines.length > 0 ? `【道具连续性状态】${propLines.join("；")}` : "",
    ledger.plotSummaryRolling.length > 0
      ? `【前情因果链】${ledger.plotSummaryRolling.join(" → ")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}
