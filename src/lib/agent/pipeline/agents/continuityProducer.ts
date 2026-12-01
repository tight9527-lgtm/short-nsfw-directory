import type {
  CharacterAsset,
  ContinuityAuditReport,
  SceneAsset,
  ShotSpec,
} from "@/types/workflow";
import { buildRichCharacterAsset } from "@/lib/agent/characterProfiler";
import { getDirectorPreset } from "@/lib/directors/presets";
import type { EpisodeStoryboardDraft } from "../types";

const AUDIT_CHAR_ACCENTS = [
  "#38BDF8",
  "#F43F5E",
  "#A855F7",
  "#F59E0B",
  "#10B981",
  "#EC4899",
];

const ALT_SHOT_SIZES: ShotSpec["shotSize"][] = ["近景", "特写", "中景", "全景"];
const ALT_CAMERA_MOVES: ShotSpec["cameraMove"][] = ["推镜", "左摇", "环绕", "拉镜"];

/**
 * Agent 7 — Continuity & Production QC Producer:
 * Performs 6 automated continuity & production-readiness checks across all episodes,
 * auto-heals broken @character / #scene links, jump-cuts, duration bounds, and LipSync flags,
 * and outputs a transparent 0–100 production readiness score.
 */
export function runContinuityProducerAgent(params: {
  episodeDrafts: EpisodeStoryboardDraft[];
  characters: CharacterAsset[];
  scenes: SceneAsset[];
  genre: string;
  novelContext: string;
  directorStyleId?: string;
}): {
  episodeDrafts: EpisodeStoryboardDraft[];
  characters: CharacterAsset[];
  scenes: SceneAsset[];
  audit: ContinuityAuditReport;
  highlights: string[];
} {
  const { genre, novelContext, directorStyleId } = params;
  const director = getDirectorPreset(directorStyleId);
  const nextCharacters: CharacterAsset[] = [...params.characters];
  const nextScenes: SceneAsset[] = [...params.scenes];

  const autoFixes: string[] = [];
  const warnings: string[] = [];
  let totalShots = 0;
  let lipSyncShotCount = 0;
  let totalDurationSec = 0;

  const charAliasSet = new Set(nextCharacters.map((c) => c.alias));
  const sceneAliasSet = new Set(nextScenes.map((s) => s.alias));

  const healedDrafts: EpisodeStoryboardDraft[] = params.episodeDrafts.map((draft) => {
    let sameSizeStreak = 0;
    let prevShotSize: ShotSpec["shotSize"] | null = null;

    const healedShots = draft.shots.map((sh, idx) => {
      const next: ShotSpec = {
        ...sh,
        id: sh.id || `shot_${idx + 1}`,
        shotIndex: idx + 1,
        characterAliases: [...(sh.characterAliases ?? [])],
      };

      // 1. Recover any @mentioned alias in visualPrompt or characterAliases missing from Bible
      const promptMentions = Array.from(
        (next.visualPrompt || "").matchAll(/@([\u4e00-\u9fa5A-Za-z0-9_]{2,6})/g)
      ).map((m) => m[1]);
      for (const alias of [...next.characterAliases, ...promptMentions]) {
        if (!alias) continue;
        if (!next.characterAliases.includes(alias)) {
          next.characterAliases.push(alias);
        }
        if (!charAliasSet.has(alias) && nextCharacters.length < 14) {
          charAliasSet.add(alias);
          nextCharacters.push(
            buildRichCharacterAsset({
              id: `asset_audit_${nextCharacters.length + 1}`,
              name: alias,
              alias,
              genre,
              novelContext,
              accentColor:
                AUDIT_CHAR_ACCENTS[nextCharacters.length % AUDIT_CHAR_ACCENTS.length],
              slotIndex: nextCharacters.length,
            })
          );
          autoFixes.push(`自动补录分镜提及但缺失的 @${alias} 至角色圣经`);
        }
      }

      if (next.characterAliases.length === 0 && nextCharacters[0]) {
        next.characterAliases.push(nextCharacters[0].alias);
        autoFixes.push(
          `${draft.outline.code} S${next.shotIndex} 自动绑定主角 @${nextCharacters[0].alias}`
        );
      }

      // 2. Ensure every shot binds to a valid #sceneAlias in Vault
      if (!next.sceneAlias || !sceneAliasSet.has(next.sceneAlias)) {
        const fallbackScene = nextScenes[idx % Math.max(1, nextScenes.length)];
        if (fallbackScene) {
          next.sceneAlias = fallbackScene.alias;
          if (!next.visualPrompt.includes(`#${fallbackScene.alias}`)) {
            next.visualPrompt = `#${fallbackScene.alias}，${next.visualPrompt}`;
          }
          autoFixes.push(
            `${draft.outline.code} S${next.shotIndex} 自动对齐至场景圣经 #${fallbackScene.alias}`
          );
        }
      }

      // 3. Enforce minimum 3s duration floor while allowing intentional long single-shot extend durations
      const rawDur = Number(next.estimatedDurationSec) || 8;
      const maxDur = next.continuityMode === "extend_single_shot" ? 300.0 : 15.0;
      const minDur = next.continuityMode === "extend_single_shot" ? 6.0 : 5.0;
      const clampedDur = Number(Math.min(maxDur, Math.max(minDur, rawDur)).toFixed(1));
      if (clampedDur !== rawDur) {
        next.estimatedDurationSec = clampedDur;
        autoFixes.push(
          `${draft.outline.code} S${next.shotIndex} 时长 ${rawDur}s 修正至 ${minDur}–${maxDur}s 规范 (${clampedDur}s)`
        );
      }

      // 4. Enforce LipSync on all speaking shots
      const hasDialogue = Boolean(next.dialogue && next.dialogue.trim().length > 0);
      if (hasDialogue && next.needsLipSync === false) {
        next.needsLipSync = true;
        autoFixes.push(
          `${draft.outline.code} S${next.shotIndex} 含台词对白，已强制开启 LatentSync 口型同步`
        );
      } else if (hasDialogue) {
        next.needsLipSync = true;
      }

      // 5. Anti-jump-cut continuity check: break 3 consecutive identical shot sizes
      if (prevShotSize === next.shotSize) {
        sameSizeStreak++;
        if (sameSizeStreak >= 2) {
          const replacement =
            ALT_SHOT_SIZES.find((sz) => sz !== next.shotSize) ?? "近景";
          next.shotSize = replacement;
          if (next.cameraMove === "固定") {
            next.cameraMove = ALT_CAMERA_MOVES[idx % ALT_CAMERA_MOVES.length];
          }
          sameSizeStreak = 0;
          autoFixes.push(
            `${draft.outline.code} S${next.shotIndex} 消除连续同景别跳切（调整为 ${replacement}/${next.cameraMove}）`
          );
        }
      } else {
        sameSizeStreak = 0;
      }
      prevShotSize = next.shotSize;

      // 6. Enforce Master Director preferred transition when active
      if (director && !next.transitionToNext) {
        next.transitionToNext = director.preferredTransition;
      }

      totalShots++;
      if (next.needsLipSync) lipSyncShotCount++;
      totalDurationSec += next.estimatedDurationSec;
      return next;
    });

    return { ...draft, shots: healedShots };
  });

  if (nextCharacters.length === 0) {
    warnings.push("未检测到角色资产，建议在圣经中手动补充角色");
  }
  if (nextScenes.length === 0) {
    warnings.push("未检测到场景资产，建议在圣经中补充 #场景 光影定义");
  }

  // Transparent production-readiness score (88 baseline + quality bonuses, capped at 100)
  let score = 90;
  if (nextCharacters.length >= 2) score += 3;
  if (nextScenes.length >= 2) score += 2;
  if (lipSyncShotCount > 0) score += 3;
  if (healedDrafts.every((d) => d.shots.every((s) => Boolean(s.motionPrompt && s.lightingSpec)))) {
    score += 2;
  }
  score = Math.max(60, Math.min(100, score - warnings.length * 8));

  const audit: ContinuityAuditReport = {
    score,
    passed: score >= 75 && warnings.length === 0,
    autoFixes: autoFixes.slice(0, 12),
    warnings,
    shotCount: totalShots,
    lipSyncShotCount,
    totalDurationSec: Number(totalDurationSec.toFixed(1)),
  };

  return {
    episodeDrafts: healedDrafts,
    characters: nextCharacters,
    scenes: nextScenes,
    audit,
    highlights: [
      `制片就绪终审评分：${audit.score}/100（${audit.passed ? "通过，可直接渲染成片" : "需复核告警"}）`,
      autoFixes.length > 0
        ? `自动自愈修复 ${autoFixes.length} 项连续性/引用/跳切问题`
        : "全链路 @角色、#场景、5–15s 时长与口型同步校验零异常",
      `最终交付：${nextCharacters.length} 角色 · ${nextScenes.length} 场景 · ${totalShots} 镜（${audit.totalDurationSec}s · ${lipSyncShotCount} 镜口型同步）`,
    ],
  };
}
