import { execFile } from "child_process";
import { promisify } from "util";
import type {
  DramaProject,
  I2VNodeData,
  RuntimeSettings,
  T2INodeData,
  TTSNodeData,
  WorkflowEdge,
  WorkflowNode,
} from "@/types/workflow";
import type {
  EpisodeEvalReport,
  EvalActionablePatch,
  ShotEvalResult,
  ShotTechnicalMetrics,
} from "@/types/harness";
import { resolveAssetContext } from "@/lib/assets/resolver";
import { resolveLocalMediaPath } from "@/lib/engine/cache";
import { runLiveVLMQualityCheck } from "@/lib/engine/adapters/vlm";

const execFileAsync = promisify(execFile);

interface FfprobeOutput {
  format?: { duration?: string };
  streams?: Array<{
    codec_type?: string;
    width?: number;
    height?: number;
    r_frame_rate?: string;
  }>;
}

function parseFrameRate(raw?: string): number {
  if (!raw) return 24;
  if (raw.includes("/")) {
    const [num, den] = raw.split("/").map(Number);
    if (den && num) return Number((num / den).toFixed(2));
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : 24;
}

async function probeVideoTechnicalMetrics(params: {
  videoUrl: string;
  audioDurationSec: number | null;
  dialogueLength: number;
}): Promise<ShotTechnicalMetrics> {
  const localPath = resolveLocalMediaPath(params.videoUrl);
  if (!localPath) {
    return {
      videoUrl: params.videoUrl,
      width: 0,
      height: 0,
      fps: 0,
      videoDurationSec: 0,
      audioDurationSec: params.audioDurationSec,
      durationDeltaSec: null,
      hasAudioStream: false,
      blackFrameRatio: 0,
      dialogueLength: params.dialogueLength,
      ffprobeVerified: false,
    };
  }

  let width = 0;
  let height = 0;
  let fps = 24;
  let videoDurationSec = 0;
  let hasAudioStream = false;
  let ffprobeVerified = false;

  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration:stream=codec_type,width,height,r_frame_rate",
        "-of",
        "json",
        localPath,
      ],
      { timeout: 10_000 }
    );
    const parsed = JSON.parse(stdout) as FfprobeOutput;
    const vStream = parsed.streams?.find((s) => s.codec_type === "video");
    const aStream = parsed.streams?.find((s) => s.codec_type === "audio");
    width = vStream?.width ?? 0;
    height = vStream?.height ?? 0;
    fps = parseFrameRate(vStream?.r_frame_rate);
    videoDurationSec = Number(Number(parsed.format?.duration ?? 0).toFixed(2));
    hasAudioStream = Boolean(aStream);
    ffprobeVerified = Boolean(vStream && videoDurationSec > 0);
  } catch {
    ffprobeVerified = false;
  }

  // Real FFmpeg blackdetect + freezedetect + volumedetect in a single fast null pass!
  let blackDurationSec = 0;
  let freezeDurationSec = 0;
  let meanVolumeDb: number | null = null;

  if (ffprobeVerified && videoDurationSec > 0) {
    try {
      const args = [
        "-hide_banner",
        "-i",
        localPath,
        "-vf",
        "blackdetect=d=0.4:pix_th=0.08,freezedetect=n=-60dB:d=1.2",
      ];
      if (hasAudioStream) {
        args.push("-af", "volumedetect");
      } else {
        args.push("-an");
      }
      args.push("-f", "null", "-");

      const { stderr } = await execFileAsync("ffmpeg", args, {
        timeout: 12_000,
        windowsHide: true,
      });

      for (const m of stderr.matchAll(/black_duration:([0-9.]+)/g)) {
        blackDurationSec += Number(m[1]) || 0;
      }
      const freezeStarts: number[] = [];
      for (const m of stderr.matchAll(/freeze_start:\s*([0-9.]+)/g)) {
        freezeStarts.push(Number(m[1]) || 0);
      }
      let freezeDurationsCount = 0;
      for (const m of stderr.matchAll(/freeze_duration:\s*([0-9.]+)/g)) {
        freezeDurationSec += Number(m[1]) || 0;
        freezeDurationsCount++;
      }
      // FFmpeg freezedetect omits freeze_duration if the video remains frozen all the way to EOF!
      if (freezeStarts.length > freezeDurationsCount) {
        const unclosedStart = freezeStarts[freezeStarts.length - 1];
        freezeDurationSec += Math.max(0, videoDurationSec - unclosedStart);
      }
      const volMatch = stderr.match(/mean_volume:\s*(-?[0-9.]+)\s*dB/);
      if (volMatch) {
        const parsedDb = Number(volMatch[1]);
        if (Number.isFinite(parsedDb)) {
          meanVolumeDb = Number(parsedDb.toFixed(1));
        }
      }
    } catch {
      // Non-fatal if inspection pass fails
    }
  }

  const blackFrameRatio =
    videoDurationSec > 0
      ? Number(Math.min(1, blackDurationSec / videoDurationSec).toFixed(3))
      : 0;
  const freezeFrameRatio =
    videoDurationSec > 0
      ? Number(Math.min(1, freezeDurationSec / videoDurationSec).toFixed(3))
      : 0;
  const isSilentAudio =
    params.dialogueLength > 0 &&
    hasAudioStream &&
    meanVolumeDb !== null &&
    meanVolumeDb < -58;
  const durationDeltaSec =
    params.audioDurationSec !== null && videoDurationSec > 0
      ? Number(Math.abs(videoDurationSec - params.audioDurationSec).toFixed(2))
      : null;

  return {
    videoUrl: params.videoUrl,
    width,
    height,
    fps,
    videoDurationSec,
    audioDurationSec: params.audioDurationSec,
    durationDeltaSec,
    hasAudioStream,
    blackFrameRatio,
    freezeFrameRatio,
    meanVolumeDb,
    isSilentAudio,
    dialogueLength: params.dialogueLength,
    ffprobeVerified,
  };
}

