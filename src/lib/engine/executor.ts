import type {
  CharacterAsset,
  CharacterNodeData,
  CharacterOutfit,
  ExecutionSSEEvent,
  ExecutionScope,
  I2VNodeData,
  LipSyncNodeData,
  NodeExecutionLogEntry,
  NodeLogLevel,
  NodeOutputPayload,
  PropAsset,
  PropStateVariant,
  QCNodeData,
  RuntimeSettings,
  SceneAsset,
  ScriptNodeData,
  T2INodeData,
  TTSNodeData,
  UpscaleNodeData,
  WorkflowEdge,
  WorkflowNode,
  WorldContextBible,
} from "@/types/workflow";
import {
  computeContentHash,
  getExecutionSubgraph,
  topologicalLevels,
} from "@/lib/dag/compiler";
import { sha256Hex } from "@/lib/dag/hash";
import { resolveAssetContext } from "@/lib/assets/resolver";
import { evaluateSafetyGuardrail } from "./guardrail";
import { getCachedOutput, resolveLocalMediaPath, setCachedOutput } from "./cache";
import {
  runSandboxCharacter,
  runSandboxI2V,
  runSandboxLipSync,
  runSandboxQC,
  runSandboxScript,
  runSandboxT2I,
  runSandboxTTS,
  runSandboxUpscale,
} from "./adapters/sandbox";
import { runLiveLLMScriptBreakdown } from "./adapters/llm";
import {
  compileCharacterPortraitPromptForFlux,
  compileCharacterPortraitPromptForQwenImage,
  compileI2VMotionPromptAsync,
  compileMultiCharacterEditPrompt,
  compileMultiangleCameraPrompt,
  compilePropStudioTurnaroundPrompt,
  compileSceneConceptPromptForQwenImage,
  compileShotT2IPromptForFlux,
  compileShotT2IPromptForQwenImage,
  resolveI2VDimensions,
} from "./fluxPromptCompiler";
import {
  buildQwenImageEditMultiRefWorkflow,
  buildWan22DualExpertI2VWorkflow,
  buildWan22FunCameraDualExpertWorkflow,
  buildWan22S2VChainedExtendWorkflow,
  buildWanVaceMultiRefWorkflow,
  canUseQwenEdit8StepLora,
  canUseQwenImage2512,
  canUseQwenImageEditMultiRef,
  canUseWan22FunCamera,
  canUseWan22S2V,
  canUseWan22S2VExtend,
  canUseWanFLF2V,
  canUseWanVaceMultiRef,
  detectFaceLockStrategy,
  executeComfyWorkflow,
  findBestWanDistillLora,
  findWan22DualExpertConfig,
  findWan22FunCameraConfig,
  FLUX_PULID_T2I_COMFY_TEMPLATE,
  FLUX_T2I_COMFY_TEMPLATE,
  getComfyInventory,
  injectComfyTemplate,
  LATENTSYNC_LIPSYNC_COMFY_TEMPLATE,
  LTX2_I2V_COMFY_TEMPLATE,
  parseCustomComfyTemplate,
  QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE,
  RIFE_UPSCALE_COMFY_TEMPLATE,
  SDXL_T2I_COMFY_TEMPLATE,
  uploadImageToComfyUI,
  uploadMediaToComfyUI,
  WAN21_FLF2V_COMFY_TEMPLATE,
  WAN22_I2V_COMFY_TEMPLATE,
  WAN22_S2V_COMFY_TEMPLATE,
} from "./adapters/comfyui";
import {
  alignVideoToAudioDuration,
  concatVideosSequentially,
  ensureVideoHasAudioTrack,
  muxAudioIntoVideo,
  probeAudioDuration,
  probeVideoFps,
  runComfyQwen3TTS,
  runLiveTTS,
  runLocalSpeechTTS,
  sliceAudioSegment,
} from "./adapters/tts";
import {
  buildShotContinuityPrompt,
  evaluateLipSyncGate,
  extractLastFrameFromVideo,
} from "./continuity";
import { getDirectorPreset } from "@/lib/directors/presets";
import { runCloudVideoGeneration } from "./adapters/cloud-video";
import { runLiveVLMQualityCheck } from "./adapters/vlm";
import {
  executeWithProviderFallback,
  withGpuSlot,
  withRetryBackoff,
} from "./resilience";

export interface ExecuteWorkflowParams {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  assets: CharacterAsset[];
  scenes?: SceneAsset[];
  props?: PropAsset[];
  worldContext?: WorldContextBible | null;
  scope: ExecutionScope;
  targetNodeId?: string;
  settings: RuntimeSettings;
  forceRefresh?: boolean;
  signal?: AbortSignal;
  onEvent: (event: ExecutionSSEEvent) => void;
}

function createSceneHashKey(sceneKey: string, env: string): string {
  return sha256Hex(`scene_anchor_v1|${sceneKey}|${env}`);
}

function createPropHashKey(propKey: string, spec: string): string {
  return sha256Hex(`prop_anchor_v1|${propKey}|${spec}`);
}

function getUpstreamNodes(
  nodeId: string,
  allNodesMap: Map<string, WorkflowNode>,
  edges: WorkflowEdge[],
  handleFilter?: string
): WorkflowNode[] {
  return edges
    .filter(
      (e) =>
        e.target === nodeId &&
        (!handleFilter || e.targetHandle === handleFilter)
    )
    .map((e) => allNodesMap.get(e.source))
    .filter((n): n is WorkflowNode => Boolean(n));
}

function nodeToCharacterAsset(node: WorkflowNode): CharacterAsset | null {
  if (node.data.nodeType !== "character") return null;
  const d = node.data as CharacterNodeData;
  return {
    id: d.assetId || node.id,
    alias: d.alias,
    name: d.name,
    role: d.role,
    personality: d.personality,
    personalityAnchors: d.personalityAnchors,
    signatureProps: d.signatureProps,
    physicalSpecs: d.physicalSpecs,
    facialDna: d.facialDna,
    appearance: d.appearance,
    outfit: d.outfit,
    outfits: d.outfits,
    defaultOutfitId: d.defaultOutfitId,
    styleTags: d.styleTags,
    loraName: d.loraName,
    voiceId: d.voiceId,
    accentColor: d.accentColor,
    referenceImages: d.output?.imageUrl ? [d.output.imageUrl] : [],
    syntheticOnly: true,
  };
}

function inferTroubleshootingHint(errorMessage: string, nodeType: string): string {
  const m = errorMessage.toLowerCase();
  if (m.includes("comfyui /prompt") && m.includes("400")) {
    return "ComfyUI 工作流校验失败 (HTTP 400)：常见原因是节点指定的 Checkpoint/UNET/LoRA 文件名未安装或自定义节点缺失。请展开上方报错明细查看具体节点号，或在「设置 → 自定义 ComfyUI 模板」粘贴您本机导出的 API JSON。";
  }
  if (m.includes("econnrefused") || m.includes("fetch failed") || m.includes("network")) {
    return "网络连接失败：请打开右上角「运行引擎配置」检查目标服务（ComfyUI / LLM / TTS / 云端视频 API）是否已启动、端口与 Base URL 是否可达，或临时切回 Sandbox 模式验证管线。";
  }
  if (m.includes("401") || m.includes("403") || m.includes("unauthorized") || m.includes("api key")) {
    return "鉴权失败 (401/403)：请检查对应模型的 API Key 是否有效、额度是否充足或模型 ID 是否有权访问。";
  }
  if (m.includes("429") || m.includes("rate limit") || m.includes("quota")) {
    return "触发限流或配额不足 (429)：请稍后重试，或在「设置」中调低 GPU 并发数 / 开启自动降级链。";
  }
  if (m.includes("合规安全") || m.includes("csam") || m.includes("ncii") || m.includes("guardrail")) {
    return "触发合规安全护栏：请检查当前节点 Prompt、台词或角色设定中是否误含受限词，修改为合规虚拟角色与影视化描述后重跑。";
  }
  if (m.includes("ffmpeg") || m.includes("ffprobe") || m.includes("enoent")) {
    return "本机音视频工具异常：请确认系统 PATH 中已安装 ffmpeg / ffprobe，且上游生成的媒体文件未被清理。";
  }
  if (m.includes("timeout") || m.includes("timed out") || m.includes("abort")) {
    return "执行超时：下游推理耗时较长，建议先切换 Draft/Lightning 4 步加速档验证，或检查 GPU 队列是否积压。";
  }
  if (nodeType === "i2v" || nodeType === "lipsync" || nodeType === "upscale") {
    return "请检查上游图像/音频/视频节点是否已成功产出，可点击节点底部「跑至此」按拓扑顺序重算上游依赖。";
  }
  return "请展开下方错误堆栈与节点输入详情定位异常参数，必要时点击「强制重跑（跳过缓存）」复现排查。";
}