function findUpstreamByType(
  startNode: WorkflowNode,
  targetType: WorkflowNode["type"],
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  depth = 0
): WorkflowNode | undefined {
  if (startNode.type === targetType) return startNode;
  if (depth > 5) return undefined;
  const ups = edges
    .filter((e) => e.target === startNode.id)
    .map((e) => nodes.find((n) => n.id === e.source))
    .filter((n): n is WorkflowNode => Boolean(n));
  for (const up of ups) {
    const found = findUpstreamByType(up, targetType, nodes, edges, depth + 1);
    if (found) return found;
  }
  return undefined;
}

/**
 * Evaluates an episode across 3 production dimensions:
 * 1) Technical Hard Checks (real ffprobe/ffmpeg stream integrity, A/V duration sync, black-frame detection, subtitle safety)
 * 2) Consistency & Continuity (@character, #scene, WorldContextBible injection, QC / Live VLM review)
 * 3) Short-Drama Pacing & Hook Density
 * Returns structured scorecards plus machine-executable `actionablePatches` for the Autonomous Harness Runner.
 */
export async function evaluateEpisode(params: {
  project: DramaProject;
  episodeId?: string;
  passScore?: number;
  settings?: RuntimeSettings;
  /** Current closed-loop iteration (1-based) for tiered Draft -> Hero auto-escalation */
  iteration?: number;
  /** Whether to emit switch_hero escalation patches on stubborn failing shots */
  allowHeroEscalation?: boolean;
}): Promise<EpisodeEvalReport> {
  const { project, settings } = params;
  const passScore = params.passScore ?? 82;
  const currentIteration = params.iteration ?? 1;
  const allowHeroEscalation = params.allowHeroEscalation !== false;
  const mode: "sandbox" | "live" =
    settings?.mode === "live" && settings.llm.baseUrl && settings.llm.apiKey
      ? "live"
      : "sandbox";

  const episodes = project.episodes ?? [];
  const targetEp =
    (params.episodeId
      ? episodes.find((e) => e.id === params.episodeId || e.code === params.episodeId)
      : episodes.find((e) => e.id === project.activeEpisodeId)) ?? episodes[0];

  const nodes = targetEp ? targetEp.nodes : project.nodes;
  const edges = targetEp ? targetEp.edges : project.edges;
  const episodeId = targetEp?.id ?? project.activeEpisodeId ?? "ep_01";
  const episodeCode = targetEp?.code ?? "EP01";

  const timelineNode = nodes.find((n) => n.type === "timeline");
  const candidateSources: WorkflowNode[] = timelineNode
    ? edges
        .filter((e) => e.target === timelineNode.id)
        .map((e) => nodes.find((n) => n.id === e.source))
        .filter((n): n is WorkflowNode => Boolean(n))
        .filter((n) => !(n.data.branchGroupId && n.data.isWinner === false))
    : nodes.filter((n) => n.type === "i2v");

  const shots: ShotEvalResult[] = [];
  const actionablePatches: EvalActionablePatch[] = [];

  for (let idx = 0; idx < candidateSources.length; idx++) {
    const src = candidateSources[idx];
    const i2vNode = findUpstreamByType(src, "i2v", nodes, edges);
    const t2iNode = i2vNode
      ? findUpstreamByType(i2vNode, "t2i", nodes, edges)
      : findUpstreamByType(src, "t2i", nodes, edges);
    const ttsNode = i2vNode
      ? findUpstreamByType(i2vNode, "tts", nodes, edges)
      : findUpstreamByType(src, "tts", nodes, edges);

    const i2vData = i2vNode?.data as I2VNodeData | undefined;
    const t2iData = t2iNode?.data as T2INodeData | undefined;
    const ttsData = ttsNode?.data as TTSNodeData | undefined;

    const shotIndex = i2vData?.shotIndex ?? t2iData?.shotIndex ?? idx + 1;
    const videoUrl = src.data.output?.videoUrl ?? i2vNode?.data.output?.videoUrl;
    const audioDurationSec = ttsNode?.data.output?.durationSec ?? null;
    const dialogue = ttsData?.dialogue ?? "";

    const issues: string[] = [];

    // 1) Technical Hard Checks
    let technicalScore = 100;
    let metrics: ShotTechnicalMetrics | null = null;
    if (!videoUrl) {
      technicalScore = 20;
      issues.push("缺少已渲染视频产物（请先执行 DAG）");
    } else {
      metrics = await probeVideoTechnicalMetrics({
        videoUrl,
        audioDurationSec,
        dialogueLength: dialogue.length,
      });

      if (!metrics.ffprobeVerified) {
        technicalScore -= 45;
        issues.push("ffprobe 校验失败：视频流损坏或文件不可读");
      }
      if (!metrics.hasAudioStream) {
        technicalScore -= 15;
        issues.push("视频缺少混入音轨");
      }
      if (metrics.blackFrameRatio > 0.35) {
        technicalScore -= 25;
        issues.push(`检测到高占比黑屏段 (${Math.round(metrics.blackFrameRatio * 100)}%)`);
      }
      if (
        typeof metrics.freezeFrameRatio === "number" &&
        metrics.videoDurationSec >= 2.5 &&
        metrics.freezeFrameRatio > 0.65
      ) {
        technicalScore -= 20;
        issues.push(
          `检测到静止冻帧占比过高 (${Math.round(metrics.freezeFrameRatio * 100)}%)，疑似 I2V 画面卡死`
        );
      }
      if (metrics.isSilentAudio) {
        technicalScore -= 22;
        issues.push(
          `配音轨疑似静默无声 (平均响度 ${metrics.meanVolumeDb} dB)，建议重算 TTS 节点`
        );
      }
      if (metrics.durationDeltaSec !== null && metrics.durationDeltaSec > 1.8) {
        technicalScore -= 18;
        issues.push(
          `音画时长偏差过大（视频 ${metrics.videoDurationSec}s vs 配音 ${metrics.audioDurationSec}s）`
        );
        if (i2vNode && metrics.audioDurationSec) {
          actionablePatches.push({
            nodeId: i2vNode.id,
            nodeLabel: i2vNode.data.label,
            action: "clamp_duration",
            reason: `音画偏差 ${metrics.durationDeltaSec}s，自动对齐配音时长`,
            suggestedValue: Number(Math.max(2.5, Math.min(10, metrics.audioDurationSec)).toFixed(1)),
          });
        }
      }
      if (dialogue.length > 52) {
        technicalScore -= 8;
        issues.push(`单镜字幕过长 (${dialogue.length}字)，竖屏易遮挡画面`);
      }
    }
    technicalScore = Math.max(0, Math.min(100, technicalScore));

    // 2) Bible Consistency & Continuity Checks
    const combinedPrompt = [t2iData?.prompt ?? "", i2vData?.prompt ?? ""]
      .filter(Boolean)
      .join(" ");
    const resolved = resolveAssetContext({
      prompt: combinedPrompt,
      vaultAssets: project.assets,
      vaultScenes: project.scenes ?? [],
      worldContext: project.worldContext ?? null,
    });

    let consistencyScore = 100;
    const hasCharactersInVault = project.assets.length > 0;
    const hasScenesInVault = (project.scenes?.length ?? 0) > 0;

    if (hasCharactersInVault && resolved.matchedAliases.length === 0) {
      consistencyScore -= 24;
      issues.push("分镜 Prompt 未引用任何 @角色 圣经锚点，存在跨镜崩脸风险");
      const targetPromptNode = t2iNode ?? i2vNode;
      if (targetPromptNode && project.assets[0]) {
        actionablePatches.push({
          nodeId: targetPromptNode.id,
          nodeLabel: targetPromptNode.data.label,
          action: "reinforce_prompt",
          reason: `补齐 @${project.assets[0].alias} 角色圣经锚点以锁脸`,
          suggestedValue: `@${project.assets[0].alias}`,
        });
      }
    }

    if (hasScenesInVault && resolved.matchedSceneAliases.length === 0) {
      consistencyScore -= 16;
      issues.push("分镜 Prompt 未绑定 #场景 圣经光影锚点");
      const targetPromptNode = t2iNode ?? i2vNode;
      if (targetPromptNode && project.scenes?.[0]) {
        actionablePatches.push({
          nodeId: targetPromptNode.id,
          nodeLabel: targetPromptNode.data.label,
          action: "reinforce_prompt",
          reason: `补齐 #${project.scenes[0].alias} 场景光影锚点`,
          suggestedValue: `#${project.scenes[0].alias}`,
        });
      }
    }

    const worldContextInjected = Boolean(project.worldContext?.atmosphere);
    if (!worldContextInjected) {
      consistencyScore -= 10;
      issues.push("缺少全局环境语境 (WorldContextBible)");
    }

    // Factor in existing QC node score or Live VLM check
    if (typeof src.data.output?.qcScore === "number") {
      consistencyScore = Math.round(
        consistencyScore * 0.55 + src.data.output.qcScore * 0.45
      );
    } else if (mode === "live" && settings && (src.data.output?.posterUrl || t2iNode?.data.output?.imageUrl)) {
      try {
        const vlm = await runLiveVLMQualityCheck({
          settings: settings.llm,
          frameUrl: src.data.output?.posterUrl ?? t2iNode?.data.output?.imageUrl,
          referenceImageUrls: project.assets
            .flatMap((a) => a.referenceImages)
            .slice(0, 2),
          threshold: passScore,
          attempt: 1,
        });
        if (typeof vlm.qcScore === "number") {
          consistencyScore = Math.round(consistencyScore * 0.5 + vlm.qcScore * 0.5);
          if (!vlm.qcPassed && vlm.qcNotes) {
            issues.push(`Live VLM: ${vlm.qcNotes}`);
          }
        }
      } catch {
        // Keep structural rubric score if live VLM temporarily unavailable
      }
    }
    consistencyScore = Math.max(0, Math.min(100, consistencyScore));

    // 3) Short-Drama Pacing & Hook Score
    let pacingScore = 92;
    const dur = metrics?.videoDurationSec ?? i2vData?.durationSec ?? 4;
    if (dur < 2.0) {
      pacingScore -= 15;
      issues.push("镜头过短 (< 2.0s)，视觉信息未充分展开");
    } else if (dur > 9.5) {
      pacingScore -= 12;
      issues.push("单镜头偏长 (> 9.5s)，建议拆镜提速以维持微短剧节奏");
    }
    if (!dialogue.trim()) {
      pacingScore -= 8;
      issues.push("缺少台词/情绪钩子");
    } else if (shotIndex === 1 && dialogue.trim().length >= 8) {
      pacingScore = Math.min(100, pacingScore + 5); // Strong opening hook bonus
    }
    pacingScore = Math.max(0, Math.min(100, pacingScore));

    const overallScore = Math.round(
      technicalScore * 0.4 + consistencyScore * 0.4 + pacingScore * 0.2
    );
    const passed = overallScore >= passScore && technicalScore >= 60;

    if (!passed && i2vNode) {
      const hasExistingPatch = actionablePatches.some(
        (p) => p.nodeId === i2vNode.id || p.nodeId === t2iNode?.id
      );
      if (
        allowHeroEscalation &&
        currentIteration >= 2 &&
        i2vData?.useLightningLora !== false
      ) {
        actionablePatches.push({
          nodeId: i2vNode.id,
          nodeLabel: i2vNode.data.label,
          action: "switch_hero",
          reason: `镜头 S${shotIndex} 第 ${currentIteration} 轮仍未达标 (${overallScore} < ${passScore})，自动由 Draft 升档至 Hero 精修档`,
        });
      }
      if (!hasExistingPatch) {
        actionablePatches.push({
          nodeId: i2vNode.id,
          nodeLabel: i2vNode.data.label,
          action: "bump_seed",
          reason: `镜头 S${shotIndex} 综合评分 ${overallScore} < ${passScore}，建议换 Seed 重抽`,
          suggestedValue: ((i2vData?.seed ?? 100000) + 7919) % 999999,
        });
      }
    }

    shots.push({
      shotIndex,
      nodeId: src.id,
      i2vNodeId: i2vNode?.id,
      t2iNodeId: t2iNode?.id,
      title: src.data.label,
      technicalScore,
      consistencyScore,
      pacingScore,
      overallScore,
      passed,
      matchedCharacterAliases: resolved.matchedAliases,
      matchedSceneAliases: resolved.matchedSceneAliases,
      worldContextInjected,
      metrics,
      issues,
      notes:
        issues.length === 0
          ? "技术流完整性、三合一圣经一致性与微短剧节奏全部达标"
          : issues.join("；"),
    });
  }

  shots.sort((a, b) => a.shotIndex - b.shotIndex);

  const avg = (arr: number[]) =>
    arr.length > 0 ? Math.round(arr.reduce((s, x) => s + x, 0) / arr.length) : 0;

  const technicalScore = avg(shots.map((s) => s.technicalScore));
  const consistencyScore = avg(shots.map((s) => s.consistencyScore));
  const pacingScore = avg(shots.map((s) => s.pacingScore));
  const overallScore = avg(shots.map((s) => s.overallScore));
  const passedShots = shots.filter((s) => s.passed).length;
  const failedShots = shots.length - passedShots;
  const passed = shots.length > 0 && overallScore >= passScore && failedShots === 0;

  return {
    projectId: project.id,
    episodeId,
    episodeCode,
    evaluatedAt: new Date().toISOString(),
    mode,
    passScore,
    technicalScore,
    consistencyScore,
    pacingScore,
    overallScore,
    passed,
    shotCount: shots.length,
    passedShots,
    failedShots,
    shots,
    actionablePatches,
    summary:
      shots.length === 0
        ? `${episodeCode} 暂无可评测分镜（请先执行工作流）`
        : passed
          ? `${episodeCode} 评测通过（综合 ${overallScore} 分 ≥ ${passScore} · ${passedShots}/${shots.length} 镜达标）`
          : `${episodeCode} 未达标（综合 ${overallScore} 分 · ${failedShots} 镜待修 · 已生成 ${actionablePatches.length} 条自动修复补丁）`,
  };
}