export async function executeWorkflowDAG(
  params: ExecuteWorkflowParams
): Promise<void> {
  const startedAt = Date.now();
  const {
    nodes,
    edges,
    assets,
    scenes = [],
    props = [],
    worldContext = null,
    scope,
    targetNodeId,
    settings,
    forceRefresh = false,
    signal,
    onEvent,
  } = params;

  const throwIfAborted = () => {
    if (signal?.aborted) {
      throw new Error("任务已被用户手动中断（已完成节点已自动保存，支持断点续跑）");
    }
  };

  const subgraph = getExecutionSubgraph(nodes, edges, scope, targetNodeId);
  const levels = topologicalLevels(subgraph.nodes, subgraph.edges);

  const liveNodeMap = new Map<string, WorkflowNode>(
    nodes.map((n) => [n.id, structuredClone(n)])
  );

  const runtimeSceneRefs = new Map<string, string>();
  const runtimePropRefs = new Map<string, string>();

  const effectiveAssets = (): CharacterAsset[] => {
    const map = new Map<string, CharacterAsset>();
    const idByAlias = new Map<string, string>();
    for (const a of assets) {
      map.set(a.id, a);
      if (a.alias) idByAlias.set(a.alias.toLowerCase(), a.id);
    }
    for (const n of liveNodeMap.values()) {
      const ca = nodeToCharacterAsset(n);
      if (!ca) continue;
      const existingId =
        map.has(ca.id)
          ? ca.id
          : ca.alias
            ? idByAlias.get(ca.alias.toLowerCase())
            : undefined;
      const existing = existingId ? map.get(existingId) : undefined;
      if (existing) {
        const mergedRefs = Array.from(
          new Set(
            [...ca.referenceImages, ...(existing.referenceImages ?? [])].filter(
              Boolean
            )
          )
        );
        const existingOutfitImgById = new Map(
          (existing.outfits ?? [])
            .filter((o) => o.referenceImageUrl)
            .map((o) => [o.id, o.referenceImageUrl])
        );
        const mergedOutfits = (ca.outfits ?? existing.outfits ?? []).map((o) => ({
          ...o,
          referenceImageUrl:
            o.referenceImageUrl ?? existingOutfitImgById.get(o.id),
        }));
        map.set(existing.id, {
          ...existing,
          ...ca,
          id: existing.id,
          physicalSpecs: ca.physicalSpecs || existing.physicalSpecs,
          facialDna: ca.facialDna ?? existing.facialDna,
          outfits: mergedOutfits.length > 0 ? mergedOutfits : existing.outfits,
          referenceImages: mergedRefs,
        });
      } else {
        map.set(ca.id, ca);
        if (ca.alias) idByAlias.set(ca.alias.toLowerCase(), ca.id);
      }
    }
    return Array.from(map.values());
  };

  let executed = 0;
  let cached = 0;
  let failed = 0;
  let logSeq = 0;

  const emitNodeLog = (
    node: WorkflowNode,
    level: NodeLogLevel,
    stage: string,
    message: string,
    detail?: Record<string, unknown>
  ): NodeExecutionLogEntry => {
    const entry: NodeExecutionLogEntry = {
      id: `nlog_${Date.now().toString(36)}_${++logSeq}`,
      timestamp: new Date().toISOString(),
      level,
      stage,
      message,
      detail,
    };
    const prev = Array.isArray(node.data.logs) ? node.data.logs : [];
    node.data.logs = [...prev.slice(-39), entry];
    onEvent({
      type: "node:log",
      nodeId: node.id,
      nodeLabel: node.data.label,
      nodeType: node.type,
      log: entry,
      message: `[${node.data.label}] ${message}`,
    });
    return entry;
  };

  /**
   * Reusable single-node runner so QC Self-Healing can genuinely re-run an upstream
   * I2V/T2I node with a fresh Seed and push updated artifacts straight back to the canvas.
   */
  const runSingleNode = async (
    node: WorkflowNode,
    bypassCache: boolean
  ): Promise<NodeOutputPayload> => {
    const nodeId = node.id;
    const nodeStart = Date.now();

    const allUpstream = getUpstreamNodes(nodeId, liveNodeMap, edges);
    const upstreamHashes: Record<string, string> = {};
    for (const up of allUpstream) {
      upstreamHashes[up.id] = up.data.contentHash ?? up.id;
    }

    emitNodeLog(
      node,
      "info",
      "inputs",
      `开始执行节点（模式 ${settings.mode.toUpperCase()} · 上游依赖 ${allUpstream.length} 个）`,
      {
        nodeId,
        nodeType: node.type,
        runtimeMode: settings.mode,
        bypassCache: bypassCache || forceRefresh,
        upstreamNodes: allUpstream.map((u) => ({
          id: u.id,
          type: u.type,
          status: u.data.status,
          hash: u.data.contentHash?.slice(0, 8),
        })),
      }
    );

    const connectedAssets = allUpstream
      .map(nodeToCharacterAsset)
      .filter((a): a is CharacterAsset => Boolean(a));

    const rawPrompt =
      "prompt" in node.data
        ? String(node.data.prompt)
        : "storyInput" in node.data
          ? String(node.data.storyInput)
          : "dialogue" in node.data
            ? String(node.data.dialogue)
            : "";

    const resolved = resolveAssetContext({
      prompt: rawPrompt,
      vaultAssets: effectiveAssets(),
      connectedAssets,
      vaultScenes: scenes,
      vaultProps: props,
      explicitPropAliases:
        node.data.nodeType === "t2i"
          ? (node.data as T2INodeData).propAliases
          : undefined,
      worldContext,
      characterOutfits:
        node.data.nodeType === "t2i"
          ? (node.data as T2INodeData).characterOutfits
          : undefined,
      propStates:
        node.data.nodeType === "t2i"
          ? (node.data as T2INodeData).propStates
          : undefined,
    });

    if (
      resolved.matchedAliases.length > 0 ||
      resolved.matchedSceneAliases.length > 0 ||
      resolved.matchedPropAliases.length > 0 ||
      resolved.loraList.length > 0
    ) {
      emitNodeLog(
        node,
        "debug",
        "bible",
        `已编译四维圣经：角色 [${resolved.matchedAliases.join(", ") || "无"}] · 道具 [${resolved.matchedPropAliases.join(", ") || "无"}] · 场景 [${resolved.matchedSceneAliases.join(", ") || "无"}] · LoRA [${resolved.loraList.join(", ") || "无"}]`,
        {
          matchedAliases: resolved.matchedAliases,
          matchedProps: resolved.matchedPropAliases,
          matchedScenes: resolved.matchedSceneAliases,
          loras: resolved.loraList,
          assetDigest: resolved.assetDigest.slice(0, 12),
          compiledPrompt: resolved.compiledPrompt.slice(0, 320),
        }
      );
    }

    const guard = evaluateSafetyGuardrail([
      rawPrompt,
      resolved.compiledPrompt,
      node.data.nodeType === "character"
        ? `${node.data.appearance} ${node.data.outfit}`
        : "",
    ]);
    if (!guard.allowed) {
      emitNodeLog(
        node,
        "error",
        "guardrail",
        `合规安全护栏拦截（${guard.code ?? "BLOCKED"}）：${guard.reason ?? "触发安全策略"}`,
        { code: guard.code, rawPromptPreview: rawPrompt.slice(0, 140) }
      );
      throw new Error(guard.reason ?? "触发合规安全护栏拦截");
    }

    const contentHash = computeContentHash({
      node,
      runtimeMode: settings.mode,
      upstreamHashes,
      assetDigest: resolved.assetDigest,
    });

    if (
      !bypassCache &&
      !forceRefresh &&
      node.type !== "timeline" &&
      node.type !== "iterator"
    ) {
      const hit = await getCachedOutput(contentHash);
      if (hit) {
        const cachedPayload: NodeOutputPayload = {
          ...hit,
          executionMs: 0,
        };
        node.data.contentHash = contentHash;
        node.data.output = cachedPayload;
        node.data.status = "cached";
        node.data.progress = 100;
        cached++;
        emitNodeLog(
          node,
          "cache",
          "cache",
          `命中 SHA-256 内容寻址缓存 #${contentHash.slice(0, 8)}，零算力直接复用`,
          {
            contentHash,
            provider: cachedPayload.provider,
            summary: cachedPayload.summary,
          }
        );
        onEvent({
          type: "node:cached",
          nodeId,
          nodeLabel: node.data.label,
          nodeType: node.type,
          contentHash,
          output: cachedPayload,
          progress: 100,
          message: "命中 SHA-256 内容缓存，零算力复用",
        });
        return cachedPayload;
      }
    }

    emitNodeLog(
      node,
      "debug",
      "cache",
      bypassCache || forceRefresh
        ? `强制重跑（跳过缓存），内容指纹 #${contentHash.slice(0, 8)}`
        : `未命中缓存 #${contentHash.slice(0, 8)}，开始调度执行引擎`,
      { contentHash, forceRefresh, bypassCache }
    );

    onEvent({ type: "node:progress", nodeId, progress: 28 });

    let output: NodeOutputPayload;
    let usedDegradedFallback = false;

    switch (node.type) {
      case "script": {
        const d = node.data as ScriptNodeData;
        if (d.pipelineConfig && d.storyInput.trim().length >= 10) {
          const { runMultiAgentPipeline } = await import(
            "@/lib/agent/pipeline/orchestrator"
          );
          const pipelineRes = await runMultiAgentPipeline({
            title: d.label,
            novelText: d.storyInput,
            genre: d.genre,
            directorStyleId: worldContext?.directorStyleId,
            episodeCount: 1,
            shotsPerEpisode: d.shotCount,
            maxMaterializedEpisodes: 1,
            targetEpisodeDurationSec: Math.min(
              150,
              Math.max(30, d.shotCount * 9)
            ),
            preferredCharacters: effectiveAssets(),
            existingScenes: scenes,
            existingWorldContext: worldContext,
            pipelineConfig: d.pipelineConfig,
            settings,
            signal,
            onTraceUpdate: (_all, active) => {
              if (active.status === "completed") {
                emitNodeLog(
                  node,
                  "success",
                  "adapter",
                  `[${active.name}] ${active.summary ?? "精修完成"} (${active.mode ?? "sandbox"} · ${active.durationMs ?? 0}ms)`,
                  {
                    agentId: active.agentId,
                    highlights: active.highlights,
                    metrics: active.metrics,
                  }
                );
              }
            },
          });
          const polishedShots = pipelineRes.episodeDrafts[0]?.shots ?? [];
          onEvent({
            type: "node:patched",
            nodeId,
            patch: {
              storyboardShots: polishedShots,
              agentTraces: pipelineRes.traces,
              auditReport: pipelineRes.audit,
              pipelineConfig: pipelineRes.pipelineConfig,
            },
          });
          output = {
            summary: `多 Agent 流水线（${pipelineRes.pipelineConfig.enabledAgents.length} 工种）精修完成 · 制片评分 ${pipelineRes.audit.score}/100`,
            shots: polishedShots,
            text: polishedShots
              .map((s) => `[S${s.shotIndex}] ${s.title}`)
              .join("\n"),
            provider: `multi-agent:${pipelineRes.mode}`,
            updatedAt: new Date().toISOString(),
          };
        } else if (
          settings.mode === "live" &&
          settings.llm.baseUrl &&
          settings.llm.apiKey
        ) {
          const res = await runLiveLLMScriptBreakdown({
            data: d,
            vaultAssets: effectiveAssets(),
            worldContext,
            settings: settings.llm,
          });
          output = {
            summary: res.summary,
            shots: res.shots,
            text: res.shots.map((s) => `[S${s.shotIndex}] ${s.title}`).join("\n"),
            provider: `live:${settings.llm.model}`,
            updatedAt: new Date().toISOString(),
          };
        } else {
          output = await runSandboxScript(d, effectiveAssets(), worldContext);
        }
        break;
      }

      case "character": {
        const cd = node.data as CharacterNodeData;
        const maxGpuConc = settings.resilience?.comfyMaxConcurrency ?? 1;
        const allowFallback = settings.resilience?.enableFallbackChain !== false;
        const useLiveComfy =
          settings.mode === "live" &&
          settings.comfyui.enabled &&
          Boolean(settings.comfyui.serverUrl);

        if (useLiveComfy) {
          const allEffective = effectiveAssets();
          const foundIdx = allEffective.findIndex(
            (a) => a.id === (cd.assetId || nodeId) || a.alias === cd.alias
          );
          const castIndex =
            typeof cd.facialDna?.castSlot === "number"
              ? cd.facialDna.castSlot
              : Math.max(0, foundIdx);
          const charInput = {
            id: cd.assetId || nodeId,
            name: cd.name,
            alias: cd.alias,
            role: cd.role,
            appearance: cd.appearance,
            outfit: cd.outfit,
            facialDna: cd.facialDna,
            outfits: cd.outfits,
            defaultOutfitId: cd.defaultOutfitId,
            personality: cd.personality,
            personalityAnchors: cd.personalityAnchors,
            signatureProps: cd.signatureProps,
            styleTags: cd.styleTags,
            voiceId: cd.voiceId,
            castIndex,
          };

          const runComfyCharacter = async (): Promise<NodeOutputPayload> =>
            withGpuSlot(maxGpuConc, async () => {
              const inv = !settings.comfyui.customT2iTemplate
                ? await getComfyInventory(settings.comfyui.serverUrl).catch(() => null)
                : null;
              const useQwen2512 =
                !settings.comfyui.customT2iTemplate && canUseQwenImage2512(inv);

              if (useQwen2512) {
                const compiledQwen = compileCharacterPortraitPromptForQwenImage({
                  character: charInput,
                  worldContext,
                });
                emitNodeLog(
                  node,
                  "info",
                  "adapter",
                  `调用 ComfyUI Qwen-Image 2512 原生中文防撞脸定妆照 (${settings.comfyui.serverUrl}) · @${cd.alias} [${compiledQwen.gender === "male" ? "男性锁性" : "女性锁性"} · 卡位#${castIndex}] · Seed ${compiledQwen.distinctSeed}`,
                  {
                    engine: "qwen-image-2512",
                    alias: cd.alias,
                    gender: compiledQwen.gender,
                    castIndex,
                    seed: compiledQwen.distinctSeed,
                    promptPreview: compiledQwen.prompt.slice(0, 260),
                  }
                );
                const wf = injectComfyTemplate(QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE, {
                  PROMPT: compiledQwen.prompt,
                  NEGATIVE_PROMPT: compiledQwen.negativePrompt,
                  SEED: compiledQwen.distinctSeed,
                  STEPS: 8,
                  WIDTH: 768,
                  HEIGHT: 1024,
                });
                const comfyRes = await executeComfyWorkflow({
                  serverUrl: settings.comfyui.serverUrl,
                  workflow: wf,
                  contentHash,
                  mediaKind: "image",
                  onProgress: (p, step) =>
                    onEvent({
                      type: "node:progress",
                      nodeId,
                      progress: p,
                      stepProgress: step,
                    }),
                  onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
                });
                return {
                  summary: `ComfyUI Qwen-Image 2512 防撞脸定妆照已生成 (@${cd.alias})`,
                  imageUrl: comfyRes.fileUrl,
                  posterUrl: comfyRes.fileUrl,
                  compiledPrompt: compiledQwen.prompt,
                  matchedAliases: [`@${cd.alias}`],
                  loras: cd.loraName ? [cd.loraName] : [],
                  comfyPromptId: comfyRes.promptId,
                  provider: "live:comfyui-qwen-image-character",
                  updatedAt: new Date().toISOString(),
                };
              }

              const compiledChar = compileCharacterPortraitPromptForFlux({
                character: charInput,
                worldContext,
              });
              const charPrompt = compiledChar.prompt;
              const charSeed = compiledChar.distinctSeed;

              emitNodeLog(
                node,
                "info",
                "adapter",
                `调用 ComfyUI Flux 实拍角色定妆照渲染 (${settings.comfyui.serverUrl}) · @${cd.alias} [${compiledChar.gender === "male" ? "男性锁性" : "女性锁性"} · 卡位#${castIndex}] · Seed ${charSeed}`,
                {
                  engine: "flux-dev",
                  alias: cd.alias,
                  gender: compiledChar.gender,
                  castIndex,
                  seed: charSeed,
                  promptPreview: charPrompt.slice(0, 260),
                }
              );

              const baseTemplate = parseCustomComfyTemplate(
                settings.comfyui.customT2iTemplate,
                FLUX_T2I_COMFY_TEMPLATE
              );
              const wf = injectComfyTemplate(baseTemplate, {
                PROMPT: charPrompt,
                NEGATIVE_PROMPT: compiledChar.negativePrompt,
                SEED: charSeed,
                STEPS: 20,
                WIDTH: 768,
                HEIGHT: 1024,
                LORA_NAME: cd.loraName || "none",
                LORA_STRENGTH: 0.75,
              });
              const comfyRes = await executeComfyWorkflow({
                serverUrl: settings.comfyui.serverUrl,
                workflow: wf,
                contentHash,
                mediaKind: "image",
                onProgress: (p, step) =>
                  onEvent({
                    type: "node:progress",
                    nodeId,
                    progress: p,
                    stepProgress: step,
                  }),
                onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
              });
              return {
                summary: `ComfyUI Flux 实拍定妆参考图已生成 (@${cd.alias})`,
                imageUrl: comfyRes.fileUrl,
                posterUrl: comfyRes.fileUrl,
                compiledPrompt: charPrompt,
                matchedAliases: [`@${cd.alias}`],
                loras: cd.loraName ? [cd.loraName] : [],
                comfyPromptId: comfyRes.promptId,
                provider: "live:comfyui-flux-character",
                updatedAt: new Date().toISOString(),
              };
            });

          const charExec = await executeWithProviderFallback(
            [
              { name: "live:comfyui-character", run: runComfyCharacter },
              {
                name: "sandbox-character",
                run: () => runSandboxCharacter(cd, contentHash),
              },
            ],
            {
              enableFallback: allowFallback,
              onFallback: (_failedName, _nextName, reason) => {
                emitNodeLog(
                  node,
                  "warn",
                  "fallback",
                  `角色定妆照 Live ComfyUI 失败（${reason}），已自动降级为 Sandbox 角色参考卡`
                );
              },
            }
          );
          if (charExec.fallbackUsed) usedDegradedFallback = true;
          output = charExec.result;
        } else {
          output = await runSandboxCharacter(cd, contentHash);
        }
        break;
      }

      case "iterator": {
        const shotParent = allUpstream.find((u) => u.data.output?.shots);
        const shots = shotParent?.data.output?.shots ?? [];
        output = {
          summary: `已就绪 ${shots.length} 个分镜，可一键扇出并行链`,
          shots,
          provider: "dag-iterator",
          updatedAt: new Date().toISOString(),
        };
        break;
      }

      case "t2i": {
        const d = node.data as T2INodeData;
        onEvent({ type: "node:progress", nodeId, progress: 55 });
        const maxGpuConc = settings.resilience?.comfyMaxConcurrency ?? 1;
        const allowFallback = settings.resilience?.enableFallbackChain !== false;
        const useLiveComfy =
          settings.mode === "live" &&
          settings.comfyui.enabled &&
          Boolean(settings.comfyui.serverUrl);
        const isSdxl = d.model === "sdxl-illustrious";
        const isQwenImage = d.model === "qwen-image";
        const comfyEngineLabel = isSdxl
          ? "live:comfyui-sdxl"
          : isQwenImage
            ? "live:comfyui-qwen-image"
            : "live:comfyui-flux";

        const scriptNodeDataForT2I = Array.from(liveNodeMap.values()).find(
          (n) => n.data.nodeType === "script"
        )?.data as ScriptNodeData | undefined;
        const currentShotSpec = (
          scriptNodeDataForT2I?.storyboardShots ??
          scriptNodeDataForT2I?.output?.shots ??
          []
        ).find((s) => s.shotIndex === d.shotIndex);
        const matchingShotTtsForT2I = Array.from(liveNodeMap.values()).find(
          (n) =>
            n.data.nodeType === "tts" &&
            (n.data as TTSNodeData).shotIndex === d.shotIndex
        )?.data as TTSNodeData | undefined;

        const continuity = buildShotContinuityPrompt({
          node,
          compiledBasePrompt: resolved.compiledPrompt,
          allNodes: Array.from(liveNodeMap.values()),
          worldContext,
        });
        if (continuity.plotBeatSummary || continuity.continuityAnchor) {
          emitNodeLog(
            node,
            "debug",
            "continuity",
            `已注入剧情与连贯锚点：${[continuity.plotBeatSummary, continuity.continuityAnchor].filter(Boolean).join(" · ")}`,
            {
              plotBeatSummary: continuity.plotBeatSummary,
              continuityAnchor: continuity.continuityAnchor,
              enhancedPromptPreview: continuity.enhancedPrompt.slice(0, 320),
            }
          );
        }

        emitNodeLog(
          node,
          "info",
          "adapter",
          `调用 T2I 引擎：${useLiveComfy ? `ComfyUI ${isSdxl ? "SDXL RealVisXL" : isQwenImage ? "Qwen-Image 2512" : "Flux.1 Dev / Qwen-Edit"} (${settings.comfyui.serverUrl})` : `Sandbox (${d.model})`} · ${d.aspectRatio} · Seed ${d.seed} · ${d.steps} 步`,
          {
            engine: useLiveComfy ? comfyEngineLabel : d.model,
            aspectRatio: d.aspectRatio,
            seed: d.seed,
            steps: d.steps,
            loraStrength: d.loraStrength,
            resolvedOutfits: Object.fromEntries(
              Object.entries(resolved.resolvedOutfits).map(([k, v]) => [k, v.name])
            ),
          }
        );

        const resolveNonSvgPortrait = (asset: CharacterAsset): string | null => {
          const outfitRef = resolved.resolvedOutfits[asset.alias]?.referenceImageUrl;
          const upstreamImg = allUpstream.find(
            (u) =>
              u.data.nodeType === "character" &&
              (u.data.alias === asset.alias || u.data.assetId === asset.id) &&
              u.data.output?.imageUrl
          )?.data.output?.imageUrl;
          const liveCharImg = Array.from(liveNodeMap.values()).find(
            (u) =>
              u.data.nodeType === "character" &&
              (u.data.alias === asset.alias ||
                u.data.assetId === asset.id ||
                u.data.name === asset.name) &&
              u.data.output?.imageUrl
          )?.data.output?.imageUrl;
          const candidates = [
            outfitRef,
            asset.referenceImages?.[0],
            upstreamImg,
            liveCharImg,
          ];
          for (const c of candidates) {
            if (c && !/\.svg($|\?)/i.test(c)) return c;
          }
          return null;
        };

        const runComfyT2I = async (): Promise<NodeOutputPayload> =>
          withGpuSlot(maxGpuConc, async () => {
            const dims =
              d.aspectRatio === "16:9"
                ? { w: 1024, h: 576 }
                : d.aspectRatio === "1:1"
                  ? { w: 1024, h: 1024 }
                  : { w: 768, h: 1344 };

            const inv = !settings.comfyui.customT2iTemplate
              ? await getComfyInventory(settings.comfyui.serverUrl).catch(() => null)
              : null;

            // Auto-anchor missing scene concept art once per DAG run via Qwen-Image 2512
            // so every shot in the same #scene keeps consistent architecture & practical lighting.
            const sceneAsset = resolved.matchedScenes[0] ?? null;
            if (
              sceneAsset &&
              !isSdxl &&
              !settings.comfyui.customT2iTemplate &&
              canUseQwenImage2512(inv)
            ) {
              const sceneKey = sceneAsset.id || sceneAsset.alias;
              const existingSceneImg =
                runtimeSceneRefs.get(sceneKey) ??
                (sceneAsset.referenceImageUrl &&
                !/\.svg($|\?)/i.test(sceneAsset.referenceImageUrl)
                  ? sceneAsset.referenceImageUrl
                  : undefined);
              if (existingSceneImg) {
                sceneAsset.referenceImageUrl = existingSceneImg;
              } else {
                try {
                  const scenePrompt = compileSceneConceptPromptForQwenImage({
                    scene: sceneAsset,
                    worldContext,
                  });
                  const sceneWf = injectComfyTemplate(
                    QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE,
                    {
                      PROMPT: scenePrompt.prompt,
                      NEGATIVE_PROMPT: scenePrompt.negativePrompt,
                      SEED: 410000 + Math.abs(sceneKey.charCodeAt(0) || 1) * 97,
                      STEPS: 8,
                      WIDTH: dims.w,
                      HEIGHT: dims.h,
                    }
                  );
                  const sceneHash = createSceneHashKey(sceneKey, sceneAsset.environment);
                  const sceneRes = await executeComfyWorkflow({
                    serverUrl: settings.comfyui.serverUrl,
                    workflow: sceneWf,
                    contentHash: sceneHash,
                    mediaKind: "image",
                    onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
                  });
                  runtimeSceneRefs.set(sceneKey, sceneRes.fileUrl);
                  sceneAsset.referenceImageUrl = sceneRes.fileUrl;
                  emitNodeLog(
                    node,
                    "info",
                    "adapter",
                    `已自动锁定场景空间视觉锚点 #${sceneAsset.alias} (${sceneRes.fileUrl})，后续同场景分镜自动对齐空间布景`
                  );
                } catch {
                  // non-fatal: fall back cleanly to scene text description
                }
              }
            }

            // Auto-anchor missing prop turnaround studio master once per DAG run via Qwen-Image 2512
            const primaryProp = resolved.matchedProps[0] ?? null;
            const resolveNonSvgPropUrl = (prop: PropAsset): string | null => {
              const stUrl = resolved.resolvedPropStates[prop.alias]?.referenceImageUrl;
              const candidates = [
                stUrl,
                runtimePropRefs.get(prop.id || prop.alias),
                ...(prop.referenceImages ?? []),
              ];
              for (const c of candidates) {
                if (c && !/\.svg($|\?)/i.test(c)) return c;
              }
              return null;
            };

            if (
              primaryProp &&
              !resolveNonSvgPropUrl(primaryProp) &&
              !primaryProp.isRealProductPhoto &&
              !isSdxl &&
              !settings.comfyui.customT2iTemplate &&
              canUseQwenImage2512(inv)
            ) {
              try {
                const propKey = primaryProp.id || primaryProp.alias;
                const propPrompt = compilePropStudioTurnaroundPrompt({
                  prop: primaryProp,
                  worldContext,
                });
                const propWf = injectComfyTemplate(
                  QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE,
                  {
                    PROMPT: propPrompt.prompt,
                    NEGATIVE_PROMPT: propPrompt.negativePrompt,
                    SEED: 520000 + Math.abs(propKey.charCodeAt(0) || 1) * 131,
                    STEPS: 8,
                    WIDTH: 1024,
                    HEIGHT: 1024,
                  }
                );
                const propHash = createPropHashKey(
                  propKey,
                  primaryProp.materialSpec || primaryProp.description
                );
                const propRes = await executeComfyWorkflow({
                  serverUrl: settings.comfyui.serverUrl,
                  workflow: propWf,
                  contentHash: propHash,
                  mediaKind: "image",
                  onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
                });
                runtimePropRefs.set(propKey, propRes.fileUrl);
                primaryProp.referenceImages = [propRes.fileUrl, ...(primaryProp.referenceImages ?? [])];
                emitNodeLog(
                  node,
                  "info",
                  "adapter",
                  `已自动锁定核心道具棚拍母版 $${primaryProp.alias} (${propRes.fileUrl})，跨镜外观将保持像素级一致`
                );
              } catch {
                // non-fatal fallback to text prop spec
              }
            }

            // Real commercial product photo protection: for pure product insert shots,
            // preserve the uploaded crisp real photo directly so brand logos & packaging labels never morph.
            const activeAnglePreset =
              d.cameraAnglePreset ?? currentShotSpec?.cameraAnglePreset;
            if (
              primaryProp?.isRealProductPhoto &&
              (activeAnglePreset === "prop_insert" || resolved.matchedAssets.length === 0)
            ) {
              const realPhotoUrl = resolveNonSvgPropUrl(primaryProp);
              if (realPhotoUrl) {
                emitNodeLog(
                  node,
                  "info",
                  "adapter",
                  `商业真实商品图零畸变保护已生效 · $${primaryProp.alias} (${realPhotoUrl})，跳过扩散重绘直通下游特写视频`,
                  { propAlias: primaryProp.alias, realPhotoUrl }
                );
                return {
                  summary: `真实商品原图直出锁定 · $${primaryProp.alias}（Logo 零畸变保护）`,
                  imageUrl: realPhotoUrl,
                  posterUrl: realPhotoUrl,
                  compiledPrompt: d.prompt,
                  matchedAliases: [
                    ...resolved.matchedAliases,
                    ...resolved.matchedPropAliases,
                    ...resolved.matchedSceneAliases,
                  ],
                  loras: resolved.loraList,
                  provider: "live:real-product-photo-lock",
                  updatedAt: new Date().toISOString(),
                };
              }
            }

            // ── Path 1 (v0.34+v0.36+v0.37): Qwen-Image-Edit 2511 Multi-Ref Composition (Char + Prop + Scene) ──
            if (
              !isSdxl &&
              !settings.comfyui.customT2iTemplate &&
              canUseQwenImageEditMultiRef(inv) &&
              (resolved.matchedAssets.length >= 1 || resolved.matchedProps.length >= 1)
            ) {
              const charsWithPortraits = resolved.matchedAssets
                .slice(0, 2)
                .map((asset) => ({
                  asset,
                  portraitUrl: resolveNonSvgPortrait(asset),
                  outfit: resolved.resolvedOutfits[asset.alias] ?? {
                    id: "default",
                    name: "默认造型",
                    sceneContext: "默认场景",
                    description: asset.outfit,
                  },
                }))
                .filter((x): x is { asset: CharacterAsset; portraitUrl: string; outfit: { id: string; name: string; sceneContext: string; description: string; referenceImageUrl?: string } } =>
                  Boolean(x.portraitUrl)
                );

              const propsWithRefs = resolved.matchedProps
                .slice(0, 1)
                .map((prop) => ({
                  asset: prop,
                  propUrl: resolveNonSvgPropUrl(prop),
                  state: resolved.resolvedPropStates[prop.alias] ?? {
                    id: "default",
                    name: "标准状态",
                    description: prop.description,
                  },
                }))
                .filter((x): x is { asset: PropAsset; propUrl: string; state: PropStateVariant } =>
                  Boolean(x.propUrl)
                );

              const sceneImgUrl =
                sceneAsset?.referenceImageUrl &&
                !/\.svg($|\?)/i.test(sceneAsset.referenceImageUrl)
                  ? sceneAsset.referenceImageUrl
                  : null;

              if (charsWithPortraits.length >= 1 || propsWithRefs.length >= 1) {
                let uploaded1: string | undefined;
                let uploaded2: string | undefined;
                let uploaded3: string | undefined;
                let nextSlot: 1 | 2 | 3 | 4 = 1;
                const charSlots: Array<{ asset: CharacterAsset; outfit: CharacterOutfit; imageSlot: 1 | 2 | 3 }> = [];
                const propSlots: Array<{ asset: PropAsset; state: PropStateVariant; imageSlot: 1 | 2 | 3 }> = [];
                let sceneImageSlot: 2 | 3 | undefined;

                // 3-slot priority: Characters (up to 2) -> Prop (highest commercial priority) -> Scene backdrop
                for (const c of charsWithPortraits) {
                  if (nextSlot > 3) break;
                  const slot = nextSlot as 1 | 2 | 3;
                  const up = await uploadImageToComfyUI({
                    serverUrl: settings.comfyui.serverUrl,
                    imageUrl: c.portraitUrl,
                  });
                  if (slot === 1) uploaded1 = up;
                  else if (slot === 2) uploaded2 = up;
                  else uploaded3 = up;
                  charSlots.push({ asset: c.asset, outfit: c.outfit, imageSlot: slot });
                  nextSlot = (slot + 1) as 1 | 2 | 3 | 4;
                }
                for (const pr of propsWithRefs) {
                  if (nextSlot > 3) break;
                  const slot = nextSlot as 1 | 2 | 3;
                  const up = await uploadImageToComfyUI({
                    serverUrl: settings.comfyui.serverUrl,
                    imageUrl: pr.propUrl,
                  });
                  if (slot === 1) uploaded1 = up;
                  else if (slot === 2) uploaded2 = up;
                  else uploaded3 = up;
                  propSlots.push({ asset: pr.asset, state: pr.state, imageSlot: slot });
                  nextSlot = (slot + 1) as 1 | 2 | 3 | 4;
                }
                if (sceneImgUrl && (nextSlot === 2 || nextSlot === 3)) {
                  const up = await uploadImageToComfyUI({
                    serverUrl: settings.comfyui.serverUrl,
                    imageUrl: sceneImgUrl,
                  });
                  if (nextSlot === 2) uploaded2 = up;
                  else uploaded3 = up;
                  sceneImageSlot = nextSlot;
                }

                const shouldUseMultiCharEdit = charSlots.length >= 2;
                if (uploaded1) {
                  const baseChinesePrompt = activeAnglePreset
                    ? compileMultiangleCameraPrompt(activeAnglePreset, d.prompt)
                    : d.prompt;
                  const editCompiled = compileMultiCharacterEditPrompt({
                    rawChinesePrompt: baseChinesePrompt,
                    characters: charSlots,
                    props: propSlots,
                    scene: sceneAsset,
                    sceneImageSlot,
                    shotSpec: currentShotSpec,
                    continuityAnchor: continuity.continuityAnchor,
                    emotion: matchingShotTtsForT2I?.emotion,
                    worldContext,
                  });
                  const use8Step = canUseQwenEdit8StepLora(inv);

                  const slotDesc = [
                    ...charSlots.map((c) => `@${c.asset.alias}[${c.outfit.name}]`),
                    ...propSlots.map((p) => `$${p.asset.alias}[${p.state.name}]`),
                    sceneImageSlot ? `#${sceneAsset?.alias}` : "",
                  ]
                    .filter(Boolean)
                    .join(" + ");

                  emitNodeLog(
                    node,
                    "info",
                    "adapter",
                    `启用 Qwen-Image-Edit 2511 多参考像素锁合成 (${use8Step ? "8步高遵循" : "4步"}) · ${slotDesc}`,
                    {
                      engine: "qwen-image-edit-2511",
                      steps: use8Step ? 8 : 4,
                      image1: uploaded1,
                      image2: uploaded2,
                      image3: uploaded3,
                      promptPreview: editCompiled.prompt.slice(0, 500),
                    }
                  );

                  const editWf = buildQwenImageEditMultiRefWorkflow({
                    prompt: editCompiled.prompt,
                    negativePrompt: editCompiled.negativePrompt,
                    image1: uploaded1,
                    image2: uploaded2,
                    image3: uploaded3,
                    width: dims.w,
                    height: dims.h,
                    seed: d.seed,
                    use8StepLora: use8Step,
                    steps: use8Step ? 8 : 4,
                  });
                  const comfyRes = await executeComfyWorkflow({
                    serverUrl: settings.comfyui.serverUrl,
                    workflow: editWf,
                    contentHash,
                    mediaKind: "image",
                    onProgress: (p, step) =>
                      onEvent({
                        type: "node:progress",
                        nodeId,
                        progress: p,
                        stepProgress: step,
                      }),
                    onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
                  });
                  return {
                    summary: `Qwen-Image-Edit 2511 像素锁合成完成（${slotDesc}）`,
                    imageUrl: comfyRes.fileUrl,
                    posterUrl: comfyRes.fileUrl,
                    compiledPrompt: editCompiled.prompt,
                    matchedAliases: [
                      ...resolved.matchedAliases,
                      ...resolved.matchedPropAliases,
                      ...resolved.matchedSceneAliases,
                    ],
                    loras: resolved.loraList,
                    comfyPromptId: comfyRes.promptId,
                    provider: shouldUseMultiCharEdit
                      ? "live:comfyui-qwen-edit-multichar"
                      : propSlots.length > 0
                        ? "live:comfyui-qwen-edit-proplock"
                        : "live:comfyui-qwen-edit-facelock",
                    updatedAt: new Date().toISOString(),
                  };
                }
              }
            }

            // ── Path 2 (v0.35): Qwen-Image 2512 Native Bilingual High-Adherence T2I ──
            // Used whenever Qwen-Image is explicitly selected OR default (`sandbox-flux`) OR no portrait lock exists for Flux!
            if (
              !isSdxl &&
              !settings.comfyui.customT2iTemplate &&
              canUseQwenImage2512(inv) &&
              (isQwenImage || d.model === "sandbox-flux" || d.model !== "flux-dev")
            ) {
              const qwenShotCompiled = compileShotT2IPromptForQwenImage({
                rawChinesePrompt: activeAnglePreset
                  ? compileMultiangleCameraPrompt(activeAnglePreset, d.prompt)
                  : d.prompt,
                matchedAssets: resolved.matchedAssets,
                resolvedOutfits: resolved.resolvedOutfits,
                matchedScenes: resolved.matchedScenes,
                matchedProps: resolved.matchedProps,
                resolvedPropStates: resolved.resolvedPropStates,
                shotSpec: currentShotSpec,
                worldContext,
                continuityAnchor: continuity.continuityAnchor,
                emotion: matchingShotTtsForT2I?.emotion,
              });
              emitNodeLog(
                node,
                "info",
                "adapter",
                `启用 Qwen-Image 2512 原生中文高遵循关键帧生成 · ${dims.w}×${dims.h} · 8步 Lightning`,
                {
                  engine: "qwen-image-2512",
                  width: dims.w,
                  height: dims.h,
                  seed: d.seed,
                  promptPreview: qwenShotCompiled.prompt.slice(0, 500),
                }
              );
              const qwenWf = injectComfyTemplate(QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE, {
                PROMPT: qwenShotCompiled.prompt,
                NEGATIVE_PROMPT: qwenShotCompiled.negativePrompt,
                SEED: d.seed,
                STEPS: 8,
                WIDTH: dims.w,
                HEIGHT: dims.h,
              });
              const comfyRes = await executeComfyWorkflow({
                serverUrl: settings.comfyui.serverUrl,
                workflow: qwenWf,
                contentHash,
                mediaKind: "image",
                onProgress: (p, step) =>
                  onEvent({
                    type: "node:progress",
                    nodeId,
                    progress: p,
                    stepProgress: step,
                  }),
                onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
              });
              return {
                summary: `ComfyUI Qwen-Image 2512 高遵循中文关键帧完成 (${dims.w}×${dims.h})`,
                imageUrl: comfyRes.fileUrl,
                posterUrl: comfyRes.fileUrl,
                compiledPrompt: qwenShotCompiled.prompt,
                matchedAliases: [
                  ...resolved.matchedAliases,
                  ...resolved.matchedSceneAliases,
                ],
                loras: resolved.loraList,
                comfyPromptId: comfyRes.promptId,
                provider: "live:comfyui-qwen-image",
                updatedAt: new Date().toISOString(),
              };
            }

            const defaultTpl = isSdxl
              ? SDXL_T2I_COMFY_TEMPLATE
              : FLUX_T2I_COMFY_TEMPLATE;

            // Compile 100% English Flux/SDXL visual prompt with explicit gender, outfit, prop & blocking lock
            const fluxCompiled = await compileShotT2IPromptForFlux({
              rawChinesePrompt: d.prompt,
              compiledPrompt: continuity.enhancedPrompt,
              matchedAssets: resolved.matchedAssets,
              resolvedOutfits: resolved.resolvedOutfits,
              matchedScenes: resolved.matchedScenes,
              shotSpec: currentShotSpec,
              worldContext,
              baseNegativePrompt: d.negativePrompt,
              settings,
            });
            emitNodeLog(
              node,
              "debug",
              "adapter",
              `已编译英文 Flux 视觉提示词（性别锁：[${fluxCompiled.gendersPresent.join(",") || "scene"}]）`,
              { englishPromptPreview: fluxCompiled.prompt.slice(0, 500) }
            );

            // Visual Face/Identity Lock (v0.28 + v0.31 anti-cross-face guard):
            // ONLY apply single-character visual face-lock on single-character shots (matchedAssets.length === 1)
            // using THAT exact character's own portrait (never fall back to a different character's upstream image!).
            let faceRefFilename: string | undefined;
            let faceLockMode: "pulid_flux" | "img2img_ref" | "text_only" = "text_only";
            let lockedAlias: string | undefined;

            if (
              !isSdxl &&
              !settings.comfyui.customT2iTemplate &&
              resolved.matchedAssets.length === 1
            ) {
              const soloAsset = resolved.matchedAssets[0];
              const primaryAlias = soloAsset.alias;
              const candidatePortrait = resolveNonSvgPortrait(soloAsset);

              if (candidatePortrait) {
                try {
                  const strategy = detectFaceLockStrategy(inv?.nodesPresent);
                  // Only use PuLID-Flux for identity lock; avoid raw img2img_ref cloning one pose/face across every shot!
                  if (strategy === "pulid_flux") {
                    const uploaded = await uploadImageToComfyUI({
                      serverUrl: settings.comfyui.serverUrl,
                      imageUrl: candidatePortrait,
                    });
                    faceRefFilename = uploaded;
                    faceLockMode = strategy;
                    lockedAlias = primaryAlias;
                    emitNodeLog(
                      node,
                      "info",
                      "adapter",
                      `启用 PuLID-Flux 零训练精准锁脸 · @${primaryAlias} (${uploaded})`,
                      { strategy, portraitUrl: candidatePortrait, uploaded }
                    );
                  }
                } catch {
                  // Graceful fallback to English text-locked Flux
                }
              }
            }

            const chosenTpl =
              faceLockMode === "pulid_flux"
                ? FLUX_PULID_T2I_COMFY_TEMPLATE
                : parseCustomComfyTemplate(
                    settings.comfyui.customT2iTemplate,
                    defaultTpl
                  );

            const wf = injectComfyTemplate(chosenTpl, {
              PROMPT: fluxCompiled.prompt,
              NEGATIVE_PROMPT: fluxCompiled.negativePrompt,
              SEED: d.seed,
              STEPS: isSdxl ? Math.min(d.steps, 12) : d.steps,
              WIDTH: dims.w,
              HEIGHT: dims.h,
              LORA_NAME: resolved.loraList[0] ?? "none",
              LORA_STRENGTH: d.loraStrength,
              FACE_REF_IMAGE: faceRefFilename,
              FACE_LOCK_WEIGHT: 0.82,
              DENOISE_STRENGTH: 0.78,
            });
            const comfyRes = await executeComfyWorkflow({
              serverUrl: settings.comfyui.serverUrl,
              workflow: wf,
              contentHash,
              mediaKind: "image",
              onProgress: (p, step) =>
                onEvent({
                  type: "node:progress",
                  nodeId,
                  progress: p,
                  stepProgress: step,
                }),
              onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
            });
            return {
              summary: `ComfyUI ${isSdxl ? "SDXL RealVisXL" : "Flux.1 Dev"} 关键帧生成完成${
                faceLockMode !== "text_only" && lockedAlias
                  ? `（已视觉锁脸 @${lockedAlias} · ${faceLockMode}）`
                  : ""
              }`,
              imageUrl: comfyRes.fileUrl,
              posterUrl: comfyRes.fileUrl,
              compiledPrompt: continuity.enhancedPrompt,
              matchedAliases: [
                ...resolved.matchedAliases,
                ...resolved.matchedSceneAliases,
              ],
              loras: resolved.loraList,
              comfyPromptId: comfyRes.promptId,
              provider:
                faceLockMode !== "text_only"
                  ? `${comfyEngineLabel}:${faceLockMode}`
                  : comfyEngineLabel,
              updatedAt: new Date().toISOString(),
            };
          });

        const runSandboxT2IFn = async (): Promise<NodeOutputPayload> =>
          runSandboxT2I(
            d,
            continuity.enhancedPrompt,
            [...resolved.matchedAliases, ...resolved.matchedSceneAliases],
            resolved.loraList,
            contentHash
          );

        if (useLiveComfy) {
          const t2iExec = await executeWithProviderFallback(
            [
              { name: comfyEngineLabel, run: runComfyT2I },
              { name: "sandbox-flux", run: runSandboxT2IFn },
            ],
            {
              enableFallback: allowFallback,
              onFallback: (failedName, nextName, reason) => {
                emitNodeLog(
                  node,
                  "warn",
                  "adapter",
                  `主引擎 ${failedName} 异常，自动降级至 ${nextName}：${reason}`,
                  { failedProvider: failedName, nextProvider: nextName, reason }
                );
                onEvent({
                  type: "node:retry",
                  nodeId,
                  nodeLabel: node.data.label,
                  nodeType: node.type,
                  message: `T2I 引擎 ${failedName} 异常，自动降级至 ${nextName}`,
                });
              },
            }
          );
          if (t2iExec.fallbackUsed) usedDegradedFallback = true;
          output = t2iExec.fallbackUsed
            ? {
                ...t2iExec.result,
                summary: `${t2iExec.result.summary ?? "完成"} (Fallback -> ${t2iExec.providerUsed})`,
              }
            : t2iExec.result;
        } else {
          output = await runSandboxT2IFn();
        }
        break;
      }

      case "tts": {
        const d = node.data as TTSNodeData;
        const maxGpuConc = settings.resilience?.comfyMaxConcurrency ?? 1;
        const allowFallback = settings.resilience?.enableFallbackChain !== false;
        const speakerKey = (d.speakerAlias || "").replace(/^@/, "").trim();
        const matchedChar =
          effectiveAssets().find(
            (a) =>
              a.alias === speakerKey ||
              a.name === speakerKey ||
              (speakerKey && a.alias.includes(speakerKey))
          ) ?? null;

        const wantExternalLiveTts =
          settings.mode === "live" &&
          settings.tts.enabled &&
          settings.tts.provider !== "local-speech" &&
          settings.tts.provider !== "comfy-qwen3-tts" &&
          Boolean(settings.tts.baseUrl);

        // In Live + ComfyUI mode, automatically prefer RTX 5090 Qwen3-TTS 1.7B for expressive
        // emotional human voice acting unless the user explicitly forced local-speech or external TTS!
        const wantComfyQwen3 =
          settings.mode === "live" &&
          Boolean(settings.comfyui.serverUrl) &&
          (d.provider === "comfy-qwen3-tts" ||
            (settings.tts.enabled && settings.tts.provider === "comfy-qwen3-tts") ||
            (settings.comfyui.enabled &&
              !wantExternalLiveTts &&
              d.provider !== "local-speech"));

        const ttsCandidates: Array<{
          name: string;
          run: () => Promise<NodeOutputPayload>;
        }> = [];

        const episodeScriptText = Array.from(liveNodeMap.values())
          .filter((n) => n.data.nodeType === "script")
          .map((n) => (n.data as ScriptNodeData).storyInput || "")
          .join("\n");

        if (wantComfyQwen3) {
          ttsCandidates.push({
            name: "comfyui-qwen3-tts",
            run: () =>
              withGpuSlot(maxGpuConc, () =>
                runComfyQwen3TTS({
                  data: d,
                  character: matchedChar,
                  serverUrl: settings.comfyui.serverUrl,
                  voiceOverride: settings.tts.voice,
                  directorStyleId: worldContext?.directorStyleId,
                  scriptText: episodeScriptText,
                  contentHash,
                  onProgress: (p, step) =>
                    onEvent({
                      type: "node:progress",
                      nodeId,
                      progress: p,
                      stepProgress: step,
                    }),
                  onLog: (lvl, msg, det) =>
                    emitNodeLog(node, lvl, "adapter", msg, det),
                })
              ),
          });
        }

        if (wantExternalLiveTts) {
          ttsCandidates.push({
            name: `live:${settings.tts.provider}`,
            run: () =>
              runLiveTTS({
                data: d,
                settings: settings.tts,
                contentHash,
              }),
          });
        }

        // Always include real local speech synthesis as primary default / fallback (never demo beeps!)
        ttsCandidates.push({
          name: "local-speech",
          run: () =>
            runLocalSpeechTTS({
              data: d,
              character: matchedChar,
              contentHash,
            }).catch(() => runSandboxTTS(d, contentHash, matchedChar)),
        });

        emitNodeLog(
          node,
          "info",
          "adapter",
          `调度真实配音引擎 [${ttsCandidates.map((c) => c.name).join(" → ")}] · 角色「${d.speakerAlias || "旁白"}」· 情绪「${d.emotion}」`,
          {
            candidateChain: ttsCandidates.map((c) => c.name),
            speakerAlias: d.speakerAlias,
            matchedCharacter: matchedChar?.name ?? null,
            voiceProfile: d.voiceProfile ?? "auto",
            emotion: d.emotion,
            dialogueLength: d.dialogue.length,
          }
        );

        const ttsExec = await executeWithProviderFallback(ttsCandidates, {
          enableFallback: allowFallback,
          onFallback: (failedName, nextName, reason) => {
            emitNodeLog(
              node,
              "warn",
              "adapter",
              `配音主引擎 ${failedName} 异常，自动切换至 ${nextName}：${reason}`,
              { failedProvider: failedName, nextProvider: nextName, reason }
            );
          },
        });
        if (
          settings.mode === "live" &&
          ttsExec.fallbackUsed &&
          ttsExec.providerUsed === "local-speech"
        ) {
          usedDegradedFallback = true;
        }
        output = ttsExec.result;
        break;
      }

      case "i2v": {
        const d = node.data as I2VNodeData;
        const imgParents = getUpstreamNodes(nodeId, liveNodeMap, edges, "in_image");
        const lastFrameParents = getUpstreamNodes(
          nodeId,
          liveNodeMap,
          edges,
          "in_last_frame"
        );
        const audioParents = getUpstreamNodes(nodeId, liveNodeMap, edges, "in_audio");
        const upstreamStartImage =
          imgParents[0]?.type === "i2v"
            ? imgParents[0]?.data.output?.lastFrameUrl ??
              imgParents[0]?.data.output?.imageUrl
            : imgParents[0]?.data.output?.imageUrl;
        const upstreamEndImage =
          lastFrameParents[0]?.type === "i2v"
            ? lastFrameParents[0]?.data.output?.lastFrameUrl ??
              lastFrameParents[0]?.data.output?.imageUrl
            : lastFrameParents[0]?.data.output?.imageUrl;
        const multiRefImageUrls = Array.from(
          new Set(
            [
              upstreamStartImage ?? "",
              upstreamEndImage ?? "",
              ...allUpstream
                .filter((u) => u.type === "t2i" || u.type === "character")
                .map((u) => u.data.output?.imageUrl ?? ""),
              ...resolved.referenceImages,
            ].filter((u) => Boolean(u) && !/\.svg($|\?)/i.test(u))
          )
        ).slice(0, 4);
        const audioUrl = audioParents[0]?.data.output?.audioUrl;
        const audioLocalPath = audioUrl ? resolveLocalMediaPath(audioUrl) : null;
        const probedAudioDur = audioLocalPath
          ? await probeAudioDuration(audioLocalPath, audioParents[0]?.data.output?.durationSec ?? 0)
          : (audioParents[0]?.data.output?.durationSec ?? 0);
        const audioDurationSec = probedAudioDur > 0.2 ? probedAudioDur : undefined;
        // Audio-First duration lock: when real TTS audio is present, match its ACTUAL length (+0.25s tail)
        // instead of letting an overestimated 15s script field bloat a 2s speech clip into 375 silent frames!
        const dur = Number(
          audioDurationSec
            ? Math.min(300, Math.max(1.8, audioDurationSec + 0.25)).toFixed(1)
            : Math.min(300, Math.max(2.5, d.durationSec || 5)).toFixed(1)
        );
        const maxGpuConc = settings.resilience?.comfyMaxConcurrency ?? 1;
        const allowFallback = settings.resilience?.enableFallbackChain !== false;

        onEvent({ type: "node:progress", nodeId, progress: 50 });

        const runCloud = async (): Promise<NodeOutputPayload> =>
          withRetryBackoff(
            () =>
              runCloudVideoGeneration({
                settings: settings.cloudVideo,
                data: d,
                compiledPrompt: resolved.compiledPrompt,
                matchedAliases: [
                  ...resolved.matchedAliases,
                  ...resolved.matchedSceneAliases,
                ],
                loras: resolved.loraList,
                durationSec: dur,
                startImageUrl: upstreamStartImage,
                audioUrl,
                contentHash,
                onProgress: (p) =>
                  onEvent({ type: "node:progress", nodeId, progress: p }),
              }),
            {
              maxRetries: 1,
              onRetry: (att, err) =>
                onEvent({
                  type: "node:retry",
                  nodeId,
                  message: `云端视频重试 #${att}：${err.message}`,
                }),
            }
          );

        const i2vContinuity = buildShotContinuityPrompt({
          node,
          compiledBasePrompt: resolved.compiledPrompt,
          allNodes: Array.from(liveNodeMap.values()),
          worldContext,
        });
        if (i2vContinuity.plotBeatSummary || i2vContinuity.continuityAnchor) {
          emitNodeLog(
            node,
            "debug",
            "continuity",
            `视频剧情与跨镜连贯编排：${[i2vContinuity.plotBeatSummary, i2vContinuity.continuityAnchor].filter(Boolean).join(" · ")}`,
            {
              plotBeatSummary: i2vContinuity.plotBeatSummary,
              continuityAnchor: i2vContinuity.continuityAnchor,
              motionDirective: i2vContinuity.motionDirective,
            }
          );
        }

        const scriptNodeDataForI2V = Array.from(liveNodeMap.values()).find(
          (n) => n.data.nodeType === "script"
        )?.data as ScriptNodeData | undefined;
        const currentI2VShotSpec = (
          scriptNodeDataForI2V?.storyboardShots ??
          scriptNodeDataForI2V?.output?.shots ??
          []
        ).find((s) => s.shotIndex === d.shotIndex);

        const isLtx2 = d.model === "comfy-ltx2";
        const upstreamAspectRatio: "9:16" | "16:9" | "1:1" =
          imgParents[0]?.data.nodeType === "t2i"
            ? (imgParents[0].data as T2INodeData).aspectRatio
            : ((Array.from(liveNodeMap.values()).find(
                (n) => n.data.nodeType === "t2i"
              )?.data as T2INodeData | undefined)?.aspectRatio ?? "9:16");
        const i2vDims = resolveI2VDimensions(upstreamAspectRatio, isLtx2);
        const matchingShotTts = Array.from(liveNodeMap.values()).find(
          (n) =>
            n.data.nodeType === "tts" &&
            (n.data as TTSNodeData).shotIndex === d.shotIndex
        )?.data as TTSNodeData | undefined;
        const wanCfg = d.useLightningLora ? 1.0 : 4.0;
        const hasSpokenDialogue = Boolean(audioUrl);
        // Wan 2.2 S2V's audio projection layer requires 25-layer Wav2Vec2-Large (13-layer base causes dim-1 tensor mismatch);
        // Wav2Vec2-Large extracts acoustic visemes cleanly for BOTH Mandarin Chinese and English speech.
        const preferredAudioEncoder = "wav2vec2_large_english_fp16.safetensors";

        const runComfy = async (): Promise<NodeOutputPayload> =>
          withGpuSlot(maxGpuConc, async () => {
            const inv = !settings.comfyui.customI2vTemplate
              ? await getComfyInventory(settings.comfyui.serverUrl).catch(() => null)
              : null;

            const wantFLF2V =
              !isLtx2 &&
              !settings.comfyui.customI2vTemplate &&
              Boolean(upstreamStartImage && upstreamEndImage) &&
              canUseWanFLF2V(inv);

            const wantVaceMultiRef =
              !isLtx2 &&
              !settings.comfyui.customI2vTemplate &&
              !wantFLF2V &&
              (d.model === "comfy-wan-vace" ||
                (!upstreamStartImage && multiRefImageUrls.length >= 2)) &&
              multiRefImageUrls.length >= 1 &&
              canUseWanVaceMultiRef(inv);

            if (!upstreamStartImage && !wantVaceMultiRef) {
              throw new Error(
                "I2V 节点缺少上游首帧图像，请先运行上游 T2I 关键帧节点（或切换到 Wan 2.1 VACE 多图参考模式并关联角色/场景参考图）"
              );
            }

            // Detect native Wan 2.2 S2V 14B + wav2vec2 on the GPU server for dialogue shots!
            let useWanS2V = false;
            if (
              !wantFLF2V &&
              !wantVaceMultiRef &&
              hasSpokenDialogue &&
              audioUrl &&
              !isLtx2 &&
              !settings.comfyui.customI2vTemplate &&
              canUseWan22S2V(inv)
            ) {
              useWanS2V = true;
            }

            const compiledMotionPrompt = await compileI2VMotionPromptAsync({
              rawPrompt: d.prompt || i2vContinuity.enhancedPrompt,
              cameraMove: d.cameraMove,
              emotion: matchingShotTts?.emotion,
              directorStyleId: worldContext?.directorStyleId,
              matchedAssets: resolved.matchedAssets,
              shotSpec: currentI2VShotSpec,
              scene: resolved.matchedScenes[0] ?? null,
              dialogue: matchingShotTts?.dialogue,
              isLtx2,
              hasDialogue: hasSpokenDialogue,
              isS2V: useWanS2V,
              settings,
            });

            const wan22DistillLora = d.useLightningLora
              ? findBestWanDistillLora(inv, "wan22")
              : null;
            const wan21DistillLora = d.useLightningLora
              ? findBestWanDistillLora(inv, "wan21")
              : null;
            const dualExpertCfg =
              !isLtx2 && !settings.comfyui.customI2vTemplate
                ? findWan22DualExpertConfig(inv)
                : null;
            const effectiveWan22Steps = wan22DistillLora ? 4 : 20;
            const effectiveWan22Cfg = wan22DistillLora ? 1.0 : 5.0;
            const effectiveWan22Lora =
              wan22DistillLora ?? resolved.loraList[0] ?? "none";
            const effectiveWan21Steps = wan21DistillLora ? 6 : 16;
            const effectiveWan21Cfg = wan21DistillLora ? 1.0 : 5.0;
            const effectiveWan21Lora =
              wan21DistillLora ?? resolved.loraList[0] ?? "none";

            // Native Wan 2.2 I2V / S2V / FLF2V / VACE operate at 16fps
            const nativeFps = isLtx2 ? 24 : 16;
            const computeFrames = (sec: number) =>
              isLtx2
                ? Math.min(121, Math.max(25, Math.floor((Math.min(sec, 5.0) * 24) / 8) * 8 + 1))
                : Math.min(81, Math.max(17, Math.floor((Math.min(sec, 5.0) * 16) / 4) * 4 + 1));

            // ── Path 0A (v0.34): Wan 2.1 FLF2V 14B Dual First+Last Frame Interpolation ──
            if (wantFLF2V && upstreamStartImage && upstreamEndImage) {
              const [uploadedStart, uploadedEnd] = await Promise.all([
                uploadImageToComfyUI({
                  serverUrl: settings.comfyui.serverUrl,
                  imageUrl: upstreamStartImage,
                }),
                uploadImageToComfyUI({
                  serverUrl: settings.comfyui.serverUrl,
                  imageUrl: upstreamEndImage,
                }),
              ]);
              const flfFrames = computeFrames(dur);
              emitNodeLog(
                node,
                "info",
                "adapter",
                `启用 Wan 2.1 FLF2V 14B 双图首尾帧生视频 · ${i2vDims.width}×${i2vDims.height} @ 16fps · ${flfFrames} 帧 · CFG ${effectiveWan21Cfg} (${effectiveWan21Steps} 步)`,
                {
                  engine: "comfy-wan-flf2v",
                  startImage: uploadedStart,
                  endImage: uploadedEnd,
                  frames: flfFrames,
                  cfg: effectiveWan21Cfg,
                  steps: effectiveWan21Steps,
                  lora: effectiveWan21Lora,
                  promptPreview: compiledMotionPrompt.slice(0, 500),
                }
              );
              const flfWf = injectComfyTemplate(WAN21_FLF2V_COMFY_TEMPLATE, {
                PROMPT: compiledMotionPrompt,
                NEGATIVE_PROMPT:
                  "blurry, distorted face, extra limbs, low quality, sudden jump cut, flicker, morphing artifacts",
                SEED: d.seed,
                STEPS: effectiveWan21Steps,
                CFG: effectiveWan21Cfg,
                LORA_NAME: effectiveWan21Lora,
                LORA_STRENGTH: 1.0,
                WIDTH: i2vDims.width,
                HEIGHT: i2vDims.height,
                INPUT_IMAGE: uploadedStart,
                END_IMAGE: uploadedEnd,
                FRAMES: flfFrames,
                FPS: 16,
              });
              const flfRes = await executeComfyWorkflow({
                serverUrl: settings.comfyui.serverUrl,
                workflow: flfWf,
                contentHash,
                mediaKind: "video",
                onProgress: (p, step) =>
                  onEvent({
                    type: "node:progress",
                    nodeId,
                    progress: p,
                    stepProgress: step,
                  }),
                onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
              });
              const [muxedVideoUrl, lastFrameUrl] = await Promise.all([
                muxAudioIntoVideo({
                  videoUrl: flfRes.fileUrl,
                  audioUrl,
                  contentHash,
                }),
                extractLastFrameFromVideo({
                  videoUrl: flfRes.fileUrl,
                  contentHash,
                }),
              ]);
              return {
                summary: `Wan 2.1 FLF2V 双图首尾帧生视频完成 (${dur}s · ${i2vDims.width}×${i2vDims.height}${audioUrl ? " · 已合入配音" : ""})`,
                videoUrl: muxedVideoUrl,
                posterUrl: upstreamStartImage,
                lastFrameUrl,
                imageUrl: lastFrameUrl ?? upstreamEndImage,
                audioUrl,
                durationSec: dur,
                compiledPrompt: compiledMotionPrompt,
                matchedAliases: [
                  ...resolved.matchedAliases,
                  ...resolved.matchedSceneAliases,
                ],
                loras: resolved.loraList,
                comfyPromptId: flfRes.promptId,
                provider: "live:comfyui-wan21-flf2v",
                updatedAt: new Date().toISOString(),
              };
            }

            // ── Path 0B (v0.34): Wan 2.1 VACE 14B Multi-Reference Images to Video ──
            if (wantVaceMultiRef) {
              const uploadedRefs: string[] = [];
              for (const refUrl of multiRefImageUrls) {
                uploadedRefs.push(
                  await uploadImageToComfyUI({
                    serverUrl: settings.comfyui.serverUrl,
                    imageUrl: refUrl,
                  })
                );
              }
              const vaceFrames = computeFrames(dur);
              emitNodeLog(
                node,
                "info",
                "adapter",
                `启用 Wan 2.1 VACE 14B 多图参考生视频（${uploadedRefs.length} 张参考图）· ${i2vDims.width}×${i2vDims.height} @ 16fps · ${vaceFrames} 帧 · CFG ${effectiveWan21Cfg} (${effectiveWan21Steps} 步)`,
                {
                  engine: "comfy-wan-vace",
                  referenceImages: uploadedRefs,
                  frames: vaceFrames,
                  cfg: effectiveWan21Cfg,
                  steps: effectiveWan21Steps,
                  lora: effectiveWan21Lora,
                  promptPreview: compiledMotionPrompt.slice(0, 500),
                }
              );
              const vaceWf = buildWanVaceMultiRefWorkflow({
                prompt: compiledMotionPrompt,
                negativePrompt:
                  "blurry, distorted face, face swap, extra limbs, low quality, flicker, morphing artifacts",
                referenceImages: uploadedRefs,
                width: i2vDims.width,
                height: i2vDims.height,
                frames: vaceFrames,
                fps: 16,
                seed: d.seed,
                steps: effectiveWan21Steps,
                cfg: effectiveWan21Cfg,
                loraName: effectiveWan21Lora,
              });
              const vaceRes = await executeComfyWorkflow({
                serverUrl: settings.comfyui.serverUrl,
                workflow: vaceWf,
                contentHash,
                mediaKind: "video",
                onProgress: (p, step) =>
                  onEvent({
                    type: "node:progress",
                    nodeId,
                    progress: p,
                    stepProgress: step,
                  }),
                onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
              });
              const [muxedVideoUrl, lastFrameUrl] = await Promise.all([
                muxAudioIntoVideo({
                  videoUrl: vaceRes.fileUrl,
                  audioUrl,
                  contentHash,
                }),
                extractLastFrameFromVideo({
                  videoUrl: vaceRes.fileUrl,
                  contentHash,
                }),
              ]);
              return {
                summary: `Wan 2.1 VACE 多图参考生视频完成 (${uploadedRefs.length} 图 · ${dur}s · ${i2vDims.width}×${i2vDims.height}${audioUrl ? " · 已合入配音" : ""})`,
                videoUrl: muxedVideoUrl,
                posterUrl: multiRefImageUrls[0] ?? vaceRes.fileUrl,
                lastFrameUrl,
                imageUrl: lastFrameUrl ?? multiRefImageUrls[0] ?? vaceRes.fileUrl,
                audioUrl,
                durationSec: dur,
                compiledPrompt: compiledMotionPrompt,
                matchedAliases: [
                  ...resolved.matchedAliases,
                  ...resolved.matchedSceneAliases,
                ],
                loras: resolved.loraList,
                comfyPromptId: vaceRes.promptId,
                provider: "live:comfyui-wan21-vace",
                updatedAt: new Date().toISOString(),
              };
            }

            const uploadedImageName = await uploadImageToComfyUI({
              serverUrl: settings.comfyui.serverUrl,
              imageUrl: upstreamStartImage!,
            });

            // ── Path A: Unbounded Wan 2.2 S2V 14B Latent-Chained Talking Performance (`WanSoundImageToVideo` -> `WanSoundImageToVideoExtend`) ──
            if (useWanS2V && audioUrl) {
              const segLenSec = 4.8;
              const segCount = Math.max(1, Math.ceil(dur / segLenSec));
              const canExtendLatent = canUseWan22S2VExtend(inv);
              const cameraSchedule =
                d.segmentCameraSchedule ??
                currentI2VShotSpec?.segmentCameraSchedule ??
                (segCount >= 2
                  ? Array.from({ length: segCount }, (_, idx) => ({
                      segmentIndex: idx,
                      cameraMove:
                        idx === 0
                          ? ("固定" as const)
                          : idx === segCount - 1 && segCount >= 3
                            ? ("固定" as const)
                            : ("推镜" as const),
                      promptNote:
                        idx === 0
                          ? "steady opening framing, natural breathing and crisp mouth articulation"
                          : idx === segCount - 1 && segCount >= 3
                            ? "intimate locked close-up, landing emotional beat cleanly"
                            : "very slow smooth 35mm dolly push-in toward eyes while speaking naturally",
                    }))
                  : []);

              interface S2VSegmentSpec {
                segIdx: number;
                segFrames: number;
                segDur: number;
                uploadedAudioName: string;
                segPrompt: string;
                seed: number;
              }

              const segmentSpecs: S2VSegmentSpec[] = [];
              for (let segIdx = 0; segIdx < segCount; segIdx++) {
                const segStart = segIdx * segLenSec;
                const remaining = Math.max(1.6, dur - segStart);
                const segDur = Math.min(segLenSec, remaining);
                const segFrames = computeFrames(segDur);

                const segAudioUrl =
                  segCount > 1
                    ? await sliceAudioSegment({
                        audioUrl,
                        startSec: segStart,
                        durationSec: segDur + 0.1,
                        contentHash,
                        segmentIndex: segIdx,
                      })
                    : audioUrl;

                const uploadedAudioName = await uploadMediaToComfyUI({
                  serverUrl: settings.comfyui.serverUrl,
                  mediaUrl: segAudioUrl,
                  fallbackName: `s2v_audio_p${segIdx}.wav`,
                });

                const sched = cameraSchedule.find((s) => s.segmentIndex === segIdx);
                const activeSegCamMove = sched?.cameraMove ?? d.cameraMove;
                let segPrompt =
                  segIdx === 0 && !sched?.promptNote
                    ? compiledMotionPrompt
                    : await compileI2VMotionPromptAsync({
                        rawPrompt: d.prompt || i2vContinuity.enhancedPrompt,
                        cameraMove: activeSegCamMove,
                        emotion: matchingShotTts?.emotion,
                        directorStyleId: worldContext?.directorStyleId,
                        matchedAssets: resolved.matchedAssets,
                        shotSpec: currentI2VShotSpec,
                        scene: resolved.matchedScenes[0] ?? null,
                        dialogue: matchingShotTts?.dialogue,
                        isLtx2: false,
                        isContinuationSegment: segIdx > 0,
                        hasDialogue: true,
                        isS2V: true,
                        settings,
                      });
                if (sched?.promptNote) {
                  segPrompt = `${sched.promptNote}, ${segPrompt}`;
                }

                segmentSpecs.push({
                  segIdx,
                  segFrames,
                  segDur,
                  uploadedAudioName,
                  segPrompt,
                  seed: d.seed + segIdx * 101,
                });
              }

              const chunkVideoUrls: string[] = [];
              let firstPromptId = "";

              if (canExtendLatent && segCount >= 2) {
                const MAX_CHAIN_SEGS = 3;
                const totalChunks = Math.ceil(segmentSpecs.length / MAX_CHAIN_SEGS);
                let prevChunkTailUpload: string | undefined;

                for (let cIdx = 0; cIdx < totalChunks; cIdx++) {
                  const chunk = segmentSpecs.slice(
                    cIdx * MAX_CHAIN_SEGS,
                    (cIdx + 1) * MAX_CHAIN_SEGS
                  );
                  emitNodeLog(
                    node,
                    "info",
                    "adapter",
                    `启用 Wan 2.2 S2V 无上限潜空间连续续拍 [超级块 ${cIdx + 1}/${totalChunks} · 含 ${chunk.length} 段 · 永久锁死首帧锚点]`,
                    {
                      engine: "comfy-wan22-s2v-extend",
                      superChunk: cIdx + 1,
                      totalChunks,
                      segmentIndices: chunk.map((s) => s.segIdx + 1),
                      usedTailBridge: Boolean(prevChunkTailUpload),
                    }
                  );

                  const extWf = buildWan22S2VChainedExtendWorkflow({
                    refImage: uploadedImageName,
                    initTailImage: prevChunkTailUpload,
                    segments: chunk.map((s) => ({
                      audio: s.uploadedAudioName,
                      prompt: s.segPrompt,
                      frames: s.segFrames,
                      seed: s.seed,
                    })),
                    negativePrompt:
                      "closed mouth while talking, silent static face, expressionless, blurry, distorted face, extra limbs, low quality, jump cut, flicker, morphing artifacts",
                    width: i2vDims.width,
                    height: i2vDims.height,
                    fps: 16,
                    steps: effectiveWan22Steps,
                    cfg: effectiveWan22Cfg,
                    loraName: effectiveWan22Lora,
                    loraStrength: 1.0,
                    audioEncoder: preferredAudioEncoder,
                  });

                  const chunkRes = await executeComfyWorkflow({
                    serverUrl: settings.comfyui.serverUrl,
                    workflow: extWf,
                    contentHash:
                      cIdx === 0 ? `${contentHash}_ext0` : `${contentHash}_ext${cIdx}`,
                    mediaKind: "video",
                    onProgress: (p, step) => {
                      const basePct = Math.round((cIdx / totalChunks) * 92);
                      const slicePct = Math.round((p / 100) * (92 / totalChunks));
                      onEvent({
                        type: "node:progress",
                        nodeId,
                        progress: Math.min(96, basePct + slicePct),
                        stepProgress: step,
                      });
                    },
                    onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
                  });

                  if (cIdx === 0) firstPromptId = chunkRes.promptId;
                  chunkVideoUrls.push(chunkRes.fileUrl);

                  if (cIdx < totalChunks - 1) {
                    const tailImg = await extractLastFrameFromVideo({
                      videoUrl: chunkRes.fileUrl,
                      contentHash: `${contentHash}_ext_tail_${cIdx}`,
                    });
                    if (tailImg) {
                      prevChunkTailUpload = await uploadImageToComfyUI({
                        serverUrl: settings.comfyui.serverUrl,
                        imageUrl: tailImg,
                      });
                    }
                  }
                }
              } else {
                for (const s of segmentSpecs) {
                  const s2vWf = injectComfyTemplate(WAN22_S2V_COMFY_TEMPLATE, {
                    PROMPT: s.segPrompt,
                    NEGATIVE_PROMPT:
                      "closed mouth while talking, silent static face, expressionless, blurry, distorted face, extra limbs, low quality, jump cut, flicker, morphing artifacts",
                    SEED: s.seed,
                    STEPS: effectiveWan22Steps,
                    CFG: effectiveWan22Cfg,
                    WIDTH: i2vDims.width,
                    HEIGHT: i2vDims.height,
                    LORA_NAME: effectiveWan22Lora,
                    LORA_STRENGTH: 1.0,
                    INPUT_IMAGE: uploadedImageName,
                    INPUT_AUDIO: s.uploadedAudioName,
                    AUDIO_ENCODER: preferredAudioEncoder,
                    FRAMES: s.segFrames,
                    FPS: 16,
                  });

                  emitNodeLog(
                    node,
                    "info",
                    "adapter",
                    `启用 Wan 2.2 S2V 14B 原生音画演戏 [${s.segIdx + 1}/${segCount}] · ${preferredAudioEncoder} · ${i2vDims.width}×${i2vDims.height} @ 16fps · ${s.segFrames} 帧 (${s.segDur.toFixed(1)}s)`,
                    {
                      engine: "comfy-wan22-s2v",
                      segment: s.segIdx + 1,
                      totalSegments: segCount,
                    }
                  );

                  const segRes = await executeComfyWorkflow({
                    serverUrl: settings.comfyui.serverUrl,
                    workflow: s2vWf,
                    contentHash:
                      s.segIdx === 0 ? contentHash : `${contentHash}_s2v_${s.segIdx}`,
                    mediaKind: "video",
                    onProgress: (p, step) => {
                      const basePct = Math.round((s.segIdx / segCount) * 90);
                      const slicePct = Math.round((p / 100) * (90 / segCount));
                      onEvent({
                        type: "node:progress",
                        nodeId,
                        progress: Math.min(96, basePct + slicePct),
                        stepProgress: step,
                      });
                    },
                    onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
                  });

                  if (s.segIdx === 0) firstPromptId = segRes.promptId;
                  chunkVideoUrls.push(segRes.fileUrl);
                }
              }

              const combinedRaw =
                chunkVideoUrls.length > 1
                  ? await concatVideosSequentially({
                      videoUrls: chunkVideoUrls,
                      contentHash,
                    })
                  : chunkVideoUrls[0];

              // Mux full uninterrupted Qwen3-TTS WAV cleanly onto the S2V talking video
              const [muxedVideoUrl, lastFrameUrl] = await Promise.all([
                muxAudioIntoVideo({
                  videoUrl: combinedRaw,
                  audioUrl,
                  contentHash,
                }),
                extractLastFrameFromVideo({
                  videoUrl: combinedRaw,
                  contentHash,
                }),
              ]);

              return {
                summary: `Wan 2.2 S2V 14B ${canExtendLatent && segCount > 1 ? "潜空间连续续拍" : "音画演戏"}完成 (${dur}s · ${i2vDims.width}×${i2vDims.height} · ${segCount}段 · 原生口型+微表情)`,
                videoUrl: muxedVideoUrl,
                posterUrl: upstreamStartImage ?? combinedRaw,
                lastFrameUrl,
                imageUrl: lastFrameUrl ?? upstreamStartImage ?? combinedRaw,
                audioUrl,
                durationSec: dur,
                compiledPrompt: compiledMotionPrompt,
                matchedAliases: [
                  ...resolved.matchedAliases,
                  ...resolved.matchedPropAliases,
                  ...resolved.matchedSceneAliases,
                ],
                loras: resolved.loraList,
                comfyPromptId: firstPromptId,
                provider:
                  canExtendLatent && segCount > 1
                    ? "live:comfyui-wan22-s2v-extend"
                    : "live:comfyui-wan22-s2v",
                updatedAt: new Date().toISOString(),
              };
            }

            // ── Path B: Wan 2.2 Fun Camera 14B 3D Trajectory / Dual-Expert Wan 2.2 / LTX-2 + Unbounded Tail-Frame Loop ──
            const funCamCfg =
              !isLtx2 &&
              !settings.comfyui.customI2vTemplate &&
              (d.model === "comfy-wan-camera" || d.cameraMove !== "固定")
                ? findWan22FunCameraConfig(inv)
                : null;
            const useDualExpert = Boolean(dualExpertCfg);
            const wanNegative =
              "expressionless static face, frozen mouth, blurry, distorted face, prop morphing, extra limbs, low quality, jump cut, sudden outfit change, flicker, morphing artifacts";
            const totalMotionChunks = Math.max(1, Math.ceil(dur / 5.0));
            const motionChunkUrls: string[] = [];
            let firstI2vPromptId = "";
            let currentInputImage = uploadedImageName;

            for (let mIdx = 0; mIdx < totalMotionChunks; mIdx++) {
              const chunkStart = mIdx * 5.0;
              const chunkDur = Math.min(5.0, Math.max(2.0, dur - chunkStart));
              const chunkFrames = computeFrames(chunkDur);
              const chunkSeed = d.seed + mIdx * 101;
              const chunkPrompt =
                mIdx === 0
                  ? compiledMotionPrompt
                  : await compileI2VMotionPromptAsync({
                      rawPrompt: d.prompt || i2vContinuity.enhancedPrompt,
                      cameraMove: d.cameraMove,
                      emotion: matchingShotTts?.emotion,
                      directorStyleId: worldContext?.directorStyleId,
                      matchedAssets: resolved.matchedAssets,
                      shotSpec: currentI2VShotSpec,
                      scene: resolved.matchedScenes[0] ?? null,
                      dialogue: matchingShotTts?.dialogue,
                      isLtx2,
                      isContinuationSegment: true,
                      hasDialogue: hasSpokenDialogue,
                      settings,
                    });

              const wf = funCamCfg
                ? buildWan22FunCameraDualExpertWorkflow({
                    prompt: chunkPrompt,
                    negativePrompt: wanNegative,
                    inputImage: currentInputImage,
                    cameraMove: d.cameraMove,
                    cameraSpeed: d.cameraSpeed ?? 0.55,
                    width: i2vDims.width,
                    height: i2vDims.height,
                    frames: chunkFrames,
                    fps: nativeFps,
                    seed: chunkSeed,
                    useLightningLora: d.useLightningLora,
                    highNoiseUnet: funCamCfg.highNoiseUnet,
                    lowNoiseUnet: funCamCfg.lowNoiseUnet,
                    highNoiseLora:
                      d.useLightningLora && funCamCfg.highNoiseLora
                        ? funCamCfg.highNoiseLora
                        : "none",
                    lowNoiseLora:
                      d.useLightningLora && funCamCfg.lowNoiseLora
                        ? funCamCfg.lowNoiseLora
                        : "none",
                    totalSteps: d.useLightningLora ? 4 : 20,
                    splitStep: d.useLightningLora ? 2 : 10,
                    cfg: d.useLightningLora ? 1.0 : 4.0,
                  })
                : useDualExpert && dualExpertCfg
                  ? buildWan22DualExpertI2VWorkflow({
                      prompt: chunkPrompt,
                      negativePrompt: wanNegative,
                      inputImage: currentInputImage,
                      width: i2vDims.width,
                      height: i2vDims.height,
                      frames: chunkFrames,
                      fps: nativeFps,
                      seed: chunkSeed,
                      useLightningLora: d.useLightningLora,
                      highNoiseUnet: dualExpertCfg.highNoiseUnet,
                      lowNoiseUnet: dualExpertCfg.lowNoiseUnet,
                      highNoiseLora:
                        d.useLightningLora && dualExpertCfg.highNoiseLora
                          ? dualExpertCfg.highNoiseLora
                          : "none",
                      lowNoiseLora:
                        d.useLightningLora && dualExpertCfg.lowNoiseLora
                          ? dualExpertCfg.lowNoiseLora
                          : "none",
                      totalSteps: d.useLightningLora ? 4 : 20,
                      splitStep: d.useLightningLora ? 2 : 10,
                      cfg: d.useLightningLora ? 1.0 : 3.5,
                    })
                  : injectComfyTemplate(
                      parseCustomComfyTemplate(
                        settings.comfyui.customI2vTemplate,
                        isLtx2 ? LTX2_I2V_COMFY_TEMPLATE : WAN22_I2V_COMFY_TEMPLATE
                      ),
                      {
                        PROMPT: chunkPrompt,
                        NEGATIVE_PROMPT: wanNegative,
                        SEED: chunkSeed,
                        STEPS: isLtx2 ? 8 : effectiveWan22Steps,
                        CFG: isLtx2 ? 1.0 : effectiveWan22Cfg,
                        WIDTH: i2vDims.width,
                        HEIGHT: i2vDims.height,
                        LORA_NAME: effectiveWan22Lora,
                        LORA_STRENGTH: 1.0,
                        INPUT_IMAGE: currentInputImage,
                        FRAMES: chunkFrames,
                        FPS: nativeFps,
                      }
                    );

              const activeI2VSteps = isLtx2
                ? 8
                : funCamCfg || useDualExpert
                  ? d.useLightningLora
                    ? 4
                    : 20
                  : effectiveWan22Steps;
              const activeI2VCfg = isLtx2
                ? 1.0
                : funCamCfg || useDualExpert
                  ? d.useLightningLora
                    ? 1.0
                    : 3.5
                  : effectiveWan22Cfg;

              emitNodeLog(
                node,
                "debug",
                "adapter",
                `[${mIdx + 1}/${totalMotionChunks}] ${funCamCfg ? `Wan 2.2 Fun Camera 3D 运镜(${d.cameraMove})` : isLtx2 ? "LTX-2 19B Distilled" : useDualExpert ? "Wan 2.2 14B 双专家 High/Low" : "Wan 2.2 14B"} · ${i2vDims.width}×${i2vDims.height} @ ${nativeFps}fps · CFG ${activeI2VCfg} · ${activeI2VSteps} 步 · ${chunkFrames} 帧`,
                {
                  inputImage: currentInputImage,
                  engine: funCamCfg
                    ? "comfy-wan22-funcamera"
                    : isLtx2
                      ? "comfy-ltx2"
                      : useDualExpert
                        ? "comfy-wan22-dual-expert"
                        : "comfy-wan22-14b",
                  cameraMove: d.cameraMove,
                  cameraSpeed: d.cameraSpeed ?? 1.0,
                  frames: chunkFrames,
                }
              );

              const chunkRes = await executeComfyWorkflow({
                serverUrl: settings.comfyui.serverUrl,
                workflow: wf,
                contentHash: mIdx === 0 ? contentHash : `${contentHash}_seg${mIdx + 1}`,
                mediaKind: "video",
                onProgress: (p, step) => {
                  const basePct = Math.round((mIdx / totalMotionChunks) * 94);
                  const slicePct = Math.round((p / 100) * (94 / totalMotionChunks));
                  onEvent({
                    type: "node:progress",
                    nodeId,
                    progress: Math.min(96, basePct + slicePct),
                    stepProgress: step,
                  });
                },
                onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
              });
              if (mIdx === 0) firstI2vPromptId = chunkRes.promptId;
              motionChunkUrls.push(chunkRes.fileUrl);

              if (mIdx < totalMotionChunks - 1) {
                const tailImg = await extractLastFrameFromVideo({
                  videoUrl: chunkRes.fileUrl,
                  contentHash: `chain_bridge_${contentHash}_m${mIdx}`,
                });
                if (!tailImg) break;
                currentInputImage = await uploadImageToComfyUI({
                  serverUrl: settings.comfyui.serverUrl,
                  imageUrl: tailImg,
                });
              }
            }

            const rawVideoUrl =
              motionChunkUrls.length > 1
                ? await concatVideosSequentially({
                    videoUrls: motionChunkUrls,
                    contentHash,
                  })
                : motionChunkUrls[0];
            const chainExtended = motionChunkUrls.length > 1;

            const [muxedVideoUrl, lastFrameUrl] = await Promise.all([
              muxAudioIntoVideo({
                videoUrl: rawVideoUrl,
                audioUrl,
                contentHash,
              }),
              extractLastFrameFromVideo({
                videoUrl: rawVideoUrl,
                contentHash,
              }),
            ]);
            return {
              summary: `ComfyUI ${funCamCfg ? `Wan2.2 Fun Camera 3D(${d.cameraMove})` : isLtx2 ? "LTX-2" : "Wan2.2"} 剧情视频完成 (${dur}s · ${i2vDims.width}×${i2vDims.height}${chainExtended ? ` · ${motionChunkUrls.length}段尾帧续生` : ""}${audioUrl ? " · 已合入情绪配音" : ""})`,
              videoUrl: muxedVideoUrl,
              posterUrl: upstreamStartImage ?? rawVideoUrl,
              lastFrameUrl,
              imageUrl: lastFrameUrl ?? upstreamStartImage ?? rawVideoUrl,
              audioUrl,
              durationSec: dur,
              compiledPrompt: compiledMotionPrompt,
              matchedAliases: [
                ...resolved.matchedAliases,
                ...resolved.matchedPropAliases,
                ...resolved.matchedSceneAliases,
              ],
              loras: resolved.loraList,
              comfyPromptId: firstI2vPromptId,
              provider: funCamCfg
                ? "live:comfyui-wan22-funcamera"
                : isLtx2
                  ? "live:comfyui-ltx2"
                  : "live:comfyui-wan22",
              updatedAt: new Date().toISOString(),
            };
          });

        const runSandbox = async (): Promise<NodeOutputPayload> =>
          runSandboxI2V({
            data: d,
            compiledPrompt: i2vContinuity.enhancedPrompt,
            matchedAliases: [
              ...resolved.matchedAliases,
              ...resolved.matchedSceneAliases,
            ],
            loras: resolved.loraList,
            posterUrl: upstreamStartImage,
            audioUrl,
            audioDurationSec,
            contentHash,
          });

        const candidates: Array<{ name: string; run: () => Promise<NodeOutputPayload> }> =
          [];
        if (settings.mode === "live") {
          const cloudReady = Boolean(
            settings.cloudVideo?.enabled && settings.cloudVideo.baseUrl
          );
          const comfyReady = Boolean(
            settings.comfyui.enabled && settings.comfyui.serverUrl
          );
          if (d.model === "cloud-api" && cloudReady) {
            candidates.push({ name: "cloud-video", run: runCloud });
            if (comfyReady) candidates.push({ name: "comfyui-wan22", run: runComfy });
          } else if (comfyReady) {
            candidates.push({ name: "comfyui-wan22", run: runComfy });
            if (cloudReady) candidates.push({ name: "cloud-video", run: runCloud });
          } else if (cloudReady) {
            candidates.push({ name: "cloud-video", run: runCloud });
          }
        }
        candidates.push({ name: "sandbox-wan22", run: runSandbox });

        emitNodeLog(
          node,
          "info",
          "adapter",
          `调度 I2V 渲染链 [${candidates.map((c) => c.name).join(" → ")}] · 运镜「${d.cameraMove}」· 时长 ${dur}s${audioDurationSec ? " (Audio-First 对齐)" : ""} · Seed ${d.seed}`,
          {
            candidateChain: candidates.map((c) => c.name),
            cameraMove: d.cameraMove,
            durationSec: dur,
            audioFirstSynced: Boolean(audioDurationSec),
            hasStartImage: Boolean(upstreamStartImage),
            hasAudio: Boolean(audioUrl),
            seed: d.seed,
            useLightningLora: d.useLightningLora,
            maxGpuConcurrency: maxGpuConc,
          }
        );

        const execRes = await executeWithProviderFallback(candidates, {
          enableFallback: allowFallback,
          onFallback: (failedName, nextName, reason) => {
            emitNodeLog(
              node,
              "warn",
              "adapter",
              `主引擎 ${failedName} 异常，自动降级至 ${nextName}：${reason}`,
              { failedProvider: failedName, nextProvider: nextName, reason }
            );
            onEvent({
              type: "node:retry",
              nodeId,
              nodeLabel: node.data.label,
              nodeType: node.type,
              message: `主引擎 ${failedName} 异常（${reason.slice(0, 60)}），自动降级至 ${nextName}`,
            });
          },
        });
        if (
          settings.mode === "live" &&
          execRes.fallbackUsed &&
          execRes.providerUsed.startsWith("sandbox")
        ) {
          usedDegradedFallback = true;
        }
        output = execRes.fallbackUsed
          ? {
              ...execRes.result,
              summary: `${execRes.result.summary ?? "完成"} (Fallback -> ${execRes.providerUsed})`,
            }
          : execRes.result;
        break;
      }

      case "lipsync": {
        const d = node.data as LipSyncNodeData;
        const vidParent = getUpstreamNodes(nodeId, liveNodeMap, edges, "in_video")[0];
        const audParent = getUpstreamNodes(nodeId, liveNodeMap, edges, "in_audio")[0];
        const sourceVideoUrl = vidParent?.data.output?.videoUrl;
        const sourceAudioUrl =
          audParent?.data.output?.audioUrl ?? vidParent?.data.output?.audioUrl;
        const maxGpuConc = settings.resilience?.comfyMaxConcurrency ?? 1;
        const allowFallback = settings.resilience?.enableFallbackChain !== false;

        // Smart LatentSync gating: skip wide establishing / back-of-head / two-person OTS shots
        // so LatentSync never blurs tiny faces or pastes the speaker's mouth onto the listener!
        const shotIndexForLs =
          vidParent?.data.nodeType === "i2v"
            ? (vidParent.data as I2VNodeData).shotIndex
            : audParent?.data.nodeType === "tts"
              ? (audParent.data as TTSNodeData).shotIndex
              : undefined;
        const scriptNodeForLs = Array.from(liveNodeMap.values()).find(
          (n) => n.data.nodeType === "script"
        )?.data as ScriptNodeData | undefined;
        const shotSpecForLs = shotIndexForLs
          ? (
              scriptNodeForLs?.storyboardShots ??
              scriptNodeForLs?.output?.shots ??
              []
            ).find((s) => s.shotIndex === shotIndexForLs)
          : undefined;
        const upstreamT2iPrompt =
          vidParent?.data.nodeType === "i2v"
            ? getUpstreamNodes(vidParent.id, liveNodeMap, edges, "in_image")
                .map((u) => ("prompt" in u.data ? String(u.data.prompt) : ""))
                .join(" ")
            : "";
        const lipSyncGate = evaluateLipSyncGate({
          shotSpec: shotSpecForLs,
          visualPrompt: `${upstreamT2iPrompt} ${vidParent?.data.output?.compiledPrompt ?? ""}`,
          matchedCharacterCount:
            vidParent?.data.output?.matchedAliases?.filter((a) => a.startsWith("@"))
              .length ?? 0,
          syncStrength: d.syncStrength,
          upstreamProvider: vidParent?.data.output?.provider,
        });

        // Probe REAL audio duration so LatentSync NEVER runs 375 bloated silent frames for a 2s line!
        const localSourceAudioPath = sourceAudioUrl
          ? resolveLocalMediaPath(sourceAudioUrl)
          : null;
        const realAudioDurationSec = localSourceAudioPath
          ? await probeAudioDuration(
              localSourceAudioPath,
              audParent?.data.output?.durationSec ?? 4
            )
          : (audParent?.data.output?.durationSec ?? 4);
        const exactLipSyncDur = Number(
          Math.min(15, Math.max(1.5, realAudioDurationSec + 0.15)).toFixed(2)
        );

        const useLiveComfyLipSync =
          settings.mode === "live" &&
          settings.comfyui.enabled &&
          Boolean(settings.comfyui.serverUrl) &&
          Boolean(sourceVideoUrl) &&
          Boolean(sourceAudioUrl) &&
          lipSyncGate.shouldRun;

        if (
          settings.mode === "live" &&
          settings.comfyui.enabled &&
          !lipSyncGate.shouldRun
        ) {
          emitNodeLog(
            node,
            "info",
            "adapter",
            `智能门控直通：${lipSyncGate.reason}`,
            {
              shotIndex: shotIndexForLs,
              gateReason: lipSyncGate.reason,
              upstreamProvider: vidParent?.data.output?.provider,
            }
          );
        }

        const runComfyLipSync = async (): Promise<NodeOutputPayload> =>
          withGpuSlot(maxGpuConc, async () => {
            // Align video to 25fps + EXACT real TTS speech duration BEFORE LatentSync (preventing 15s/375-frame bloat & timeout!)
            const synced = await alignVideoToAudioDuration({
              videoUrl: sourceVideoUrl!,
              audioUrl: sourceAudioUrl,
              targetDurationSec: exactLipSyncDur,
              targetFps: 25,
              contentHash: `ls_pre_${contentHash}`,
            });
            const [uploadedVideo, uploadedAudio] = await Promise.all([
              uploadMediaToComfyUI({
                serverUrl: settings.comfyui.serverUrl,
                mediaUrl: synced.videoUrl,
                fallbackName: "input_video.mp4",
              }),
              uploadMediaToComfyUI({
                serverUrl: settings.comfyui.serverUrl,
                mediaUrl: sourceAudioUrl,
                fallbackName: "input_audio.wav",
              }),
            ]);
            emitNodeLog(
              node,
              "info",
              "adapter",
              `已完成 25fps 音画对齐（${synced.durationSec}s）并上传至 ComfyUI（${uploadedVideo} + ${uploadedAudio}），调用 LatentSync 精准对口型`,
              {
                uploadedVideo,
                uploadedAudio,
                alignedDurationSec: synced.durationSec,
                syncStrength: d.syncStrength,
              }
            );
            const baseTemplate = parseCustomComfyTemplate(
              settings.comfyui.customLipsyncTemplate,
              LATENTSYNC_LIPSYNC_COMFY_TEMPLATE
            );
            const wf = injectComfyTemplate(baseTemplate, {
              INPUT_VIDEO: uploadedVideo,
              INPUT_AUDIO: uploadedAudio,
              SEED: 42,
              STEPS: 20,
              FPS: 25,
              SYNC_STRENGTH: d.syncStrength ?? 1.5,
            });
            const comfyRes = await executeComfyWorkflow({
              serverUrl: settings.comfyui.serverUrl,
              workflow: wf,
              contentHash,
              mediaKind: "video",
              onProgress: (p, step) =>
                onEvent({
                  type: "node:progress",
                  nodeId,
                  progress: p,
                  stepProgress: step,
                }),
              onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
            });
            const lastFrameUrl = await extractLastFrameFromVideo({
              videoUrl: comfyRes.fileUrl,
              contentHash: `ls_last_${contentHash}`,
            });
            return {
              summary: `ComfyUI LatentSync 精准口型同步完成 (${synced.durationSec}s @ 25fps)`,
              videoUrl: comfyRes.fileUrl,
              posterUrl: vidParent?.data.output?.posterUrl,
              lastFrameUrl,
              audioUrl: sourceAudioUrl,
              durationSec: synced.durationSec,
              comfyPromptId: comfyRes.promptId,
              provider: `live:${d.model}`,
              updatedAt: new Date().toISOString(),
            };
          });

        const runSandboxLipSyncFn = async (): Promise<NodeOutputPayload> =>
          runSandboxLipSync({
            data: d,
            sourceVideoUrl,
            sourceAudioUrl,
            posterUrl: vidParent?.data.output?.posterUrl,
            durationSec: vidParent?.data.output?.durationSec,
            contentHash,
          });

        if (useLiveComfyLipSync) {
          // If LatentSyncNode fails (e.g. ComfyUI missing ffmpeg-python), auto-fallback to Wan 2.2 S2V 14B
          // on the live GPU BEFORE degrading to silent-mouth sandbox-lipsync!
          const runComfyS2VLipSyncFallback = async (): Promise<NodeOutputPayload> =>
            withGpuSlot(maxGpuConc, async () => {
              const inv = await getComfyInventory(settings.comfyui.serverUrl);
              if (!canUseWan22S2V(inv)) {
                throw new Error("ComfyUI 未安装 Wan 2.2 S2V 14B，跳过 S2V 备选口型引擎");
              }
              const refImg =
                vidParent?.data.output?.posterUrl ??
                vidParent?.data.output?.lastFrameUrl;
              if (!refImg || /\.svg($|\?)/i.test(refImg)) {
                throw new Error("缺少可用于 S2V 备选口型的实拍参考帧");
              }
              const [uploadedImg, uploadedAud] = await Promise.all([
                uploadImageToComfyUI({
                  serverUrl: settings.comfyui.serverUrl,
                  imageUrl: refImg,
                }),
                uploadMediaToComfyUI({
                  serverUrl: settings.comfyui.serverUrl,
                  mediaUrl: sourceAudioUrl!,
                  fallbackName: "s2v_lipsync_audio.wav",
                }),
              ]);
              const s2vFrames = Math.min(
                81,
                Math.max(17, Math.floor((Math.min(exactLipSyncDur, 5.0) * 16) / 4) * 4 + 1)
              );
              const s2vWf = injectComfyTemplate(WAN22_S2V_COMFY_TEMPLATE, {
                PROMPT:
                  "the character actively speaking dialogue aloud with natural synchronized mouth, lips, and jaw movement, vivid expressive facial acting, animated eyes and eyebrows, realistic live-action cinema shot",
                NEGATIVE_PROMPT:
                  "closed mouth while talking, expressionless static face, blurry, distorted face, flicker",
                SEED: 42,
                STEPS: 4,
                CFG: 1.0,
                WIDTH: 544,
                HEIGHT: 960,
                LORA_NAME: "wan22_lightning_4step.safetensors",
                LORA_STRENGTH: 1.0,
                INPUT_IMAGE: uploadedImg,
                INPUT_AUDIO: uploadedAud,
                AUDIO_ENCODER: "wav2vec2_large_english_fp16.safetensors",
                FRAMES: s2vFrames,
                FPS: 16,
              });
              const s2vRes = await executeComfyWorkflow({
                serverUrl: settings.comfyui.serverUrl,
                workflow: s2vWf,
                contentHash: `ls_s2v_${contentHash}`,
                mediaKind: "video",
                onProgress: (p, step) =>
                  onEvent({
                    type: "node:progress",
                    nodeId,
                    progress: p,
                    stepProgress: step,
                  }),
                onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
              });
              const [muxedUrl, lastFrameUrl] = await Promise.all([
                muxAudioIntoVideo({
                  videoUrl: s2vRes.fileUrl,
                  audioUrl: sourceAudioUrl,
                  contentHash: `ls_s2v_mux_${contentHash}`,
                }),
                extractLastFrameFromVideo({
                  videoUrl: s2vRes.fileUrl,
                  contentHash: `ls_s2v_last_${contentHash}`,
                }),
              ]);
              return {
                summary: `Wan 2.2 S2V 14B 备选口型演戏完成 (${exactLipSyncDur}s · 画面+音频完整)`,
                videoUrl: muxedUrl,
                posterUrl: refImg,
                lastFrameUrl,
                audioUrl: sourceAudioUrl,
                durationSec: exactLipSyncDur,
                comfyPromptId: s2vRes.promptId,
                provider: "live:comfyui-wan22-s2v",
                updatedAt: new Date().toISOString(),
              };
            });

          const lsExec = await executeWithProviderFallback(
            [
              { name: "comfyui-latentsync", run: runComfyLipSync },
              { name: "comfyui-wan22-s2v", run: runComfyS2VLipSyncFallback },
              { name: "sandbox-lipsync", run: runSandboxLipSyncFn },
            ],
            {
              enableFallback: allowFallback,
              onFallback: (failedName, nextName, reason) => {
                emitNodeLog(
                  node,
                  "warn",
                  "adapter",
                  `主引擎 ${failedName} 异常，自动切换至 ${nextName}：${reason}`,
                  { failedProvider: failedName, nextProvider: nextName, reason }
                );
              },
            }
          );
          if (lsExec.fallbackUsed && lsExec.providerUsed.startsWith("sandbox")) {
            usedDegradedFallback = true;
          }
          output = lsExec.fallbackUsed
            ? {
                ...lsExec.result,
                summary: `${lsExec.result.summary ?? "完成"} (Fallback -> ${lsExec.providerUsed})`,
              }
            : lsExec.result;
        } else if (
          !lipSyncGate.shouldRun &&
          sourceVideoUrl &&
          sourceAudioUrl
        ) {
          const passthrough = await alignVideoToAudioDuration({
            videoUrl: sourceVideoUrl,
            audioUrl: sourceAudioUrl,
            targetDurationSec: vidParent?.data.output?.durationSec,
            targetFps: 24,
            contentHash: `ls_skip_${contentHash}`,
          });
          output = {
            summary: `智能门控直出音画合成 (${passthrough.durationSec}s · ${lipSyncGate.reason})`,
            videoUrl: passthrough.videoUrl,
            posterUrl: vidParent?.data.output?.posterUrl,
            lastFrameUrl: vidParent?.data.output?.lastFrameUrl,
            audioUrl: sourceAudioUrl,
            durationSec: passthrough.durationSec,
            provider: "lipsync-smart-passthrough",
            updatedAt: new Date().toISOString(),
          };
        } else {
          output = await runSandboxLipSyncFn();
        }
        break;
      }

      case "upscale": {
        const d = node.data as UpscaleNodeData;
        const vidParent = getUpstreamNodes(nodeId, liveNodeMap, edges, "in_video")[0];
        const sourceVideoUrl = vidParent?.data.output?.videoUrl;
        const maxGpuConc = settings.resilience?.comfyMaxConcurrency ?? 1;
        const allowFallback = settings.resilience?.enableFallbackChain !== false;

        const useLiveComfyUpscale =
          settings.mode === "live" &&
          settings.comfyui.enabled &&
          Boolean(settings.comfyui.serverUrl) &&
          Boolean(sourceVideoUrl);

        const runComfyUpscale = async (): Promise<NodeOutputPayload> =>
          withGpuSlot(maxGpuConc, async () => {
            // Probe exact source video FPS so RIFE integer multiplier matches VHS_VideoCombine frame_rate (zero 1.2x speedup / lip-sync drift!)
            const localSrcVideoPath = resolveLocalMediaPath(sourceVideoUrl);
            const sourceFps = localSrcVideoPath
              ? await probeVideoFps(localSrcVideoPath, 24)
              : 24;
            const multiplier =
              d.targetFps >= 48 ? (sourceFps <= 20 ? 3 : 2) : 1;
            const effectiveTargetFps = Math.round(sourceFps * multiplier);

            const uploadedVideo = await uploadMediaToComfyUI({
              serverUrl: settings.comfyui.serverUrl,
              mediaUrl: sourceVideoUrl,
              fallbackName: "input_video.mp4",
            });
            emitNodeLog(
              node,
              "info",
              "adapter",
              `已上传视频至 ComfyUI（${uploadedVideo}），调用 4x-UltraSharp + RIFE VFI (${d.targetResolution.toUpperCase()} · 源 ${sourceFps}fps × ${multiplier} = ${effectiveTargetFps}fps 精准保音轨)`,
              {
                uploadedVideo,
                sourceFps,
                multiplier,
                effectiveTargetFps,
                targetResolution: d.targetResolution,
              }
            );
            const baseTemplate = parseCustomComfyTemplate(
              settings.comfyui.customUpscaleTemplate,
              RIFE_UPSCALE_COMFY_TEMPLATE
            );
            const wf = injectComfyTemplate(baseTemplate, {
              INPUT_VIDEO: uploadedVideo,
              TARGET_FPS: effectiveTargetFps,
              SCALE_FACTOR: multiplier,
            });
            const comfyRes = await executeComfyWorkflow({
              serverUrl: settings.comfyui.serverUrl,
              workflow: wf,
              contentHash,
              mediaKind: "video",
              onProgress: (p, step) =>
                onEvent({
                  type: "node:progress",
                  nodeId,
                  progress: p,
                  stepProgress: step,
                }),
              onLog: (lvl, msg, det) => emitNodeLog(node, lvl, "adapter", msg, det),
            });
            // Guarantee upscaled MP4 retains the dialogue audio track even if custom template dropped it
            const finalVideoUrl = await ensureVideoHasAudioTrack({
              videoUrl: comfyRes.fileUrl,
              audioUrl: vidParent?.data.output?.audioUrl,
              contentHash,
            });
            return {
              summary: `ComfyUI RIFE + 4x 超分完成 (${d.targetResolution.toUpperCase()} @ ${effectiveTargetFps}fps · 音轨完整)`,
              videoUrl: finalVideoUrl,
              posterUrl: vidParent?.data.output?.posterUrl,
              audioUrl: vidParent?.data.output?.audioUrl,
              durationSec: vidParent?.data.output?.durationSec ?? 4,
              comfyPromptId: comfyRes.promptId,
              provider: `live:${d.model}`,
              updatedAt: new Date().toISOString(),
            };
          });

        const runSandboxUpscaleFn = async (): Promise<NodeOutputPayload> =>
          runSandboxUpscale({
            data: d,
            sourceVideoUrl,
            posterUrl: vidParent?.data.output?.posterUrl,
            audioUrl: vidParent?.data.output?.audioUrl,
            durationSec: vidParent?.data.output?.durationSec,
            contentHash,
          });

        if (useLiveComfyUpscale) {
          const upExec = await executeWithProviderFallback(
            [
              { name: "comfyui-rife-esrgan", run: runComfyUpscale },
              { name: "sandbox-upscale", run: runSandboxUpscaleFn },
            ],
            {
              enableFallback: allowFallback,
              onFallback: (failedName, nextName, reason) => {
                emitNodeLog(
                  node,
                  "warn",
                  "adapter",
                  `主引擎 ${failedName} 异常，自动降级至 ${nextName}：${reason}`,
                  { failedProvider: failedName, nextProvider: nextName, reason }
                );
              },
            }
          );
          if (upExec.fallbackUsed) usedDegradedFallback = true;
          output = upExec.fallbackUsed
            ? {
                ...upExec.result,
                summary: `${upExec.result.summary ?? "完成"} (Fallback -> ${upExec.providerUsed})`,
              }
            : upExec.result;
        } else {
          output = await runSandboxUpscaleFn();
        }
        break;
      }

      case "qc": {
        const d = node.data as QCNodeData;
        let mediaParent = allUpstream.find(
          (u) => u.data.output?.videoUrl || u.data.output?.imageUrl
        );

        const evaluateAttempt = async (attempt: number) => {
          if (
            settings.mode === "live" &&
            settings.llm.baseUrl &&
            settings.llm.apiKey
          ) {
            try {
              return await runLiveVLMQualityCheck({
                settings: settings.llm,
                frameUrl:
                  mediaParent?.data.output?.lastFrameUrl ??
                  mediaParent?.data.output?.posterUrl ??
                  mediaParent?.data.output?.imageUrl,
                referenceImageUrls: resolved.referenceImages,
                threshold: d.threshold,
                attempt,
              });
            } catch {
              // Fallback to sandbox scorer if text-only LLM rejects image_url
            }
          }
          return runSandboxQC({
            data: d,
            contentHash: `${contentHash}_${attempt}`,
            attempt,
          });
        };

        let qcRes = await evaluateAttempt(1);

        // True Self-Healing: bump upstream I2V/T2I seed, re-execute upstream, and re-inspect!
        if (!qcRes.qcPassed && d.autoRetry && mediaParent) {
          const canMutateSeed =
            mediaParent.data.nodeType === "i2v" ||
            mediaParent.data.nodeType === "t2i";

          onEvent({
            type: "node:retry",
            nodeId,
            progress: 60,
            message: `质检未达标 (${qcRes.qcScore}分)，真实递增上游 ${mediaParent.data.label} Seed 并自动重抽…`,
          });

          if (canMutateSeed) {
            const nextSeed =
              ((mediaParent.data as I2VNodeData | T2INodeData).seed || 1000) +
              7919;
            (mediaParent.data as I2VNodeData | T2INodeData).seed = nextSeed;
            onEvent({
              type: "node:patched",
              nodeId: mediaParent.id,
              patch: { seed: nextSeed },
              message: `Self-Healing 已将上游 Seed 更新为 ${nextSeed}`,
            });
            await runSingleNode(mediaParent, true);
          }

          qcRes = await evaluateAttempt(2);
        }

        output = {
          ...qcRes,
          videoUrl: mediaParent?.data.output?.videoUrl,
          posterUrl: mediaParent?.data.output?.posterUrl,
          lastFrameUrl: mediaParent?.data.output?.lastFrameUrl,
          imageUrl: mediaParent?.data.output?.imageUrl,
          audioUrl: mediaParent?.data.output?.audioUrl,
          durationSec: mediaParent?.data.output?.durationSec,
        };
        break;
      }

      case "timeline": {
        const videoClips = allUpstream.filter((u) => {
          if (!u.data.output?.videoUrl) return false;
          if (u.data.branchGroupId && u.data.isWinner === false) return false;
          return true;
        });
        const totalDur = videoClips.reduce(
          (sum, u) => sum + (u.data.output?.durationSec ?? 4),
          0
        );
        output = {
          summary: `已汇聚 ${videoClips.length} 条成片镜头 · 总时长 ${totalDur.toFixed(1)}s`,
          durationSec: Number(totalDur.toFixed(1)),
          provider: "timeline-compositor",
          updatedAt: new Date().toISOString(),
        };
        break;
      }
    }

    output.executionMs = Date.now() - nodeStart;
    node.data.contentHash = contentHash;
    node.data.output = output;
    node.data.status = "succeeded";
    node.data.progress = 100;

    if (
      node.type !== "timeline" &&
      node.type !== "iterator" &&
      !usedDegradedFallback
    ) {
      await setCachedOutput(contentHash, output);
    } else if (usedDegradedFallback) {
      emitNodeLog(
        node,
        "warn",
        "cache",
        `本次 Live 执行触发了 Sandbox/本地降级，跳过写入持久缓存 #${contentHash.slice(0, 8)}，待 GPU 恢复后下次运行自动重试真渲染`,
        { contentHash, provider: output.provider }
      );
    }

    executed++;
    emitNodeLog(
      node,
      "success",
      "output",
      `执行完成（耗时 ${output.executionMs}ms · 引擎 ${output.provider ?? node.type}）：${output.summary ?? "OK"}`,
      {
        executionMs: output.executionMs,
        provider: output.provider,
        contentHash,
        imageUrl: output.imageUrl,
        audioUrl: output.audioUrl,
        videoUrl: output.videoUrl,
        lastFrameUrl: output.lastFrameUrl,
        durationSec: output.durationSec,
        qcScore: output.qcScore,
      }
    );
    onEvent({
      type: "node:succeeded",
      nodeId,
      nodeLabel: node.data.label,
      nodeType: node.type,
      contentHash,
      output,
      progress: 100,
    });
    return output;
  };

  onEvent({
    type: "run:start",
    totalLevels: levels.length,
    message: `启动持久化 DAG 任务（${subgraph.nodes.length} 节点 / ${levels.length} 并行层 / ${settings.mode.toUpperCase()}）`,
  });

  for (let levelIndex = 0; levelIndex < levels.length; levelIndex++) {
    throwIfAborted();
    const levelIds = levels[levelIndex];
    onEvent({
      type: "level:start",
      levelIndex,
      totalLevels: levels.length,
      message: `进入第 ${levelIndex + 1}/${levels.length} 并行层（${levelIds.length} 节点）`,
    });

    await Promise.all(
      levelIds.map(async (nodeId) => {
        if (signal?.aborted) return;
        const node = liveNodeMap.get(nodeId);
        if (!node) return;
        onEvent({
          type: "node:queued",
          nodeId,
          nodeLabel: node.data.label,
          nodeType: node.type,
          progress: 5,
        });
        try {
          await runSingleNode(node, false);
        } catch (err) {
          if (signal?.aborted) return;
          failed++;
          const message = err instanceof Error ? err.message : String(err);
          const errorStack =
            err instanceof Error && err.stack
              ? err.stack.split("\n").slice(0, 6).join("\n")
              : undefined;
          const errorHint = inferTroubleshootingHint(message, node.type);
          node.data.status = "failed";
          node.data.error = message;
          emitNodeLog(node, "error", "error", `节点执行失败：${message}`, {
            error: message,
            hint: errorHint,
            stack: errorStack,
          });
          onEvent({
            type: "node:failed",
            nodeId,
            nodeLabel: node.data.label,
            nodeType: node.type,
            error: message,
            errorStack,
            errorHint,
          });
        }
      })
    );
  }

  throwIfAborted();

  onEvent({
    type: "run:complete",
    stats: {
      executed,
      cached,
      failed,
      durationMs: Date.now() - startedAt,
    },
  });
}
