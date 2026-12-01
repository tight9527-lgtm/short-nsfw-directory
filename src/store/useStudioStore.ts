"use client";

import { create } from "zustand";
import {
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type EdgeChange,
  type NodeChange,
} from "@xyflow/react";
import type {
  AgentAction,
  AgentStageTrace,
  CharacterAsset,
  CharacterNodeData,
  ContinuityAuditReport,
  DramaProject,
  DramaSeasonPlan,
  EpisodeData,
  ExecutionSSEEvent,
  ExecutionScope,
  I2VNodeData,
  LipSyncNodeData,
  MultiAgentPipelineConfig,
  NodeType,
  OneClickProductionRecord,
  PipelineAgentId,
  ProjectSummary,
  PropAsset,
  ReviewStatus,
  RuntimeSettings,
  SceneAsset,
  SceneBlockMeta,
  ScriptNodeData,
  ShotSpec,
  T2INodeData,
  TimelineClip,
  TTSNodeData,
  WorkflowEdge,
  WorkflowJobRecord,
  WorkflowNode,
  WorkflowNodeData,
  WorkflowTemplateMeta,
  WorldContextBible,
  WorldStateLedger,
} from "@/types/workflow";
import {
  DEFAULT_PIPELINE_CONFIG,
  normalizePipelineConfig,
} from "@/lib/agent/pipeline/types";
import type { HarnessRunRecord } from "@/types/harness";
import type {
  GlobalAssetLibrary,
  GlobalCameraPreset,
  GlobalCharacterCard,
  GlobalLibraryKind,
  GlobalLoraAsset,
} from "@/types/library";
import { canConnectPorts, PORT_COLORS } from "@/lib/dag/ports";
import {
  collectDownstreamIds,
  propagateDirty,
  wouldCreateCycle,
} from "@/lib/dag/compiler";
import { autoLayoutGraph } from "@/lib/dag/layout";
import { uid } from "@/lib/utils";
import {
  getDirectorPreset,
  mergeWorldContextWithDirector,
} from "@/lib/directors/presets";
import type { CollaboratorPresence } from "@/lib/collab/roomBroker";
import {
  createYjsCollabSession,
  type YjsCollabSession,
} from "@/lib/collab/yjsClient";

const SETTINGS_STORAGE_KEY = "dramaflow_runtime_settings_v1";
const LAST_PROJECT_STORAGE_KEY = "dramaflow_last_project_v1";
const ACTIVE_PRODUCTION_STORAGE_KEY = "dramaflow_active_production_v1";

function rememberActiveProductionId(productionId: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (productionId) {
      localStorage.setItem(ACTIVE_PRODUCTION_STORAGE_KEY, productionId);
    } else {
      localStorage.removeItem(ACTIVE_PRODUCTION_STORAGE_KEY);
    }
  } catch {
    // ignore storage restrictions
  }
}

function getRememberedProductionId(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return localStorage.getItem(ACTIVE_PRODUCTION_STORAGE_KEY) || undefined;
  } catch {
    return undefined;
  }
}

function rememberActiveProject(projectId: string) {
  if (typeof window === "undefined" || !projectId) return;
  try {
    localStorage.setItem(LAST_PROJECT_STORAGE_KEY, projectId);
    const url = new URL(window.location.href);
    if (url.searchParams.get("project") !== projectId) {
      url.searchParams.set("project", projectId);
      window.history.replaceState({}, "", url.toString());
    }
  } catch {
    // ignore storage/history restrictions
  }
}

function getRememberedProjectId(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return localStorage.getItem(LAST_PROJECT_STORAGE_KEY) || undefined;
  } catch {
    return undefined;
  }
}

export class ProductionCancelledError extends Error {
  constructor(
    message = "已手动中断一键成片任务（已完成阶段与节点均已保留）"
  ) {
    super(message);
    this.name = "ProductionCancelledError";
  }
}

export interface ImageLightboxPayload {
  src: string;
  title?: string;
  subtitle?: string;
}

export interface RunLogEntry {
  id: string;
  time: string;
  timestamp: string;
  level: "debug" | "info" | "success" | "cache" | "warn" | "error";
  nodeId?: string;
  nodeLabel?: string;
  nodeType?: NodeType;
  stage?: string;
  text: string;
  detail?: Record<string, unknown>;
}

interface Snapshot {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  assets: CharacterAsset[];
}

interface StudioState {
  projectId: string;
  projectName: string;
  projectDescription: string;
  projects: ProjectSummary[];
  templates: WorkflowTemplateMeta[];
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  assets: CharacterAsset[];
  scenes: SceneAsset[];
  props: PropAsset[];
  worldStateLedger: WorldStateLedger | null;
  sceneBlocks: SceneBlockMeta[];
  worldContext: WorldContextBible | null;
  episodes: EpisodeData[];
  activeEpisodeId: string;
  seasonPlan: DramaSeasonPlan | null;
  selectedNodeId: string | null;
  runtimeSettings: RuntimeSettings;

  // UI Drawers & Modals
  leftTab: "agent" | "assets" | null;
  inspectorOpen: boolean;
  inspectorTab: "props" | "logs";
  logsDrawerOpen: boolean;
  timelineOpen: boolean;
  settingsOpen: boolean;
  galleryOpen: boolean;
  galleryInitialTab: "create" | "templates" | "projects";
  costModalOpen: boolean;
  deployModalOpen: boolean;
  reviewModalOpen: boolean;
  seasonMatrixOpen: boolean;
  commandPaletteOpen: boolean;
  jobsDrawerOpen: boolean;
  harnessModalOpen: boolean;
  libraryModalOpen: boolean;
  monitorModalOpen: boolean;
  imageLightbox: ImageLightboxPayload | null;
  libraryInitialTab: GlobalLibraryKind;
  globalLibrary: GlobalAssetLibrary | null;
  lastExportedMp4Url: string | null;
  toast: { type: "info" | "success" | "error"; message: string } | null;

  // Yjs Realtime Collaboration state
  collabConnected: boolean;
  collabClientId: string;
  collabSelfName: string;
  collabSelfColor: string;
  collabPeers: CollaboratorPresence[];

  // Execution state
  isRunning: boolean;
  isProducingNovel: boolean;
  novelProductionStage: string | null;
  activeProduction: OneClickProductionRecord | null;
  activeJobId: string | null;
  activeJobRecord: WorkflowJobRecord | null;
  activeHarnessRun: HarnessRunRecord | null;
  lastRunStats: ExecutionSSEEvent["stats"] | null;
  runLogs: RunLogEntry[];
  isLoadingProject: boolean;

  // Undo / Redo stacks
  past: Snapshot[];
  future: Snapshot[];

  // Actions
  loadInitialProject: (reset?: boolean, projectId?: string) => Promise<void>;
  fetchProjectsAndTemplates: () => Promise<void>;
  createBlankProject: (params: {
    name?: string;
    genre?: string;
    directorStyleId?: string;
    aspectRatio?: "9:16" | "16:9";
    globalCharacterIds?: string[];
  }) => Promise<void>;
  produceProjectFromNovel: (params: {
    title?: string;
    novelText: string;
    genre: string;
    directorStyleId?: string;
    targetEpisodeDurationSec?: number;
    episodeCount?: number;
    shotsPerEpisode?: number;
    aspectRatio: "9:16" | "16:9";
    enableLipSync: boolean;
    enableUpscale: boolean;
    autoProduceMp4: boolean;
    globalCharacterIds?: string[];
    pipelineConfig?: Partial<MultiAgentPipelineConfig>;
    novelFile?: File;
    onStage?: (stage: string) => void;
  }) => Promise<{
    project: DramaProject;
    mode: "sandbox" | "live";
    seasonPlan?: DramaSeasonPlan;
    summary: {
      characterCount: number;
      sceneCount: number;
      seasonCount: number;
      episodeCount: number;
      materializedEpisodes: number;
      totalShots: number;
      targetEpisodeDurationSec: number;
      estimatedTotalDurationSec: number;
      worldEra: string;
      atmosphere: string;
      rationale: string;
    };
    exportedMp4Url?: string;
  }>;
  pipelineConfig: MultiAgentPipelineConfig;
  setPipelineConfig: (config: Partial<MultiAgentPipelineConfig>) => void;
  canvasViewMode: "graph" | "storyboard";
  setCanvasViewMode: (mode: "graph" | "storyboard") => void;
  runMultiAgentScriptPolish: (
    scriptNodeId: string,
    opts?: { startFromAgent?: PipelineAgentId; directorNote?: string }
  ) => Promise<boolean>;
  generateBibleArt: (
    kind: "characters" | "scenes" | "props",
    force?: boolean
  ) => Promise<number>;
  createProjectFromTemplate: (templateId: string, customName?: string) => Promise<void>;
  cloneCurrentProject: () => Promise<void>;
  renameCurrentProject: (newName: string) => void;
  deleteProjectById: (projectId: string) => Promise<void>;
  saveProjectToServer: () => Promise<void>;
  onNodesChange: (changes: NodeChange<WorkflowNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<WorkflowEdge>[]) => void;
  onConnect: (connection: Connection) => void;
  selectNode: (nodeId: string | null) => void;
  setLeftTab: (tab: "agent" | "assets" | null) => void;
  setInspectorOpen: (open: boolean) => void;
  setInspectorTab: (tab: "props" | "logs") => void;
  openNodeLogs: (nodeId: string) => void;
  setLogsDrawerOpen: (open: boolean) => void;
  clearRunLogs: () => void;
  clearNodeLogs: (nodeId: string) => void;
  setTimelineOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setGalleryOpen: (open: boolean) => void;
  openGallery: (tab?: "create" | "templates" | "projects") => void;
  setLastExportedMp4Url: (url: string | null) => void;
  setCostModalOpen: (open: boolean) => void;
  setDeployModalOpen: (open: boolean) => void;
  setReviewModalOpen: (open: boolean) => void;
  setSeasonMatrixOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setJobsDrawerOpen: (open: boolean) => void;
  setHarnessModalOpen: (open: boolean) => void;
  setLibraryModalOpen: (open: boolean) => void;
  setMonitorModalOpen: (open: boolean) => void;
  openImageLightbox: (payload: ImageLightboxPayload) => void;
  closeImageLightbox: () => void;
  openLibrary: (tab?: GlobalLibraryKind) => void;
  closeAllModals: () => void;
  fetchGlobalLibrary: () => Promise<void>;
  promoteCharacterToGlobalLibrary: (asset: CharacterAsset) => Promise<void>;
  importGlobalCharacterToProject: (card: GlobalCharacterCard) => Promise<void>;
  applyGlobalLoraToSelectedNode: (
    lora: GlobalLoraAsset,
    explicitNodeId?: string
  ) => Promise<void>;
  applyGlobalCameraPresetToSelectedNode: (
    preset: GlobalCameraPreset,
    explicitNodeId?: string
  ) => Promise<void>;
  syncProjectFromServer: () => Promise<void>;
  switchEpisode: (episodeId: string) => void;
  createEpisode: (title?: string) => void;
  upsertScene: (scene: SceneAsset) => void;
  deleteScene: (sceneId: string) => void;
  upsertProp: (prop: PropAsset) => void;
  deleteProp: (propId: string) => void;
  appendSceneBlock: (payload: {
    sceneBlock: SceneBlockMeta;
    newShots: ShotSpec[];
    newProps: PropAsset[];
    newNodes: WorkflowNode[];
    newEdges: WorkflowEdge[];
    updatedLedger: WorldStateLedger;
  }) => void;
  updateWorldContext: (patch: Partial<WorldContextBible>) => void;
  applyDirectorStyle: (directorStyleId: string | null) => void;
  setNodeReview: (nodeId: string, status: ReviewStatus, commentText?: string) => void;
  rejectAndRerollNode: (
    nodeId: string,
    reason?: string,
    applyPromptPatch?: boolean
  ) => Promise<void>;
  reconnectJob: (jobId: string, opts?: { silent?: boolean }) => Promise<void>;
  detachActiveJobStream: () => void;
  attachOneClickProduction: (
    productionId: string,
    opts?: {
      autoSwitchToCreatedProject?: boolean;
      onStage?: (stage: string) => void;
    }
  ) => Promise<OneClickProductionRecord | null>;
  cancelActiveProduction: () => Promise<void>;
  checkAndAttachProjectTasks: (projectId?: string) => Promise<void>;
  setActiveHarnessRun: (run: HarnessRunRecord | null) => void;
  connectCollabRoom: (roomId: string) => void;
  disconnectCollabRoom: () => void;
  broadcastCursor: (cursor: { x: number; y: number } | null) => void;
  reorderTimelineClips: (fromIndex: number, toIndex: number) => void;
  showToast: (type: "info" | "success" | "error", message: string) => void;

  updateNodeData: (nodeId: string, patch: Partial<WorkflowNodeData>) => void;
  addNode: (nodeType: NodeType, position?: { x: number; y: number }) => string;
  deleteNode: (nodeId: string) => void;
  forkBranchNode: (
    nodeId: string,
    opts?: { branchLabel?: string; promptSuffix?: string; cameraMove?: ShotSpec["cameraMove"] }
  ) => string | null;
  selectBranchWinner: (nodeId: string) => void;
  expandIteratorShots: (iteratorNodeId: string) => void;
  syncStoryboardToCanvas: (scriptNodeId: string) => void;

  // Asset Vault
  upsertAsset: (asset: CharacterAsset) => void;
  deleteAsset: (assetId: string) => void;
  addCharacterNodeFromAsset: (asset: CharacterAsset) => void;
  rescanProjectCast: () => Promise<number>;

  // Layout, Undo/Redo, Import/Export
  autoLayout: () => void;
  undo: () => void;
  redo: () => void;
  updateRuntimeSettings: (settings: RuntimeSettings) => void;
  importWorkflowJson: (jsonText: string) => void;
  applyAgentActions: (actions: AgentAction[]) => void;

  // Execution & Selectors
  runWorkflow: (scope: ExecutionScope, targetNodeId?: string, forceRefresh?: boolean) => Promise<void>;
  getTimelineClips: () => TimelineClip[];
}

function syncCharacterPortraitToVault(
  nodes: WorkflowNode[],
  assets: CharacterAsset[],
  nodeId: string,
  imageUrl?: string
): CharacterAsset[] {
  if (!imageUrl) return assets;
  const charNode = nodes.find(
    (n) => n.id === nodeId && n.data.nodeType === "character"
  );
  if (!charNode) return assets;
  const cd = charNode.data as CharacterNodeData;
  let changed = false;
  const nextAssets = assets.map((a) => {
    if (a.id !== cd.assetId && a.alias !== cd.alias) return a;
    if (a.referenceImages[0] === imageUrl) return a;
    changed = true;
    return {
      ...a,
      referenceImages: [
        imageUrl,
        ...a.referenceImages.filter((u) => u !== imageUrl),
      ].slice(0, 6),
    };
  });
  return changed ? nextAssets : assets;
}

const DEFAULT_SETTINGS: RuntimeSettings = {
  mode: "sandbox",
  llm: { baseUrl: "https://api.openai.com/v1", apiKey: "", model: "gpt-4o-mini" },
  comfyui: { serverUrl: "http://127.0.0.1:8188", enabled: false },
  tts: { provider: "local-speech", baseUrl: "", apiKey: "", voice: "", enabled: false },
  cloudVideo: {
    provider: "ark-seedance",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    apiKey: "",
    model: "doubao-seedance-1-0-pro-250528",
    enabled: false,
  },
  resilience: {
    comfyMaxConcurrency: 1,
    enableFallbackChain: true,
    webhookUrl: "",
  },
};

function loadStoredSettings(): RuntimeSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<RuntimeSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      llm: { ...DEFAULT_SETTINGS.llm, ...parsed.llm },
      comfyui: { ...DEFAULT_SETTINGS.comfyui, ...parsed.comfyui },
      tts: { ...DEFAULT_SETTINGS.tts, ...parsed.tts },
      cloudVideo: { ...DEFAULT_SETTINGS.cloudVideo, ...parsed.cloudVideo },
      resilience: {
        comfyMaxConcurrency: parsed.resilience?.comfyMaxConcurrency ?? 1,
        enableFallbackChain: parsed.resilience?.enableFallbackChain ?? true,
        webhookUrl: parsed.resilience?.webhookUrl ?? "",
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let activeJobAbortController: AbortController | null = null;
let novelProductionAbortController: AbortController | null = null;
let productionPollTimer: ReturnType<typeof setInterval> | null = null;
let activeProductionPollToken = 0;
let harnessPollTimer: ReturnType<typeof setInterval> | null = null;
let activeCollabSession: YjsCollabSession | null = null;

function createDefaultNodeData(nodeType: NodeType, count: number): WorkflowNodeData {
  switch (nodeType) {
    case "script":
      return {
        label: `剧本大纲 #${count}`,
        nodeType: "script",
        status: "idle",
        progress: 0,
        genre: "赛博悬疑短剧",
        storyInput: "请输入一句话短剧创意或小说段落…",
        shotCount: 3,
      };
    case "character":
      return {
        label: `角色圣经 · @新角色${count}`,
        nodeType: "character",
        status: "idle",
        progress: 0,
        assetId: uid("asset"),
        alias: `角色${count}`,
        name: `角色${count}`,
        role: "重要配角",
        appearance: "东方虚拟角色，精致电影感五官",
        outfit: "现代都市风衣",
        styleTags: "cinematic lighting, 8k",
        loraName: `char_${count}_v1.safetensors`,
        voiceId: "cosy_default_01",
        accentColor: "#F59E0B",
      };
    case "iterator":
      return {
        label: "分镜扇出器 (Iterator)",
        nodeType: "iterator",
        status: "idle",
        progress: 0,
        mode: "fan_out",
        expandedShotIds: [],
      };
    case "t2i":
      return {
        label: `关键帧生成 #${count}`,
        nodeType: "t2i",
        status: "idle",
        progress: 0,
        shotIndex: count,
        prompt: "@林风 电影级特写镜头，光影层次丰富",
        negativePrompt: "lowres, blurry, extra fingers",
        model: "sandbox-flux",
        aspectRatio: "9:16",
        seed: Math.floor(100000 + Math.random() * 899999),
        steps: 24,
        loraStrength: 0.85,
      };
    case "tts":
      return {
        label: `情绪配音 #${count}`,
        nodeType: "tts",
        status: "idle",
        progress: 0,
        shotIndex: count,
        dialogue: "这一局，该轮到我们出牌了。",
        speakerAlias: "林风",
        emotion: "冷静",
        speed: 1.0,
        provider: "sandbox-wav",
      };
    case "i2v":
      return {
        label: `图生视频 #${count}`,
        nodeType: "i2v",
        status: "idle",
        progress: 0,
        shotIndex: count,
        prompt: "镜头平滑推进，衣袂微动，电影质感动态光影",
        model: "sandbox-wan22",
        cameraMove: "推镜",
        durationSec: 4.0,
        fps: 24,
        seed: Math.floor(100000 + Math.random() * 899999),
        useLightningLora: true,
      };
    case "lipsync":
      return {
        label: `对口型 LipSync #${count}`,
        nodeType: "lipsync",
        status: "idle",
        progress: 0,
        model: "sandbox-lipsync",
        syncStrength: 1.4,
        enhanceFace: true,
      };
    case "upscale":
      return {
        label: `超分补帧 #${count}`,
        nodeType: "upscale",
        status: "idle",
        progress: 0,
        model: "sandbox-ffmpeg",
        targetFps: 60,
        targetResolution: "1080p",
      };
    case "qc":
      return {
        label: `VLM 视觉质检 #${count}`,
        nodeType: "qc",
        status: "idle",
        progress: 0,
        threshold: 85,
        autoRetry: true,
        checkFaceConsistency: true,
        checkAnatomy: true,
      };
    case "timeline":
      return {
        label: "成片时间线合成器",
        nodeType: "timeline",
        status: "idle",
        progress: 0,
        projectTitle: "DramaFlow_Short_EP01",
        resolution: "1080x1920",
        fps: 24,
        includeSubtitles: true,
      };
  }
}

export const useStudioStore = create<StudioState>((set, get) => {
  const pushHistory = () => {
    const { nodes, edges, assets, past } = get();
    const snap: Snapshot = {
      nodes: structuredClone(nodes),
      edges: structuredClone(edges),
      assets: structuredClone(assets),
    };
    set({
      past: [...past.slice(-24), snap],
      future: [],
    });
  };

  const scheduleAutoSave = () => {
    const { nodes, edges } = get();
    activeCollabSession?.pushGraphState(nodes, edges);
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      void get().saveProjectToServer();
    }, 900);
  };

  const appendLog = (
    level: RunLogEntry["level"],
    text: string,
    meta?: {
      nodeId?: string;
      nodeLabel?: string;
      nodeType?: NodeType;
      stage?: string;
      detail?: Record<string, unknown>;
      timestamp?: string;
    }
  ) => {
    const timestamp = meta?.timestamp ?? new Date().toISOString();
    const time = new Date(timestamp).toLocaleTimeString("zh-CN", {
      hour12: false,
    });
    set((s) => ({
      runLogs: [
        ...s.runLogs.slice(-299),
        {
          id: uid("log"),
          time,
          timestamp,
          level,
          nodeId: meta?.nodeId,
          nodeLabel: meta?.nodeLabel,
          nodeType: meta?.nodeType,
          stage: meta?.stage,
          text,
          detail: meta?.detail,
        },
      ],
    }));
  };

  return {
    projectId: "proj_neon_contract",
    projectName: "霓虹雨夜：第七号契约 (EP01)",
    projectDescription: "",
    pipelineConfig: DEFAULT_PIPELINE_CONFIG,
    setPipelineConfig: (config) => {
      set({ pipelineConfig: normalizePipelineConfig(config) });
    },
    canvasViewMode: "graph",
    setCanvasViewMode: (mode) => {
      set({ canvasViewMode: mode });
    },
    generateBibleArt: async (kind, force = false) => {
      const state = get();
      try {
        const res = await fetch("/api/agent/generate-bible-art", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind,
            characters: kind === "characters" ? state.assets : undefined,
            scenes: kind === "scenes" ? state.scenes : undefined,
            props: kind === "props" ? state.props : undefined,
            worldContext: state.worldContext,
            force,
            settings: state.runtimeSettings,
          }),
        });
        const data = (await res.json()) as {
          generated?: Array<{
            id: string;
            alias: string;
            imageUrl: string;
            provider: string;
          }>;
          error?: string;
        };
        if (!res.ok || !data.generated) {
          throw new Error(data.error ?? "批量生成圣经视觉图失败");
        }
        const byId = new Map(data.generated.map((g) => [g.id, g]));
        if (kind === "characters") {
          set((s) => ({
            assets: s.assets.map((a) => {
              const hit = byId.get(a.id);
              if (!hit) return a;
              return {
                ...a,
                referenceImages: [
                  hit.imageUrl,
                  ...a.referenceImages.filter((u) => u !== hit.imageUrl),
                ].slice(0, 6),
              };
            }),
            nodes: s.nodes.map((n) => {
              if (n.data.nodeType !== "character") return n;
              const hit = byId.get((n.data as CharacterNodeData).assetId);
              if (!hit) return n;
              return {
                ...n,
                data: {
                  ...n.data,
                  status: "succeeded",
                  progress: 100,
                  output: {
                    ...(n.data.output ?? {}),
                    summary: `角色定妆照已就绪 (@${hit.alias})`,
                    imageUrl: hit.imageUrl,
                    posterUrl: hit.imageUrl,
                    provider: hit.provider,
                    updatedAt: new Date().toISOString(),
                  },
                },
              };
            }),
          }));
          scheduleAutoSave();
          get().showToast(
            "success",
            `已完成全员 ${data.generated.length} 位角色定妆照生成（双击可全屏预览，T2I 出图自动参考锁脸）`
          );
        } else if (kind === "props") {
          set((s) => ({
            props: s.props.map((pr) => {
              const hit = byId.get(pr.id);
              if (!hit) return pr;
              return {
                ...pr,
                referenceImages: [
                  hit.imageUrl,
                  ...pr.referenceImages.filter((u) => u !== hit.imageUrl),
                ].slice(0, 4),
              };
            }),
          }));
          scheduleAutoSave();
          get().showToast(
            "success",
            `已完成全部 ${data.generated.length} 组 $道具 棚拍母版图生成（跨镜头像素锁已就绪）`
          );
        } else {
          set((s) => ({
            scenes: s.scenes.map((sc) => {
              const hit = byId.get(sc.id);
              return hit ? { ...sc, referenceImageUrl: hit.imageUrl } : sc;
            }),
          }));
          scheduleAutoSave();
          get().showToast(
            "success",
            `已完成全部 ${data.generated.length} 组 #场景 光影概念图生成（双击可全屏审阅）`
          );
        }
        return data.generated.length;
      } catch (err) {
        get().showToast(
          "error",
          err instanceof Error ? err.message : "批量生成圣经视觉图失败"
        );
        return 0;
      }
    },
    runMultiAgentScriptPolish: async (scriptNodeId, opts) => {
      const state = get();
      const target = state.nodes.find(
        (n) => n.id === scriptNodeId && n.data.nodeType === "script"
      );
      if (!target) return false;
      const sd = target.data as ScriptNodeData;
      if (!sd.storyInput || sd.storyInput.trim().length < 10) {
        state.showToast("error", "请先填写至少 10 个字的剧本大纲或小说正文");
        return false;
      }

      const activeConfig = normalizePipelineConfig(
        sd.pipelineConfig ?? state.pipelineConfig
      );
      const directorNotes =
        opts?.startFromAgent && opts.directorNote?.trim()
          ? { [opts.startFromAgent]: opts.directorNote.trim() }
          : undefined;
      set((s) => ({
        nodes: s.nodes.map((n) =>
          n.id === scriptNodeId
            ? {
                ...n,
                data: {
                  ...n.data,
                  status: "running",
                  progress: 22,
                  error: undefined,
                },
              }
            : n
        ),
      }));

      try {
        const res = await fetch("/api/agent/pipeline", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: state.projectName,
            storyInput: sd.storyInput,
            genre: sd.genre,
            shotCount: sd.shotCount,
            directorStyleId: state.worldContext?.directorStyleId,
            pipelineConfig: activeConfig,
            startFromAgent: opts?.startFromAgent,
            directorNotes,
            existingShots:
              sd.storyboardShots && sd.storyboardShots.length > 0
                ? sd.storyboardShots
                : sd.output?.shots,
            previousTraces: sd.agentTraces,
            existingCharacters: state.assets,
            existingScenes: state.scenes,
            existingWorldContext: state.worldContext,
            settings: state.runtimeSettings,
          }),
        });
        const data = (await res.json()) as {
          shots?: ShotSpec[];
          characters?: CharacterAsset[];
          scenes?: SceneAsset[];
          worldContext?: WorldContextBible;
          agentTraces?: AgentStageTrace[];
          auditReport?: ContinuityAuditReport;
          pipelineConfig?: MultiAgentPipelineConfig;
          mode?: "live" | "sandbox";
          error?: string;
        };
        if (!res.ok || !data.shots) {
          throw new Error(data.error ?? "多 Agent 剧本精修失败");
        }

        const polishedShots = data.shots;
        const auditScore = data.auditReport?.score ?? 92;

        // Merge newly discovered characters & scenes without overwriting user uploads/edits
        const curAssets = get().assets;
        const newChars = (data.characters ?? []).filter(
          (c) => !curAssets.some((ea) => ea.alias === c.alias || ea.name === c.name)
        );
        const mergedAssets = [...curAssets, ...newChars];

        const curScenes = get().scenes;
        const newScenes = (data.scenes ?? []).filter(
          (sc) => !curScenes.some((es) => es.alias === sc.alias)
        );
        const mergedScenes = [...curScenes, ...newScenes];

        const nextWorld = get().worldContext ?? data.worldContext ?? null;

        pushHistory();
        set((s) => ({
          assets: mergedAssets,
          scenes: mergedScenes,
          worldContext: nextWorld,
          nodes: s.nodes.map((n) =>
            n.id === scriptNodeId
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    status: "succeeded",
                    progress: 100,
                    storyboardShots: polishedShots,
                    pipelineConfig: data.pipelineConfig ?? activeConfig,
                    agentTraces: data.agentTraces,
                    auditReport: data.auditReport,
                    output: {
                      summary: `多 Agent（${activeConfig.enabledAgents.length} 工种）精修完成 · 终审 ${auditScore}/100 · ${polishedShots.length} 镜`,
                      shots: polishedShots,
                      text: polishedShots
                        .map((sh) => `[S${sh.shotIndex}] ${sh.title}`)
                        .join("\n"),
                      provider: `multi-agent:${data.mode ?? "sandbox"}`,
                      updatedAt: new Date().toISOString(),
                    },
                  },
                }
              : n
          ),
        }));
        scheduleAutoSave();

        const extras: string[] = [];
        if (newChars.length > 0) extras.push(`补全 ${newChars.length} 位新角色`);
        if (newScenes.length > 0) extras.push(`补全 ${newScenes.length} 组新场景`);
        get().showToast(
          "success",
          `多 Agent 流水线（${activeConfig.enabledAgents.length} 工种）精修完成：${polishedShots.length} 镜 · 终审 ${auditScore}/100${extras.length ? `（已自动${extras.join("、")}）` : ""}`
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "多 Agent 剧本精修失败";
        set((s) => ({
          nodes: s.nodes.map((n) =>
            n.id === scriptNodeId
              ? { ...n, data: { ...n.data, status: "failed", progress: 0, error: msg } }
              : n
          ),
        }));
        get().showToast("error", msg);
        return false;
      }
    },
    projects: [],
    templates: [],
    nodes: [],
    edges: [],
    assets: [],
    scenes: [],
    props: [],
    worldStateLedger: null,
    sceneBlocks: [],
    worldContext: null,
    episodes: [],
    activeEpisodeId: "ep_01",
    seasonPlan: null,
    selectedNodeId: null,
    runtimeSettings: DEFAULT_SETTINGS,

    leftTab: "agent",
    inspectorOpen: true,
    inspectorTab: "props",
    logsDrawerOpen: false,
    timelineOpen: false,
    settingsOpen: false,
    galleryOpen: false,
    galleryInitialTab: "templates",
    costModalOpen: false,
    deployModalOpen: false,
    reviewModalOpen: false,
    seasonMatrixOpen: false,
    commandPaletteOpen: false,
    jobsDrawerOpen: false,
    harnessModalOpen: false,
    libraryModalOpen: false,
    monitorModalOpen: false,
    imageLightbox: null,
    libraryInitialTab: "characters",
    globalLibrary: null,
    lastExportedMp4Url: null,
    toast: null,

    collabConnected: false,
    collabClientId: "",
    collabSelfName: "",
    collabSelfColor: "#A855F7",
    collabPeers: [],

    isRunning: false,
    isProducingNovel: false,
    novelProductionStage: null,
    activeProduction: null,
    activeJobId: null,
    activeJobRecord: null,
    activeHarnessRun: null,
    lastRunStats: null,
    runLogs: [],
    isLoadingProject: true,

    past: [],
    future: [],

    showToast: (type, message) => {
      if (toastTimer) clearTimeout(toastTimer);
      set({ toast: { type, message } });
      toastTimer = setTimeout(() => set({ toast: null }), 3800);
    },

    setActiveHarnessRun: (run) => set({ activeHarnessRun: run }),

    detachActiveJobStream: () => {
      if (activeJobAbortController) {
        try {
          activeJobAbortController.abort();
        } catch {
          // ignore
        }
        activeJobAbortController = null;
      }
      if (harnessPollTimer) {
        clearInterval(harnessPollTimer);
        harnessPollTimer = null;
      }
      if (productionPollTimer) {
        clearInterval(productionPollTimer);
        productionPollTimer = null;
      }
      activeProductionPollToken++;
      set({
        isRunning: false,
        isProducingNovel: false,
        novelProductionStage: null,
        activeProduction: null,
        activeJobId: null,
        activeJobRecord: null,
        activeHarnessRun: null,
      });
    },

    attachOneClickProduction: async (productionId, opts) => {
      if (productionPollTimer) {
        clearInterval(productionPollTimer);
        productionPollTimer = null;
      }
      const myToken = ++activeProductionPollToken;
      let switchedToCreatedProject = false;
      let lastStageText = "";
      let attachedJobId: string | null = null;

      return await new Promise<OneClickProductionRecord | null>((resolve) => {
        let settled = false;
        const finish = (rec: OneClickProductionRecord | null) => {
          if (settled) return;
          settled = true;
          if (productionPollTimer && myToken === activeProductionPollToken) {
            clearInterval(productionPollTimer);
            productionPollTimer = null;
          }
          resolve(rec);
        };

        const pollOnce = async () => {
          if (myToken !== activeProductionPollToken) {
            finish(null);
            return;
          }
          try {
            const res = await fetch(
              `/api/agent/one-click/${encodeURIComponent(productionId)}`,
              { cache: "no-store" }
            );
            if (myToken !== activeProductionPollToken) {
              finish(null);
              return;
            }
            if (!res.ok) {
              if (res.status === 404) {
                if (getRememberedProductionId() === productionId) {
                  rememberActiveProductionId(null);
                }
                set({
                  isProducingNovel: false,
                  novelProductionStage: null,
                  activeProduction: null,
                });
                finish(null);
              }
              return;
            }

            const data = (await res.json()) as {
              production?: OneClickProductionRecord;
            };
            const prod = data.production;
            if (!prod || myToken !== activeProductionPollToken) return;

            if (prod.stageMessage && prod.stageMessage !== lastStageText) {
              lastStageText = prod.stageMessage;
              opts?.onStage?.(prod.stageMessage);
            }

            // If a new project was just materialized in Stage 2 and user hasn't navigated away, load it onto canvas!
            if (
              prod.projectId &&
              opts?.autoSwitchToCreatedProject &&
              !switchedToCreatedProject &&
              get().projectId !== prod.projectId
            ) {
              switchedToCreatedProject = true;
              try {
                const projRes = await fetch(
                  `/api/projects?id=${encodeURIComponent(prod.projectId)}`,
                  { cache: "no-store" }
                );
                if (projRes.ok && myToken === activeProductionPollToken) {
                  const pJson = (await projRes.json()) as {
                    project?: DramaProject;
                    projects?: ProjectSummary[];
                  };
                  if (pJson.project) {
                    const p = pJson.project;
                    const eps: EpisodeData[] =
                      p.episodes && p.episodes.length > 0
                        ? p.episodes
                        : [
                            {
                              id: "ep_01",
                              code: "EP01",
                              title: "第1集",
                              nodes: p.nodes,
                              edges: p.edges,
                              updatedAt: p.updatedAt,
                            },
                          ];
                    const activeEp =
                      eps.find((e) => e.id === p.activeEpisodeId) ?? eps[0];
                    rememberActiveProject(p.id);
                    set({
                      projectId: p.id,
                      projectName: p.name,
                      projectDescription: p.description,
                      projects: pJson.projects ?? get().projects,
                      nodes: activeEp.nodes,
                      edges: activeEp.edges,
                      assets: p.assets,
                      scenes: p.scenes ?? [],
                      props: p.props ?? [],
                      worldStateLedger: p.worldStateLedger ?? null,
                      sceneBlocks: p.sceneBlocks ?? [],
                      worldContext: p.worldContext ?? null,
                      episodes: eps,
                      activeEpisodeId: activeEp.id,
                      seasonPlan: p.seasonPlan ?? null,
                      selectedNodeId: activeEp.nodes[0]?.id ?? null,
                      lastExportedMp4Url: null,
                      past: [],
                      future: [],
                      galleryOpen: false,
                    });
                    get().connectCollabRoom(p.id);
                  }
                }
              } catch {
                // non-fatal
              }
            }

            // If user switched to a DIFFERENT project after projectId was assigned, silently detach UI monitor
            if (
              prod.projectId &&
              switchedToCreatedProject &&
              get().projectId !== prod.projectId
            ) {
              finish(null);
              return;
            }
            if (
              prod.projectId &&
              !opts?.autoSwitchToCreatedProject &&
              get().projectId !== prod.projectId
            ) {
              finish(null);
              return;
            }

            // Attach live DAG SSE stream for visual node animation on canvas
            if (
              prod.status === "running" &&
              prod.workflowJobId &&
              prod.projectId === get().projectId &&
              attachedJobId !== prod.workflowJobId &&
              get().activeJobId !== prod.workflowJobId
            ) {
              attachedJobId = prod.workflowJobId;
              void get().reconnectJob(prod.workflowJobId, { silent: true });
            }

            if (prod.status === "running") {
              set({
                activeProduction: prod,
                isProducingNovel: true,
                novelProductionStage: prod.stageMessage,
              });
            } else {
              if (getRememberedProductionId() === productionId) {
                rememberActiveProductionId(null);
              }
              set({
                activeProduction: prod,
                isProducingNovel: false,
                novelProductionStage: null,
                ...(prod.exportedMp4Url
                  ? { lastExportedMp4Url: prod.exportedMp4Url }
                  : {}),
              });
              if (prod.status === "completed") {
                if (prod.projectId === get().projectId) {
                  await get().syncProjectFromServer();
                  if (prod.exportedMp4Url) {
                    set({ timelineOpen: true });
                  }
                }
                void get().fetchProjectsAndTemplates();
                get().showToast(
                  "success",
                  prod.exportedMp4Url
                    ? `一键成片完成：「${prod.projectName}」已生成可下载 MP4！`
                    : `一键改编完成：「${prod.projectName}」已就绪`
                );
              }
              finish(prod);
            }
          } catch {
            // transient poll error; retry next tick
          }
        };

        void pollOnce();
        productionPollTimer = setInterval(() => {
          void pollOnce();
        }, 1200);
      });
    },

    cancelActiveProduction: async () => {
      const { activeJobId, activeProduction, isRunning, isProducingNovel } =
        get();
      if (
        !isRunning &&
        !isProducingNovel &&
        !activeJobId &&
        !activeProduction &&
        !novelProductionAbortController
      ) {
        return;
      }

      if (novelProductionAbortController) {
        try {
          novelProductionAbortController.abort("manual_cancel");
        } catch {
          // ignore
        }
        novelProductionAbortController = null;
      }

      if (productionPollTimer) {
        clearInterval(productionPollTimer);
        productionPollTimer = null;
      }
      activeProductionPollToken++;

      if (activeJobAbortController) {
        try {
          activeJobAbortController.abort("manual_cancel");
        } catch {
          // ignore
        }
        activeJobAbortController = null;
      }

      const prodIdToCancel =
        activeProduction?.status === "running"
          ? activeProduction.productionId
          : getRememberedProductionId();
      if (prodIdToCancel) {
        rememberActiveProductionId(null);
        try {
          await fetch(
            `/api/agent/one-click/${encodeURIComponent(prodIdToCancel)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "cancel" }),
            }
          );
        } catch {
          // best effort
        }
      }

      if (activeJobId) {
        try {
          await fetch(`/api/workflow/jobs/${encodeURIComponent(activeJobId)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "cancel" }),
          });
        } catch {
          // best effort
        }
      }

      set((s) => ({
        isRunning: false,
        isProducingNovel: false,
        novelProductionStage: null,
        activeProduction: s.activeProduction
          ? {
              ...s.activeProduction,
              status: "cancelled",
              stage: "cancelled",
              stageMessage:
                "⏹ 已手动中断一键成片任务（已完成的项目结构与渲染节点均已保留）",
            }
          : null,
        activeJobId: null,
        activeJobRecord: null,
        nodes: s.nodes.map((n) =>
          n.data.status === "running" || n.data.status === "queued"
            ? {
                ...n,
                data: {
                  ...n.data,
                  status: "idle",
                  progress: 0,
                  stepInfo: undefined,
                },
              }
            : n
        ),
        edges: s.edges.map((e) => (e.animated ? { ...e, animated: false } : e)),
      }));

      appendLog("warn", "⏹ 用户已手动中断任务（已完成阶段与节点已保留）");
      get().showToast("info", "已手动中断当前任务（已完成内容已保留）");
      scheduleAutoSave();
    },

    checkAndAttachProjectTasks: async (explicitProjectId?: string) => {
      const targetProjId = explicitProjectId ?? get().projectId;
      if (!targetProjId) return;

      if (harnessPollTimer) {
        clearInterval(harnessPollTimer);
        harnessPollTimer = null;
      }

      try {
        const [jobsRes, runsRes, prodRes] = await Promise.all([
          fetch(`/api/workflow/jobs?projectId=${encodeURIComponent(targetProjId)}`, {
            cache: "no-store",
          }),
          fetch(`/api/harness/runs?projectId=${encodeURIComponent(targetProjId)}`, {
            cache: "no-store",
          }),
          fetch(`/api/agent/one-click?projectId=${encodeURIComponent(targetProjId)}`, {
            cache: "no-store",
          }),
        ]);

        if (get().projectId !== targetProjId) return;

        // 0) Auto-reattach to any running One-Click Import-to-Film production for this project
        //    (or an in-flight Stage-1 production remembered in localStorage before projectId existed!)
        let attachedProd = false;
        if (prodRes.ok) {
          const pData = (await prodRes.json()) as {
            productions?: OneClickProductionRecord[];
          };
          const runningProd = (pData.productions ?? []).find(
            (p) => p.status === "running"
          );
          if (runningProd) {
            attachedProd = true;
            set({
              activeProduction: runningProd,
              isProducingNovel: true,
              novelProductionStage: runningProd.stageMessage,
            });
            void get().attachOneClickProduction(runningProd.productionId, {
              autoSwitchToCreatedProject: false,
            });
          } else {
            const latestDone = (pData.productions ?? []).find(
              (p) => p.status === "completed" && Boolean(p.exportedMp4Url)
            );
            if (latestDone) {
              set({
                activeProduction: latestDone,
                lastExportedMp4Url:
                  latestDone.exportedMp4Url ?? get().lastExportedMp4Url,
              });
            }
          }
        }

        if (!attachedProd) {
          const rememberedProdId = getRememberedProductionId();
          if (rememberedProdId) {
            try {
              const remRes = await fetch(
                `/api/agent/one-click/${encodeURIComponent(rememberedProdId)}`,
                { cache: "no-store" }
              );
              if (remRes.ok) {
                const remJson = (await remRes.json()) as {
                  production?: OneClickProductionRecord;
                };
                const remProd = remJson.production;
                if (remProd && remProd.status === "running") {
                  // Only auto-attach if Stage 1 hasn't assigned a project yet OR it belongs to current project
                  if (!remProd.projectId || remProd.projectId === targetProjId) {
                    set({
                      activeProduction: remProd,
                      isProducingNovel: true,
                      novelProductionStage: remProd.stageMessage,
                    });
                    void get().attachOneClickProduction(remProd.productionId, {
                      autoSwitchToCreatedProject: !remProd.projectId,
                    });
                  }
                } else {
                  rememberActiveProductionId(null);
                }
              } else {
                rememberActiveProductionId(null);
              }
            } catch {
              // ignore
            }
          }
        }

        // 1) Auto-reattach to any running DAG workflow job for this project
        if (jobsRes.ok) {
          const jData = (await jobsRes.json()) as { jobs?: WorkflowJobRecord[] };
          const runningJob = (jData.jobs ?? []).find((j) => j.status === "running");
          if (runningJob) {
            set({ activeJobRecord: runningJob });
            if (
              runningJob.episodeId &&
              runningJob.episodeId !== get().activeEpisodeId &&
              get().episodes.some((ep) => ep.id === runningJob.episodeId)
            ) {
              get().switchEpisode(runningJob.episodeId);
            }
            if (get().activeJobId !== runningJob.jobId) {
              void get().reconnectJob(runningJob.jobId, { silent: false });
            }
          }
        }

        // 2) Auto-detect & monitor any active/paused Harness autonomous run for this project
        if (runsRes.ok) {
          const rData = (await runsRes.json()) as { runs?: HarnessRunRecord[] };
          const activeRun = (rData.runs ?? []).find(
            (r) =>
              r.status === "running" ||
              r.status === "waiting_gate" ||
              r.status === "paused_budget"
          );
          if (activeRun) {
            set({ activeHarnessRun: activeRun });
            harnessPollTimer = setInterval(async () => {
              if (get().projectId !== targetProjId) {
                if (harnessPollTimer) {
                  clearInterval(harnessPollTimer);
                  harnessPollTimer = null;
                }
                return;
              }
              try {
                const pollRes = await fetch(
                  `/api/harness/runs/${encodeURIComponent(activeRun.runId)}`,
                  { cache: "no-store" }
                );
                if (!pollRes.ok) return;
                const pollJson = (await pollRes.json()) as { run?: HarnessRunRecord };
                if (!pollJson.run) return;
                const nextRun = pollJson.run;
                if (
                  nextRun.status === "running" ||
                  nextRun.status === "waiting_gate" ||
                  nextRun.status === "paused_budget"
                ) {
                  set({ activeHarnessRun: nextRun });
                } else {
                  set({ activeHarnessRun: null });
                  if (harnessPollTimer) {
                    clearInterval(harnessPollTimer);
                    harnessPollTimer = null;
                  }
                  if (nextRun.status === "completed") {
                    await get().syncProjectFromServer();
                    get().showToast(
                      "success",
                      `后台 Harness 任务 ${nextRun.runId} 已完成，画布产物已同步`
                    );
                  }
                }
              } catch {
                // ignore transient poll error
              }
            }, 3000);
          } else {
            set({ activeHarnessRun: null });
          }
        }
      } catch {
        // ignore transient network errors
      }
    },

    loadInitialProject: async (reset = false, projectId?: string) => {
      // Detach any SSE stream belonging to a previous project without cancelling its server job
      get().detachActiveJobStream();
      const targetId =
        projectId ??
        getRememberedProjectId() ??
        get().projectId ??
        "proj_neon_contract";
      set({ isLoadingProject: true, runtimeSettings: loadStoredSettings() });
      try {
        const res = await fetch(
          `/api/projects?id=${encodeURIComponent(targetId)}${reset ? "&reset=1" : ""}`,
          { cache: "no-store" }
        );
        const data = (await res.json()) as {
          project: DramaProject;
          projects?: ProjectSummary[];
        };
        if (data.project) {
          rememberActiveProject(data.project.id);
          const eps: EpisodeData[] =
            data.project.episodes && data.project.episodes.length > 0
              ? data.project.episodes
              : [
                  {
                    id: "ep_01",
                    code: "EP01",
                    title: "第1集",
                    nodes: data.project.nodes,
                    edges: data.project.edges,
                    updatedAt: data.project.updatedAt,
                  },
                ];
          const activeEpId = data.project.activeEpisodeId || eps[0].id;
          const activeEp = eps.find((e) => e.id === activeEpId) ?? eps[0];
          set({
            projectId: data.project.id,
            projectName: data.project.name,
            projectDescription: data.project.description,
            projects: data.projects ?? get().projects,
            nodes: activeEp.nodes,
            edges: activeEp.edges,
            assets: data.project.assets,
            scenes: data.project.scenes ?? [],
            props: data.project.props ?? [],
            worldStateLedger: data.project.worldStateLedger ?? null,
            sceneBlocks: data.project.sceneBlocks ?? [],
            worldContext: data.project.worldContext ?? null,
            episodes: eps,
            activeEpisodeId: activeEp.id,
            seasonPlan: data.project.seasonPlan ?? null,
            selectedNodeId: activeEp.nodes[0]?.id ?? null,
            lastExportedMp4Url: null,
            past: [],
            future: [],
            isLoadingProject: false,
          });
          if (reset) {
            get().showToast("info", "已重置为预置《霓虹雨夜》示范短剧工作流");
          } else {
            // Immediately check for any running background DAG job or Harness run for this project!
            void get().checkAndAttachProjectTasks(data.project.id);
          }
        }
        void get().fetchProjectsAndTemplates();
        void get().fetchGlobalLibrary();
      } catch {
        set({ isLoadingProject: false });
        get().showToast("error", "加载项目失败，请检查本地服务");
      }
    },

    fetchProjectsAndTemplates: async () => {
      try {
        const res = await fetch("/api/projects?list=1");
        const data = (await res.json()) as {
          projects?: ProjectSummary[];
          templates?: WorkflowTemplateMeta[];
        };
        set({
          projects: data.projects ?? get().projects,
          templates: data.templates ?? get().templates,
        });
      } catch {
        // ignore
      }
    },

    createBlankProject: async (params) => {
      try {
        await get().saveProjectToServer();
        const res = await fetch("/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "create_blank",
            name: params.name,
            genre: params.genre,
            directorStyleId: params.directorStyleId,
            aspectRatio: params.aspectRatio ?? "9:16",
            globalCharacterIds: params.globalCharacterIds,
          }),
        });
        const data = (await res.json()) as {
          project?: DramaProject;
          projects?: ProjectSummary[];
          error?: string;
        };
        if (!res.ok || !data.project) {
          throw new Error(data.error ?? "新建空白项目失败");
        }
        const eps = data.project.episodes ?? [
          {
            id: "ep_01",
            code: "EP01",
            title: "第1集",
            nodes: data.project.nodes,
            edges: data.project.edges,
            updatedAt: data.project.updatedAt,
          },
        ];
        set({
          projectId: data.project.id,
          projectName: data.project.name,
          projectDescription: data.project.description,
          projects: data.projects ?? get().projects,
          nodes: data.project.nodes,
          edges: data.project.edges,
          assets: data.project.assets,
          scenes: data.project.scenes ?? [],
          worldContext: data.project.worldContext ?? null,
          episodes: eps,
          activeEpisodeId: data.project.activeEpisodeId ?? eps[0].id,
          selectedNodeId: data.project.nodes[0]?.id ?? null,
          lastExportedMp4Url: null,
          past: [],
          future: [],
          galleryOpen: false,
        });
        get().showToast("success", `已新建空白项目「${data.project.name}」`);
      } catch (err) {
        get().showToast("error", err instanceof Error ? err.message : "新建空白项目失败");
      }
    },

    produceProjectFromNovel: async (params) => {
      if (novelProductionAbortController) {
        try {
          novelProductionAbortController.abort("superseded");
        } catch {
          // ignore
        }
      }
      const controller = new AbortController();
      novelProductionAbortController = controller;
      const { signal } = controller;

      const targetDur = params.targetEpisodeDurationSec ?? 60;
      const initMsg = params.novelFile
        ? `① 正在上传长篇原著「${params.novelFile.name}」并启动服务端持久化一键成片任务（支持刷新/切换项目）…`
        : `① 正在启动服务端持久化一键成片任务（按每集 ${targetDur}s 自主规划，支持刷新/切换项目）…`;

      set({
        isProducingNovel: true,
        novelProductionStage: initMsg,
      });
      params.onStage?.(initMsg);
      appendLog("info", initMsg);

      try {
        let startRes: Response;
        if (params.novelFile) {
          const form = new FormData();
          form.append("file", params.novelFile);
          if (params.title) form.append("title", params.title);
          form.append("genre", params.genre);
          if (params.directorStyleId) {
            form.append("directorStyleId", params.directorStyleId);
          }
          form.append("targetEpisodeDurationSec", String(targetDur));
          if (params.episodeCount) {
            form.append("episodeCount", String(params.episodeCount));
          }
          if (params.shotsPerEpisode) {
            form.append("shotsPerEpisode", String(params.shotsPerEpisode));
          }
          form.append("aspectRatio", params.aspectRatio);
          form.append("enableLipSync", String(params.enableLipSync));
          form.append("enableUpscale", String(params.enableUpscale));
          form.append("autoProduceMp4", String(params.autoProduceMp4));
          if (params.globalCharacterIds?.length) {
            form.append(
              "globalCharacterIds",
              JSON.stringify(params.globalCharacterIds)
            );
          }
          form.append(
            "pipelineConfig",
            JSON.stringify(params.pipelineConfig ?? get().pipelineConfig)
          );
          form.append("settings", JSON.stringify(get().runtimeSettings));
          startRes = await fetch("/api/agent/one-click", {
            method: "POST",
            body: form,
            signal,
          });
        } else {
          startRes = await fetch("/api/agent/one-click", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal,
            body: JSON.stringify({
              title: params.title,
              novelText: params.novelText,
              genre: params.genre,
              directorStyleId: params.directorStyleId,
              targetEpisodeDurationSec: targetDur,
              episodeCount: params.episodeCount,
              shotsPerEpisode: params.shotsPerEpisode,
              aspectRatio: params.aspectRatio,
              enableLipSync: params.enableLipSync,
              enableUpscale: params.enableUpscale,
              autoProduceMp4: params.autoProduceMp4,
              globalCharacterIds: params.globalCharacterIds,
              pipelineConfig: params.pipelineConfig ?? get().pipelineConfig,
              settings: get().runtimeSettings,
            }),
          });
        }

        const startJson = (await startRes.json()) as {
          productionId?: string;
          production?: OneClickProductionRecord;
          error?: string;
        };
        if (!startRes.ok || !startJson.productionId || !startJson.production) {
          throw new Error(startJson.error ?? "启动一键成片任务失败");
        }

        rememberActiveProductionId(startJson.productionId);
        set({
          activeProduction: startJson.production,
          isProducingNovel: true,
          novelProductionStage: startJson.production.stageMessage,
        });
        params.onStage?.(startJson.production.stageMessage);

        // Poll durable server-side production until completion/cancellation (or user switches project)
        const finalProd = await get().attachOneClickProduction(
          startJson.productionId,
          {
            autoSwitchToCreatedProject: true,
            onStage: (stage) => {
              params.onStage?.(stage);
              appendLog("info", stage);
            },
          }
        );

        if (!finalProd) {
          // User switched away to another project — production continues durably on server
          if (signal.aborted) {
            throw new ProductionCancelledError();
          }
          throw new Error("任务已转入后台持续运行，切回对应项目即可继续实时查看进度");
        }

        if (finalProd.status === "cancelled" || signal.aborted) {
          throw new ProductionCancelledError();
        }
        if (finalProd.status === "failed") {
          throw new Error(finalProd.error || "一键成片执行失败");
        }

        const projRes = finalProd.projectId
          ? await fetch(
              `/api/projects?id=${encodeURIComponent(finalProd.projectId)}`,
              { cache: "no-store" }
            )
          : null;
        const projJson = projRes?.ok
          ? ((await projRes.json()) as { project?: DramaProject })
          : null;
        const finalProject: DramaProject = projJson?.project ?? {
          id: finalProd.projectId ?? get().projectId,
          name: finalProd.projectName,
          description: "",
          updatedAt: finalProd.updatedAt,
          nodes: get().nodes,
          edges: get().edges,
          assets: get().assets,
          scenes: get().scenes,
          worldContext: get().worldContext ?? undefined,
          episodes: get().episodes,
          activeEpisodeId: get().activeEpisodeId,
          seasonPlan: get().seasonPlan ?? undefined,
        };

        return {
          project: finalProject,
          mode: get().runtimeSettings.mode,
          seasonPlan: finalProject.seasonPlan,
          summary: finalProd.summary ?? {
            characterCount: finalProject.assets.length,
            sceneCount: finalProject.scenes?.length ?? 0,
            seasonCount: 1,
            episodeCount: finalProject.episodes?.length ?? 1,
            materializedEpisodes: finalProject.episodes?.length ?? 1,
            totalShots: 4,
            targetEpisodeDurationSec: targetDur,
            estimatedTotalDurationSec: targetDur,
            worldEra: finalProject.worldContext?.era ?? params.genre,
            atmosphere: finalProject.worldContext?.atmosphere ?? "",
            rationale: "后台持久化一键成片已完成",
          },
          exportedMp4Url: finalProd.exportedMp4Url,
        };
      } catch (err) {
        if (
          err instanceof ProductionCancelledError ||
          signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          throw new ProductionCancelledError();
        }
        throw err;
      } finally {
        if (novelProductionAbortController === controller) {
          novelProductionAbortController = null;
        }
      }
    },

    createProjectFromTemplate: async (templateId, customName) => {
      try {
        const res = await fetch("/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "create_from_template",
            templateId,
            name: customName,
          }),
        });
        const data = (await res.json()) as {
          project?: DramaProject;
          projects?: ProjectSummary[];
          error?: string;
        };
        if (!res.ok || !data.project) {
          throw new Error(data.error ?? "创建项目失败");
        }
        set({
          projectId: data.project.id,
          projectName: data.project.name,
          projectDescription: data.project.description,
          projects: data.projects ?? get().projects,
          nodes: data.project.nodes,
          edges: data.project.edges,
          assets: data.project.assets,
          scenes: data.project.scenes ?? [],
          worldContext: data.project.worldContext ?? null,
          episodes: data.project.episodes ?? [
            {
              id: "ep_01",
              code: "EP01",
              title: "第1集",
              nodes: data.project.nodes,
              edges: data.project.edges,
              updatedAt: data.project.updatedAt,
            },
          ],
          activeEpisodeId: data.project.activeEpisodeId ?? "ep_01",
          selectedNodeId: data.project.nodes[0]?.id ?? null,
          past: [],
          future: [],
          galleryOpen: false,
        });
        get().showToast("success", `已从模板克隆新项目「${data.project.name}」`);
      } catch (err) {
        get().showToast("error", err instanceof Error ? err.message : "克隆模板失败");
      }
    },

    cloneCurrentProject: async () => {
      try {
        await get().saveProjectToServer();
        const res = await fetch("/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "clone",
            sourceId: get().projectId,
          }),
        });
        const data = (await res.json()) as {
          project?: DramaProject;
          projects?: ProjectSummary[];
          error?: string;
        };
        if (!res.ok || !data.project) {
          throw new Error(data.error ?? "克隆失败");
        }
        set({
          projectId: data.project.id,
          projectName: data.project.name,
          projectDescription: data.project.description,
          projects: data.projects ?? get().projects,
          nodes: data.project.nodes,
          edges: data.project.edges,
          assets: data.project.assets,
          galleryOpen: false,
        });
        get().showToast("success", `已克隆项目「${data.project.name}」`);
      } catch (err) {
        get().showToast("error", err instanceof Error ? err.message : "克隆项目失败");
      }
    },

    renameCurrentProject: (newName) => {
      const trimmed = newName.trim();
      if (!trimmed) return;
      set((s) => ({
        projectName: trimmed,
        projects: s.projects.map((p) =>
          p.id === s.projectId ? { ...p, name: trimmed } : p
        ),
      }));
      scheduleAutoSave();
      get().showToast("success", `项目已重命名为「${trimmed}」`);
    },

    deleteProjectById: async (targetId) => {
      try {
        const res = await fetch(`/api/projects?id=${encodeURIComponent(targetId)}`, {
          method: "DELETE",
        });
        const data = (await res.json()) as {
          projects?: ProjectSummary[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error ?? "删除失败");
        }
        const remaining = data.projects ?? [];
        set({ projects: remaining });
        if (targetId === get().projectId && remaining[0]) {
          await get().loadInitialProject(false, remaining[0].id);
        }
        get().showToast("info", "已删除项目");
      } catch (err) {
        get().showToast("error", err instanceof Error ? err.message : "删除项目失败");
      }
    },

    saveProjectToServer: async () => {
      const s = get();
      if (!s.projectId || s.nodes.length === 0) return;
      const now = new Date().toISOString();
      const syncedEpisodes = s.episodes.map((ep) =>
        ep.id === s.activeEpisodeId
          ? { ...ep, nodes: s.nodes, edges: s.edges, updatedAt: now }
          : ep
      );
      const project: DramaProject = {
        id: s.projectId,
        name: s.projectName,
        description: s.projectDescription,
        updatedAt: now,
        nodes: s.nodes,
        edges: s.edges,
        assets: s.assets,
        scenes: s.scenes,
        props: s.props,
        worldStateLedger: s.worldStateLedger ?? undefined,
        sceneBlocks: s.sceneBlocks,
        worldContext: s.worldContext ?? undefined,
        episodes: syncedEpisodes,
        activeEpisodeId: s.activeEpisodeId,
        seasonPlan: s.seasonPlan ?? undefined,
        bookId: s.seasonPlan?.bookId,
      };
      try {
        await fetch("/api/projects", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ project }),
        });
      } catch {
        // Silent background autosave failure
      }
    },

    onNodesChange: (changes) => {
      set((state) => ({
        nodes: applyNodeChanges(changes, state.nodes) as WorkflowNode[],
      }));
      if (changes.some((c) => c.type === "position" && !c.dragging)) {
        scheduleAutoSave();
      }
    },

    onEdgesChange: (changes) => {
      set((state) => ({
        edges: applyEdgeChanges(changes, state.edges) as WorkflowEdge[],
      }));
      scheduleAutoSave();
    },

    onConnect: (connection) => {
      const { nodes, edges } = get();
      const src = nodes.find((n) => n.id === connection.source);
      const tgt = nodes.find((n) => n.id === connection.target);
      if (!src || !tgt) return;

      const check = canConnectPorts(
        src,
        connection.sourceHandle,
        tgt,
        connection.targetHandle
      );
      if (!check.valid) {
        get().showToast("error", check.reason ?? "端口不兼容");
        return;
      }

      if (wouldCreateCycle(nodes, edges, { source: src.id, target: tgt.id })) {
        get().showToast("error", "禁止成环：该连线会导致 DAG 死循环");
        return;
      }

      pushHistory();
      const newEdge: WorkflowEdge = {
        id: uid("edge"),
        source: src.id,
        sourceHandle: connection.sourceHandle,
        target: tgt.id,
        targetHandle: connection.targetHandle,
        data: { portType: check.portType },
      };

      const nextEdges = [...edges, newEdge];
      const nextNodes = propagateDirty(nodes, nextEdges, [tgt.id]);
      set({ edges: nextEdges, nodes: nextNodes });
      scheduleAutoSave();
    },

    selectNode: (nodeId) => {
      set({ selectedNodeId: nodeId, inspectorOpen: Boolean(nodeId) });
      activeCollabSession?.sendAwareness(null, nodeId);
    },
    setLeftTab: (tab) => set({ leftTab: tab }),
    setInspectorOpen: (open) => set({ inspectorOpen: open }),
    setInspectorTab: (tab) => set({ inspectorTab: tab }),
    openNodeLogs: (nodeId) => {
      set({ selectedNodeId: nodeId, inspectorOpen: true, inspectorTab: "logs" });
      activeCollabSession?.sendAwareness(null, nodeId);
    },
    setLogsDrawerOpen: (open) => set({ logsDrawerOpen: open }),
    clearRunLogs: () => set({ runLogs: [] }),
    clearNodeLogs: (nodeId) =>
      set((s) => ({
        nodes: s.nodes.map((n) =>
          n.id === nodeId ? { ...n, data: { ...n.data, logs: [] } } : n
        ),
      })),
    setTimelineOpen: (open) => set({ timelineOpen: open }),
    setSettingsOpen: (open) => set({ settingsOpen: open }),
    setGalleryOpen: (open) => set({ galleryOpen: open }),
    openGallery: (tab = "templates") =>
      set({ galleryOpen: true, galleryInitialTab: tab }),
    setLastExportedMp4Url: (url) => set({ lastExportedMp4Url: url }),
    setCostModalOpen: (open) => set({ costModalOpen: open }),
    setDeployModalOpen: (open) => set({ deployModalOpen: open }),
    setReviewModalOpen: (open) => set({ reviewModalOpen: open }),
    setSeasonMatrixOpen: (open) => set({ seasonMatrixOpen: open }),
    setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
    setJobsDrawerOpen: (open) => set({ jobsDrawerOpen: open }),
    setHarnessModalOpen: (open) => set({ harnessModalOpen: open }),
    setLibraryModalOpen: (open) => set({ libraryModalOpen: open }),
    setMonitorModalOpen: (open) => set({ monitorModalOpen: open }),
    openImageLightbox: (payload) => set({ imageLightbox: payload }),
    closeImageLightbox: () => set({ imageLightbox: null }),
    openLibrary: (tab = "characters") =>
      set({ libraryModalOpen: true, libraryInitialTab: tab }),
    closeAllModals: () =>
      set({
        settingsOpen: false,
        galleryOpen: false,
        costModalOpen: false,
        deployModalOpen: false,
        reviewModalOpen: false,
        seasonMatrixOpen: false,
        commandPaletteOpen: false,
        jobsDrawerOpen: false,
        harnessModalOpen: false,
        libraryModalOpen: false,
        monitorModalOpen: false,
        imageLightbox: null,
      }),

    fetchGlobalLibrary: async () => {
      try {
        const res = await fetch("/api/library");
        const data = (await res.json()) as { library?: GlobalAssetLibrary };
        if (data.library) {
          set({ globalLibrary: data.library });
        }
      } catch {
        // ignore
      }
    },

    promoteCharacterToGlobalLibrary: async (asset) => {
      try {
        const res = await fetch("/api/library", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "upsert_character",
            character: {
              name: asset.name,
              alias: asset.alias,
              role: asset.role,
              appearance: asset.appearance,
              outfit: asset.outfit,
              styleTags: asset.styleTags,
              loraName: asset.loraName,
              voiceId: asset.voiceId,
              accentColor: asset.accentColor,
              referenceImages: asset.referenceImages,
              tags: [asset.role.split("·")[0]?.trim() || "虚拟角色"],
              sourceProjectName: get().projectName,
            },
          }),
        });
        const data = (await res.json()) as {
          library?: GlobalAssetLibrary;
          error?: string;
        };
        if (!res.ok || !data.library) {
          throw new Error(data.error ?? "入库失败");
        }
        set({ globalLibrary: data.library });
        get().showToast(
          "success",
          `已将 @${asset.alias} 沉淀至跨项目全局角色资产库`
        );
      } catch (err) {
        get().showToast("error", err instanceof Error ? err.message : "入库失败");
      }
    },

    importGlobalCharacterToProject: async (card) => {
      const existing = get().assets.find((a) => a.alias === card.alias);
      const asset: CharacterAsset = {
        id: existing?.id ?? uid("asset"),
        name: card.name,
        alias: card.alias,
        role: card.role,
        appearance: card.appearance,
        outfit: card.outfit,
        styleTags: card.styleTags,
        loraName: card.loraName,
        voiceId: card.voiceId,
        accentColor: card.accentColor,
        referenceImages: card.referenceImages,
        syntheticOnly: true,
      };
      get().upsertAsset(asset);
      get().addCharacterNodeFromAsset(asset);
      try {
        const res = await fetch("/api/library", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "increment_usage",
            kind: "characters",
            id: card.id,
          }),
        });
        const data = (await res.json()) as { library?: GlobalAssetLibrary };
        if (data.library) set({ globalLibrary: data.library });
      } catch {
        // ignore
      }
      get().showToast(
        "success",
        `已从全局资产库导入 @${card.alias} 至当前项目圣经与画布`
      );
    },

    applyGlobalLoraToSelectedNode: async (lora, explicitNodeId) => {
      const { nodes, selectedNodeId } = get();
      const targetId = explicitNodeId ?? selectedNodeId;
      let target = nodes.find((n) => n.id === targetId);
      if (
        !target ||
        (target.type !== "character" &&
          target.type !== "t2i" &&
          target.type !== "i2v")
      ) {
        target =
          nodes.find((n) =>
            lora.baseModel === "wan22-14b" || lora.baseModel === "ltx-2"
              ? n.type === "i2v"
              : n.type === "t2i"
          ) ?? nodes.find((n) => n.type === "character");
      }

      if (!target) {
        get().showToast("error", "当前画布没有可挂载 LoRA 的角色/T2I/I2V 节点");
        return;
      }

      if (target.data.nodeType === "character") {
        const nextStyle = target.data.styleTags.includes(lora.triggerWords)
          ? target.data.styleTags
          : `${target.data.styleTags}, ${lora.triggerWords}`;
        get().updateNodeData(target.id, {
          loraName: lora.fileName,
          styleTags: nextStyle,
        });
      } else if (target.data.nodeType === "t2i") {
        const nextPrompt =
          lora.triggerWords && !target.data.prompt.includes(lora.triggerWords)
            ? `${target.data.prompt}，${lora.triggerWords}`
            : target.data.prompt;
        get().updateNodeData(target.id, {
          loraStrength: lora.recommendedStrength,
          prompt: nextPrompt,
        });
      } else if (target.data.nodeType === "i2v") {
        const nextPrompt =
          lora.triggerWords && !target.data.prompt.includes(lora.triggerWords)
            ? `${target.data.prompt}，${lora.triggerWords}`
            : target.data.prompt;
        const isLightning = /lightning/i.test(lora.fileName);
        get().updateNodeData(target.id, {
          prompt: nextPrompt,
          ...(isLightning ? { useLightningLora: true } : {}),
        });
      }

      try {
        const res = await fetch("/api/library", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "increment_usage",
            kind: "loras",
            id: lora.id,
          }),
        });
        const data = (await res.json()) as { library?: GlobalAssetLibrary };
        if (data.library) set({ globalLibrary: data.library });
      } catch {
        // ignore
      }
      get().selectNode(target.id);
      get().showToast(
        "success",
        `已将 LoRA「${lora.name}」挂载至节点「${target.data.label}」`
      );
    },

    applyGlobalCameraPresetToSelectedNode: async (preset, explicitNodeId) => {
      const { nodes, selectedNodeId } = get();
      const targetId = explicitNodeId ?? selectedNodeId;
      let target = nodes.find((n) => n.id === targetId);
      if (!target || (target.type !== "i2v" && target.type !== "t2i")) {
        target = nodes.find((n) => n.type === "i2v") ?? nodes.find((n) => n.type === "t2i");
      }

      if (!target) {
        const newId = get().addNode("i2v");
        target = get().nodes.find((n) => n.id === newId);
      }
      if (!target) return;

      if (target.data.nodeType === "i2v") {
        const basePrompt = target.data.prompt.replace(/，\[运镜配方:[^\]]+\]/g, "");
        get().updateNodeData(target.id, {
          cameraMove: preset.cameraMove,
          durationSec: preset.durationSec,
          useLightningLora: preset.useLightningLora,
          prompt: `${basePrompt}，[运镜配方:${preset.name}] ${preset.promptTemplate}`,
        });
      } else if (target.data.nodeType === "t2i") {
        const basePrompt = target.data.prompt.replace(/，\[景别光影:[^\]]+\]/g, "");
        get().updateNodeData(target.id, {
          prompt: `${basePrompt}，[景别光影:${preset.shotSize}] ${preset.lightingHint}，${preset.promptTemplate}`,
        });
      }

      try {
        const res = await fetch("/api/library", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "increment_usage",
            kind: "cameraPresets",
            id: preset.id,
          }),
        });
        const data = (await res.json()) as { library?: GlobalAssetLibrary };
        if (data.library) set({ globalLibrary: data.library });
      } catch {
        // ignore
      }
      get().selectNode(target.id);
      get().showToast(
        "success",
        `已套用运镜配方「${preset.name}」至节点「${target.data.label}」`
      );
    },
    syncProjectFromServer: async () => {
      const targetId = get().projectId;
      if (!targetId) return;
      try {
        const res = await fetch(`/api/projects?id=${encodeURIComponent(targetId)}`);
        const data = (await res.json()) as {
          project?: DramaProject;
          projects?: ProjectSummary[];
        };
        if (!data.project) return;
        const eps = data.project.episodes ?? [];
        const activeEp =
          eps.find((e) => e.id === data.project!.activeEpisodeId) ?? eps[0];
        set({
          projectName: data.project.name,
          projectDescription: data.project.description,
          projects: data.projects ?? get().projects,
          nodes: activeEp ? activeEp.nodes : data.project.nodes,
          edges: activeEp ? activeEp.edges : data.project.edges,
          assets: data.project.assets,
          scenes: data.project.scenes ?? [],
          worldContext: data.project.worldContext ?? null,
          episodes: eps,
          activeEpisodeId: activeEp?.id ?? data.project.activeEpisodeId ?? "ep_01",
          seasonPlan: data.project.seasonPlan ?? null,
        });
      } catch {
        // silent sync
      }
    },

    switchEpisode: (episodeId) => {
      const s = get();
      if (episodeId === s.activeEpisodeId) return;
      const now = new Date().toISOString();
      const updatedEpisodes = s.episodes.map((ep) =>
        ep.id === s.activeEpisodeId
          ? { ...ep, nodes: s.nodes, edges: s.edges, updatedAt: now }
          : ep
      );
      const nextEp = updatedEpisodes.find((ep) => ep.id === episodeId);
      if (!nextEp) {
        // Lazy-materialize planned episode from seasonPlan on demand!
        const outline = s.seasonPlan?.outlines.find((o) => o.id === episodeId);
        if (!outline) return;
        get().showToast("info", `正在按需生成 ${outline.code} 分镜工作流…`);
        void (async () => {
          try {
            await get().saveProjectToServer();
            const res = await fetch("/api/projects", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "materialize_episode",
                projectId: s.projectId,
                episodeId,
              }),
            });
            const data = (await res.json()) as {
              project?: DramaProject;
              error?: string;
            };
            if (!res.ok || !data.project) {
              throw new Error(data.error ?? "按需生成分集失败");
            }
            const eps = data.project.episodes ?? [];
            const active =
              eps.find((e) => e.id === data.project!.activeEpisodeId) ?? eps[0];
            set({
              episodes: eps,
              activeEpisodeId: active.id,
              seasonPlan: data.project.seasonPlan ?? s.seasonPlan,
              nodes: active.nodes,
              edges: active.edges,
              selectedNodeId: active.nodes[0]?.id ?? null,
              past: [],
              future: [],
            });
            get().showToast("success", `已展开并切换至 ${active.code} · ${active.title}`);
          } catch (err) {
            get().showToast(
              "error",
              err instanceof Error ? err.message : "切换分集失败"
            );
          }
        })();
        return;
      }
      set({
        episodes: updatedEpisodes,
        activeEpisodeId: nextEp.id,
        nodes: nextEp.nodes,
        edges: nextEp.edges,
        selectedNodeId: nextEp.nodes[0]?.id ?? null,
        past: [],
        future: [],
      });
      get().showToast(
        "info",
        `已切换至 ${nextEp.code} · ${nextEp.title}（共享全剧角色与场景圣经）`
      );
      scheduleAutoSave();
    },

    createEpisode: (title) => {
      const s = get();
      const now = new Date().toISOString();
      const syncedEpisodes = s.episodes.map((ep) =>
        ep.id === s.activeEpisodeId
          ? { ...ep, nodes: s.nodes, edges: s.edges, updatedAt: now }
          : ep
      );
      const nextNum = syncedEpisodes.length + 1;
      const code = `EP${String(nextNum).padStart(2, "0")}`;
      const epId = `ep_${String(nextNum).padStart(2, "0")}_${Date.now().toString(36).slice(-3)}`;

      // Seed new episode with shared character nodes + starter shot chain + timeline
      const charNodes: WorkflowNode[] = s.assets.slice(0, 2).map((a, idx) => ({
        id: uid("char"),
        type: "character",
        position: { x: 0, y: idx * 300 },
        data: {
          label: `角色圣经 · @${a.alias}`,
          nodeType: "character",
          status: "idle",
          progress: 0,
          assetId: a.id,
          alias: a.alias,
          name: a.name,
          role: a.role,
          appearance: a.appearance,
          outfit: a.outfit,
          styleTags: a.styleTags,
          loraName: a.loraName,
          voiceId: a.voiceId,
          accentColor: a.accentColor,
        },
      }));

      const primaryAlias = s.assets[0]?.alias ?? "林风";
      const primaryScene = s.scenes[0]?.alias;
      const t2iId = uid("t2i");
      const ttsId = uid("tts");
      const i2vId = uid("i2v");
      const tlId = uid("timeline");

      const starterNodes: WorkflowNode[] = [
        ...charNodes,
        {
          id: t2iId,
          type: "t2i",
          position: { x: 400, y: 0 },
          data: {
            label: `${code} S1 关键帧`,
            nodeType: "t2i",
            status: "idle",
            progress: 0,
            shotIndex: 1,
            prompt: `${primaryScene ? `#${primaryScene} ` : ""}@${primaryAlias} 新一集开场特写，电影级高张力构图`,
            negativePrompt: "lowres, blurry, extra limbs",
            model: "sandbox-flux",
            aspectRatio: "9:16",
            seed: Math.floor(100000 + Math.random() * 800000),
            steps: 24,
            loraStrength: 0.85,
          },
        },
        {
          id: ttsId,
          type: "tts",
          position: { x: 400, y: 320 },
          data: {
            label: `${code} S1 配音`,
            nodeType: "tts",
            status: "idle",
            progress: 0,
            shotIndex: 1,
            dialogue: "新的风暴已经逼近，这一集彻底揭晓幕后黑手。",
            speakerAlias: primaryAlias,
            emotion: "冷静",
            speed: 1.0,
            provider: "sandbox-wav",
          },
        },
        {
          id: i2vId,
          type: "i2v",
          position: { x: 820, y: 80 },
          data: {
            label: `${code} S1 视频`,
            nodeType: "i2v",
            status: "idle",
            progress: 0,
            shotIndex: 1,
            prompt: `@${primaryAlias} 抬头凝视远方，镜头平滑推进`,
            model: "sandbox-wan22",
            cameraMove: "推镜",
            durationSec: 4.0,
            fps: 24,
            seed: Math.floor(100000 + Math.random() * 800000),
            useLightningLora: true,
          },
        },
        {
          id: tlId,
          type: "timeline",
          position: { x: 1240, y: 80 },
          data: {
            label: `${code} 时间线合成器`,
            nodeType: "timeline",
            status: "idle",
            progress: 0,
            projectTitle: `${s.projectName}_${code}`,
            resolution: "1080x1920",
            fps: 24,
            includeSubtitles: true,
          },
        },
      ];

      const starterEdges: WorkflowEdge[] = [
        ...(charNodes[0]
          ? [
              {
                id: uid("edge"),
                source: charNodes[0].id,
                sourceHandle: "out_asset",
                target: t2iId,
                targetHandle: "in_asset",
                data: { portType: "asset" as const },
              },
            ]
          : []),
        {
          id: uid("edge"),
          source: t2iId,
          sourceHandle: "out_image",
          target: i2vId,
          targetHandle: "in_image",
          data: { portType: "image" },
        },
        {
          id: uid("edge"),
          source: ttsId,
          sourceHandle: "out_audio",
          target: i2vId,
          targetHandle: "in_audio",
          data: { portType: "audio" },
        },
        {
          id: uid("edge"),
          source: i2vId,
          sourceHandle: "out_video",
          target: tlId,
          targetHandle: "in_video",
          data: { portType: "video" },
        },
      ];

      const newEp: EpisodeData = {
        id: epId,
        code,
        title: title?.trim() || `第${nextNum}集`,
        nodes: autoLayoutGraph(starterNodes, starterEdges),
        edges: starterEdges,
        updatedAt: now,
      };

      set({
        episodes: [...syncedEpisodes, newEp],
        activeEpisodeId: epId,
        nodes: newEp.nodes,
        edges: newEp.edges,
        selectedNodeId: t2iId,
        past: [],
        future: [],
      });
      get().showToast("success", `已创建 ${code} 并自动继承全剧角色/场景圣经`);
      scheduleAutoSave();
    },

    upsertScene: (scene) => {
      pushHistory();
      const { scenes, nodes, edges } = get();
      const exists = scenes.some((x) => x.id === scene.id);
      const nextScenes = exists
        ? scenes.map((x) => (x.id === scene.id ? scene : x))
        : [...scenes, scene];

      const dirtySeeds: string[] = [];
      for (const n of nodes) {
        if (
          "prompt" in n.data &&
          typeof n.data.prompt === "string" &&
          n.data.prompt.includes(`#${scene.alias}`)
        ) {
          dirtySeeds.push(n.id);
        }
      }

      set({
        scenes: nextScenes,
        nodes:
          dirtySeeds.length > 0 ? propagateDirty(nodes, edges, dirtySeeds) : nodes,
      });
      scheduleAutoSave();
    },

    deleteScene: (sceneId) => {
      pushHistory();
      set((s) => ({ scenes: s.scenes.filter((x) => x.id !== sceneId) }));
      scheduleAutoSave();
    },

    upsertProp: (prop) => {
      pushHistory();
      const { props, nodes, edges } = get();
      const exists = props.some((x) => x.id === prop.id);
      const nextProps = exists
        ? props.map((x) => (x.id === prop.id ? prop : x))
        : [...props, prop];

      const dirtySeeds: string[] = [];
      for (const n of nodes) {
        const hasMention =
          "prompt" in n.data &&
          typeof n.data.prompt === "string" &&
          n.data.prompt.includes(`$${prop.alias}`);
        const hasAlias =
          n.data.nodeType === "t2i" &&
          Array.isArray((n.data as T2INodeData).propAliases) &&
          (n.data as T2INodeData).propAliases?.includes(prop.alias);
        if (hasMention || hasAlias) {
          dirtySeeds.push(n.id);
        }
      }

      set({
        props: nextProps,
        nodes:
          dirtySeeds.length > 0 ? propagateDirty(nodes, edges, dirtySeeds) : nodes,
      });
      scheduleAutoSave();
    },

    deleteProp: (propId) => {
      pushHistory();
      set((s) => ({ props: s.props.filter((x) => x.id !== propId) }));
      scheduleAutoSave();
    },

    appendSceneBlock: (payload) => {
      pushHistory();
      set((s) => {
        const knownIds = new Set(s.props.map((p) => p.id));
        const mergedProps = [
          ...s.props,
          ...payload.newProps.filter((np) => !knownIds.has(np.id)),
        ];
        const nextNodes = [...s.nodes, ...payload.newNodes].map((n) => {
          if (n.data.nodeType !== "script") return n;
          const sd = n.data as ScriptNodeData;
          const prevShots = sd.storyboardShots ?? sd.output?.shots ?? [];
          const nextShots = [...prevShots, ...payload.newShots];
          return {
            ...n,
            data: {
              ...sd,
              storyboardShots: nextShots,
              shotCount: nextShots.length,
              output: {
                ...(sd.output ?? {}),
                shots: nextShots,
              },
            },
          };
        });
        const nextEdges = [...s.edges, ...payload.newEdges];
        return {
          props: mergedProps,
          nodes: nextNodes,
          edges: nextEdges,
          worldStateLedger: payload.updatedLedger,
          sceneBlocks: [...s.sceneBlocks, payload.sceneBlock],
        };
      });
      scheduleAutoSave();
    },

    updateWorldContext: (patch) => {
      const s = get();
      const base: WorldContextBible = s.worldContext ?? {
        era: "现代都市",
        atmosphere: "电影质感、强烈戏剧张力",
        visualStyle: "电影级 8K 实拍质感",
        colorPalette: "冷暖对比色调",
        narrativeTone: "强反转、紧凑微短剧节奏",
        dialogueStyle: "短促凌厉、富有潜台词",
        soundscape: "细腻环境音与情绪配乐",
      };
      const nextContext: WorldContextBible = { ...base, ...patch };
      const dirtySeeds = s.nodes
        .filter((n) => n.type === "t2i" || n.type === "i2v")
        .map((n) => n.id);
      set({
        worldContext: nextContext,
        nodes:
          dirtySeeds.length > 0
            ? propagateDirty(s.nodes, s.edges, dirtySeeds)
            : s.nodes,
      });
      scheduleAutoSave();
    },

    applyDirectorStyle: (directorStyleId) => {
      const s = get();
      if (!directorStyleId) {
        if (!s.worldContext) return;
        const { directorStyleId: _id, directorStyleName: _name, ...rest } =
          s.worldContext;
        void _id;
        void _name;
        set({ worldContext: rest });
        get().showToast("info", "已取消导演风格定向，恢复自由自定义风格");
        scheduleAutoSave();
        return;
      }

      const director = getDirectorPreset(directorStyleId);
      if (!director) return;

      pushHistory();
      const nextContext = mergeWorldContextWithDirector(s.worldContext, director);

      // Update script storyboard shots + timeline transition style + mark downstream generation nodes dirty
      const dirtySeeds: string[] = [];
      const updatedNodes = s.nodes.map((n) => {
        if (n.data.nodeType === "script") {
          const sd = n.data as ScriptNodeData;
          const nextShots = sd.storyboardShots?.map((sh) => ({
            ...sh,
            cameraAngle: director.cameraAngle,
            lensSpec: director.lensSpec,
            lightingSpec: director.lightingSpec,
            transitionToNext: director.preferredTransition,
            motionPrompt: sh.motionPrompt?.includes(director.englishName)
              ? sh.motionPrompt
              : `${sh.motionPrompt ? `${sh.motionPrompt}；` : ""}${director.wanMotionPrompt}`,
          }));
          dirtySeeds.push(n.id);
          return {
            ...n,
            data: {
              ...sd,
              ...(nextShots ? { storyboardShots: nextShots } : {}),
            },
          };
        }
        if (n.data.nodeType === "timeline") {
          return {
            ...n,
            data: {
              ...n.data,
              transitionStyle: director.preferredTransition,
            },
          };
        }
        if (n.type === "t2i" || n.type === "i2v") {
          dirtySeeds.push(n.id);
        }
        return n;
      });

      set({
        worldContext: nextContext,
        nodes:
          dirtySeeds.length > 0
            ? propagateDirty(updatedNodes, s.edges, dirtySeeds)
            : updatedNodes,
      });
      get().showToast(
        "success",
        `已切换导演风格定向：${director.name}（${director.lane}），已同步世界观圣经、分镜镜头光影与转场`
      );
      scheduleAutoSave();
    },

    setNodeReview: (nodeId, status, commentText) => {
      const author = get().collabSelfName || "导演";
      set((s) => ({
        nodes: s.nodes.map((n) => {
          if (n.id !== nodeId) return n;
          const prevComments = n.data.reviewComments ?? [];
          const nextComments = commentText
            ? [
                ...prevComments,
                {
                  id: uid("cmt"),
                  author,
                  text: commentText,
                  createdAt: new Date().toISOString(),
                },
              ]
            : prevComments;
          return {
            ...n,
            data: {
              ...n.data,
              reviewStatus: status,
              reviewComments: nextComments,
            } as WorkflowNodeData,
          };
        }),
      }));
      get().showToast(
        status === "approved" ? "success" : "info",
        status === "approved"
          ? "已标记为「✓ 过审」"
          : commentText
            ? "已记录审片批注"
            : "已标记为「✕ 待修改」"
      );
      scheduleAutoSave();
    },

    rejectAndRerollNode: async (nodeId, reason, applyPromptPatch = false) => {
      const { nodes, edges } = get();
      const cleanReason = reason?.trim();
      get().setNodeReview(
        nodeId,
        "rejected",
        cleanReason || "导演打回：自动换 Seed 重抽"
      );

      // Locate underlying I2V/T2I node if reviewing a QC/LipSync/Upscale node
      const target = nodes.find((n) => n.id === nodeId);
      let seedNode = target;
      if (target && target.type !== "i2v" && target.type !== "t2i") {
        const up = edges
          .filter((e) => e.target === target.id)
          .map((e) => nodes.find((x) => x.id === e.source))
          .find((x) => x?.type === "i2v" || x?.type === "t2i");
        if (up) seedNode = up;
      }

      if (
        seedNode &&
        (seedNode.data.nodeType === "i2v" || seedNode.data.nodeType === "t2i")
      ) {
        const nextSeed = Math.floor(100000 + Math.random() * 899999);
        const patch: Partial<WorkflowNodeData> = { seed: nextSeed };
        if (applyPromptPatch && cleanReason) {
          const basePrompt = seedNode.data.prompt.replace(
            /；导演审片修改：[^；\n]*/g,
            ""
          );
          (patch as { prompt?: string }).prompt =
            `${basePrompt}；导演审片修改：${cleanReason}`;
        }
        get().updateNodeData(seedNode.id, patch);

        // If seedNode is I2V and comment-to-prompt is enabled, also patch its upstream T2I keyframe
        if (
          applyPromptPatch &&
          cleanReason &&
          seedNode.data.nodeType === "i2v"
        ) {
          const upstreamT2i = edges
            .filter((e) => e.target === seedNode!.id)
            .map((e) => nodes.find((x) => x.id === e.source))
            .find((x) => x?.data.nodeType === "t2i");
          if (upstreamT2i && upstreamT2i.data.nodeType === "t2i") {
            const baseT2i = upstreamT2i.data.prompt.replace(
              /；导演审片修改：[^；\n]*/g,
              ""
            );
            get().updateNodeData(upstreamT2i.id, {
              seed: Math.floor(100000 + Math.random() * 899999),
              prompt: `${baseT2i}；导演审片修改：${cleanReason}`,
            });
          }
        }
      }
      await get().runWorkflow("upTo", nodeId, true);
    },

    reconnectJob: async (jobId, opts) => {
      const { activeJobId, isRunning, projectId: expectedProjectId } = get();
      if (isRunning && activeJobId === jobId) return;
      if (activeJobAbortController) {
        try {
          activeJobAbortController.abort();
        } catch {
          // ignore
        }
      }
      const controller = new AbortController();
      activeJobAbortController = controller;

      // Fetch snapshot metadata first so the live monitor banner shows totalNodes / progress right away
      let metaJob: WorkflowJobRecord | null = get().activeJobRecord;
      try {
        const metaRes = await fetch(
          `/api/workflow/jobs/${encodeURIComponent(jobId)}`,
          { cache: "no-store", signal: controller.signal }
        );
        if (metaRes.ok) {
          const mj = (await metaRes.json()) as { job?: WorkflowJobRecord };
          if (mj.job) metaJob = mj.job;
        }
      } catch {
        // continue with stream
      }

      if (controller.signal.aborted || get().projectId !== expectedProjectId) return;

      set({
        isRunning: true,
        activeJobId: jobId,
        activeJobRecord: metaJob,
      });
      appendLog(
        "info",
        `已自动连接后台任务 ${jobId}（${metaJob?.status === "running" ? "实时同步进度中" : "回放持久化结果"}）`,
        { stage: "run" }
      );
      if (!opts?.silent && metaJob?.status === "running") {
        get().showToast("info", `已续接后台运行中的任务 ${jobId}，正在实时同步进度`);
      }

      const completedSet = new Set<string>();
      const failedSet = new Set<string>();

      const applyReconnectedEvent = (ev: ExecutionSSEEvent) => {
        if (get().projectId !== expectedProjectId) return;
        const resolveNodeMeta = (nodeId?: string) => {
          if (!nodeId) return {};
          const found = get().nodes.find((n) => n.id === nodeId);
          return {
            nodeId,
            nodeLabel: ev.nodeLabel ?? found?.data.label ?? nodeId,
            nodeType: ev.nodeType ?? found?.type,
          };
        };

        if (ev.type === "run:start" && ev.message) {
          appendLog("info", ev.message, { stage: "run" });
        } else if (ev.type === "level:start" && ev.message) {
          appendLog("debug", ev.message, { stage: "dag" });
        } else if (ev.type === "node:queued" && ev.nodeId) {
          const meta = resolveNodeMeta(ev.nodeId);
          set((s) => ({
            activeJobRecord: s.activeJobRecord
              ? {
                  ...s.activeJobRecord,
                  status: "running",
                  activeNodeId: ev.nodeId,
                  activeNodeLabel: meta.nodeLabel,
                  currentProgress: 8,
                }
              : s.activeJobRecord,
            nodes: s.nodes.map((n) =>
              n.id === ev.nodeId
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      status: "queued",
                      progress: 8,
                      error: undefined,
                    },
                  }
                : n
            ),
            edges: s.edges.map((e) =>
              e.target === ev.nodeId ? { ...e, animated: true } : e
            ),
          }));
        } else if (ev.type === "node:log" && ev.nodeId && ev.log) {
          const logEntry = ev.log;
          const meta = resolveNodeMeta(ev.nodeId);
          set((s) => ({
            nodes: s.nodes.map((n) => {
              if (n.id !== ev.nodeId) return n;
              const prev = Array.isArray(n.data.logs) ? n.data.logs : [];
              if (prev.some((x) => x.id === logEntry.id)) return n;
              return {
                ...n,
                data: {
                  ...n.data,
                  logs: [...prev.slice(-39), logEntry],
                },
              };
            }),
          }));
          if (!get().runLogs.some((x) => x.timestamp === logEntry.timestamp && x.text === logEntry.message)) {
            appendLog(logEntry.level, logEntry.message, {
              ...meta,
              stage: logEntry.stage,
              detail: logEntry.detail,
              timestamp: logEntry.timestamp,
            });
          }
        } else if (ev.type === "node:progress" && ev.nodeId) {
          const meta = resolveNodeMeta(ev.nodeId);
          const stepInfo = ev.stepProgress
            ? `Step ${ev.stepProgress.current}/${ev.stepProgress.max}`
            : undefined;
          set((s) => ({
            activeJobRecord: s.activeJobRecord
              ? {
                  ...s.activeJobRecord,
                  status: "running",
                  activeNodeId: ev.nodeId,
                  activeNodeLabel: meta.nodeLabel,
                  currentProgress: ev.progress ?? 50,
                  stepInfo,
                }
              : s.activeJobRecord,
            nodes: s.nodes.map((n) =>
              n.id === ev.nodeId
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      status: "running",
                      progress: ev.progress ?? 50,
                      stepInfo,
                    },
                  }
                : n
            ),
            edges: s.edges.map((e) =>
              e.target === ev.nodeId ? { ...e, animated: true } : e
            ),
          }));
        } else if (ev.type === "node:patched" && ev.nodeId && ev.patch) {
          set((s) => ({
            nodes: s.nodes.map((n) =>
              n.id === ev.nodeId
                ? {
                    ...n,
                    data: { ...n.data, ...ev.patch } as WorkflowNodeData,
                  }
                : n
            ),
          }));
        } else if (ev.type === "node:retry" && ev.nodeId) {
          appendLog("warn", ev.message ?? "触发自动重试", {
            ...resolveNodeMeta(ev.nodeId),
            stage: "retry",
          });
        } else if (ev.type === "node:succeeded" || ev.type === "node:cached") {
          if (ev.nodeId) {
            completedSet.add(ev.nodeId);
            const finishedNodeId = ev.nodeId;
            set((s) => ({
              activeJobRecord: s.activeJobRecord
                ? {
                    ...s.activeJobRecord,
                    completedNodes: Math.max(
                      s.activeJobRecord.completedNodes ?? 0,
                      completedSet.size
                    ),
                  }
                : s.activeJobRecord,
              assets: syncCharacterPortraitToVault(
                s.nodes,
                s.assets,
                finishedNodeId,
                ev.output?.imageUrl
              ),
              nodes: s.nodes.map((n) =>
                n.id === finishedNodeId
                  ? {
                      ...n,
                      data: {
                        ...n.data,
                        status: ev.type === "node:cached" ? "cached" : "succeeded",
                        progress: 100,
                        stepInfo: undefined,
                        contentHash: ev.contentHash,
                        output: ev.output,
                        error: undefined,
                      },
                    }
                  : n
              ),
              edges: s.edges.map((e) =>
                e.target === finishedNodeId ? { ...e, animated: false } : e
              ),
            }));
          }
        } else if (ev.type === "node:failed" && ev.nodeId) {
          failedSet.add(ev.nodeId);
          appendLog("error", `节点失败：${ev.error ?? "未知错误"}`, {
            ...resolveNodeMeta(ev.nodeId),
            stage: "error",
            detail: { error: ev.error, hint: ev.errorHint, stack: ev.errorStack },
          });
          set((s) => ({
            activeJobRecord: s.activeJobRecord
              ? {
                  ...s.activeJobRecord,
                  failedNodes: Math.max(
                    s.activeJobRecord.failedNodes ?? 0,
                    failedSet.size
                  ),
                }
              : s.activeJobRecord,
            nodes: s.nodes.map((n) =>
              n.id === ev.nodeId
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      status: "failed",
                      progress: 0,
                      stepInfo: undefined,
                      error: ev.error,
                    },
                  }
                : n
            ),
            edges: s.edges.map((e) =>
              e.target === ev.nodeId ? { ...e, animated: false } : e
            ),
          }));
        } else if (ev.type === "run:complete" && ev.stats) {
          set({
            lastRunStats: ev.stats,
            activeJobRecord: null,
          });
          appendLog(
            ev.stats.failed > 0 ? "warn" : "success",
            `后台任务完成：新算 ${ev.stats.executed} / 缓存 ${ev.stats.cached} / 失败 ${ev.stats.failed}`,
            { stage: "run", detail: ev.stats as unknown as Record<string, unknown> }
          );
          get().showToast("success", `后台任务 ${jobId} 已同步完成`);
        } else if (ev.type === "run:error") {
          appendLog("error", ev.error ?? "任务中断", { stage: "run" });
          set({ activeJobRecord: null });
          get().showToast("error", ev.error ?? `任务 ${jobId} 执行出错`);
        }
      };

      try {
        const res = await fetch(
          `/api/workflow/jobs/${encodeURIComponent(jobId)}?stream=1`,
          { signal: controller.signal, cache: "no-store" }
        );
        if (!res.ok || !res.body) {
          throw new Error(`任务重连失败 (${res.status})`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          for (const frame of frames) {
            const line = frame.trim();
            if (!line.startsWith("data:")) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;
            applyReconnectedEvent(JSON.parse(jsonStr) as ExecutionSSEEvent);
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          get().showToast(
            "error",
            err instanceof Error ? err.message : "重连任务失败"
          );
        }
      } finally {
        if (activeJobAbortController === controller) {
          activeJobAbortController = null;
          set((s) => ({
            isRunning: false,
            activeJobId: null,
            activeJobRecord: null,
            edges: s.edges.map((e) => ({ ...e, animated: false })),
          }));
          if (get().projectId === expectedProjectId) {
            void get().saveProjectToServer();
          }
        }
      }
    },

    connectCollabRoom: (roomId) => {
      if (typeof window === "undefined") return;
      if (activeCollabSession) {
        activeCollabSession.destroy();
        activeCollabSession = null;
      }
      const session = createYjsCollabSession({
        roomId,
        onRemoteGraph: (remoteNodes, remoteEdges) => {
          set({ nodes: remoteNodes, edges: remoteEdges });
        },
        onPeersChange: (peers) => set({ collabPeers: peers }),
        onConnectedChange: (connected) => set({ collabConnected: connected }),
      });
      activeCollabSession = session;
      set({
        collabClientId: session.clientId,
        collabSelfName: session.name,
        collabSelfColor: session.color,
      });
    },

    disconnectCollabRoom: () => {
      if (activeCollabSession) {
        activeCollabSession.destroy();
        activeCollabSession = null;
      }
      set({ collabConnected: false, collabPeers: [] });
    },

    broadcastCursor: (cursor) => {
      activeCollabSession?.sendAwareness(cursor, get().selectedNodeId);
    },

    reorderTimelineClips: (fromIndex, toIndex) => {
      const clips = get().getTimelineClips();
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= clips.length ||
        toIndex >= clips.length ||
        fromIndex === toIndex
      ) {
        return;
      }
      const reordered = [...clips];
      const [moved] = reordered.splice(fromIndex, 1);
      reordered.splice(toIndex, 0, moved);

      const { nodes, edges } = get();
      const indexByNodeId = new Map<string, number>();
      reordered.forEach((c, idx) => {
        // Map back to the underlying I2V node if clip comes from QC
        const src = nodes.find((n) => n.id === c.nodeId);
        if (src?.type === "i2v") {
          indexByNodeId.set(src.id, idx + 1);
        } else if (src) {
          const upI2V = edges
            .filter((e) => e.target === src.id)
            .map((e) => nodes.find((n) => n.id === e.source))
            .find((n) => n?.type === "i2v");
          if (upI2V) indexByNodeId.set(upI2V.id, idx + 1);
        }
      });

      pushHistory();
      set({
        nodes: nodes.map((n) => {
          const nextShotIdx = indexByNodeId.get(n.id);
          if (nextShotIdx === undefined || n.data.nodeType !== "i2v") return n;
          return {
            ...n,
            data: { ...n.data, shotIndex: nextShotIdx },
          };
        }),
      });
      scheduleAutoSave();
    },

    updateNodeData: (nodeId, patch) => {
      const { nodes, edges, assets } = get();
      pushHistory();
      const updatedNodes = nodes.map((n) => {
        if (n.id !== nodeId) return n;
        return {
          ...n,
          data: {
            ...n.data,
            ...patch,
          } as WorkflowNodeData,
        };
      });

      // Keep Asset Vault in sync if editing a character node & propagate dirty to @mentioned nodes
      const targetNode = updatedNodes.find((n) => n.id === nodeId);
      let nextAssets = assets;
      const dirtySeeds = [nodeId];

      if (targetNode && targetNode.data.nodeType === "character") {
        const cd = targetNode.data as CharacterNodeData;
        const syncedAsset: CharacterAsset = {
          id: cd.assetId,
          alias: cd.alias,
          name: cd.name,
          role: cd.role,
          appearance: cd.appearance,
          outfit: cd.outfit,
          styleTags: cd.styleTags,
          loraName: cd.loraName,
          voiceId: cd.voiceId,
          accentColor: cd.accentColor,
          referenceImages: cd.output?.imageUrl ? [cd.output.imageUrl] : [],
          syntheticOnly: true,
        };
        const exists = assets.some((a) => a.id === syncedAsset.id);
        nextAssets = exists
          ? assets.map((a) => (a.id === syncedAsset.id ? syncedAsset : a))
          : [...assets, syncedAsset];

        // Also mark nodes referencing @alias as dirty!
        for (const n of updatedNodes) {
          if (
            "prompt" in n.data &&
            typeof n.data.prompt === "string" &&
            n.data.prompt.includes(`@${cd.alias}`)
          ) {
            dirtySeeds.push(n.id);
          }
        }
      }

      const dirtyNodes = propagateDirty(updatedNodes, edges, dirtySeeds);
      set({ nodes: dirtyNodes, assets: nextAssets });
      scheduleAutoSave();
    },

    addNode: (nodeType, position) => {
      pushHistory();
      const { nodes } = get();
      const id = uid(nodeType);
      const count = nodes.filter((n) => n.type === nodeType).length + 1;
      const pos = position ?? {
        x: 240 + (nodes.length % 4) * 90,
        y: 160 + (nodes.length % 5) * 80,
      };
      const newNode: WorkflowNode = {
        id,
        type: nodeType,
        position: pos,
        data: createDefaultNodeData(nodeType, count),
      };
      set({
        nodes: [...nodes, newNode],
        selectedNodeId: id,
        inspectorOpen: true,
      });
      scheduleAutoSave();
      return id;
    },

    deleteNode: (nodeId) => {
      pushHistory();
      set((state) => ({
        nodes: state.nodes.filter((n) => n.id !== nodeId),
        edges: state.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
        selectedNodeId:
          state.selectedNodeId === nodeId ? null : state.selectedNodeId,
      }));
      scheduleAutoSave();
    },

    forkBranchNode: (nodeId, opts) => {
      const { nodes, edges } = get();
      const sourceNode = nodes.find((n) => n.id === nodeId);
      if (!sourceNode || (sourceNode.type !== "t2i" && sourceNode.type !== "i2v")) {
        get().showToast("error", "仅关键帧 (T2I) 与视频 (I2V) 节点支持分支对比抽卡");
        return null;
      }

      pushHistory();
      const groupId = sourceNode.data.branchGroupId ?? uid("branch");
      const existingInGroup = nodes.filter(
        (n) => n.data.branchGroupId === groupId
      ).length;
      const letter = String.fromCharCode(65 + Math.max(1, existingInGroup));
      const newId = uid(`${sourceNode.type}_br`);

      const updatedNodes = nodes.map((n) =>
        n.id === sourceNode.id
          ? {
              ...n,
              data: {
                ...n.data,
                branchGroupId: groupId,
                branchLabel: n.data.branchLabel ?? "分支 A · 原版",
                isWinner: n.data.isWinner ?? true,
              } as WorkflowNodeData,
            }
          : n
      );

      const clonedData = structuredClone(sourceNode.data) as T2INodeData | I2VNodeData;
      clonedData.label = `${sourceNode.data.label.replace(/\s*·\s*分支.*/, "")} · 分支${letter}`;
      clonedData.status = "dirty";
      clonedData.progress = 0;
      clonedData.output = undefined;
      clonedData.contentHash = undefined;
      clonedData.seed = Math.floor(100000 + Math.random() * 899999);
      clonedData.branchGroupId = groupId;
      clonedData.branchLabel = opts?.branchLabel ?? `分支 ${letter} · 对比抽卡`;
      clonedData.isWinner = false;
      if (opts?.promptSuffix) {
        clonedData.prompt = `${clonedData.prompt}，${opts.promptSuffix}`;
      }
      if (opts?.cameraMove && clonedData.nodeType === "i2v") {
        clonedData.cameraMove = opts.cameraMove;
      }

      const branchNode: WorkflowNode = {
        id: newId,
        type: sourceNode.type,
        position: {
          x: sourceNode.position.x,
          y: sourceNode.position.y + 340,
        },
        data: clonedData,
      };

      // Clone all incoming edges so the branch shares identical upstream assets/frames
      const incoming = edges.filter((e) => e.target === sourceNode.id);
      const clonedEdges: WorkflowEdge[] = incoming.map((e) => ({
        ...e,
        id: uid("edge"),
        target: newId,
      }));

      set({
        nodes: [...updatedNodes, branchNode],
        edges: [...edges, ...clonedEdges],
        selectedNodeId: newId,
      });
      get().showToast("success", `已创建非破坏性分支「${clonedData.branchLabel}」`);
      scheduleAutoSave();
      return newId;
    },

    selectBranchWinner: (nodeId) => {
      const { nodes, edges } = get();
      const winner = nodes.find((n) => n.id === nodeId);
      const groupId = winner?.data.branchGroupId;
      if (!winner || !groupId) return;

      pushHistory();
      const siblingIds = new Set(
        nodes
          .filter((n) => n.data.branchGroupId === groupId)
          .map((n) => n.id)
      );

      // Re-wire downstream edges from previous winner to new winner
      const nextEdges = edges.map((e) => {
        if (siblingIds.has(e.source) && e.source !== nodeId) {
          return { ...e, source: nodeId };
        }
        return e;
      });

      const nextNodes = nodes.map((n) => {
        if (n.data.branchGroupId !== groupId) return n;
        return {
          ...n,
          data: {
            ...n.data,
            isWinner: n.id === nodeId,
          } as WorkflowNodeData,
        };
      });

      const downstreamMarked = propagateDirty(
        nextNodes,
        nextEdges,
        nextEdges.filter((e) => e.source === nodeId).map((e) => e.target)
      );

      set({ nodes: downstreamMarked, edges: nextEdges });
      get().showToast("success", `已切换胜出分支：${winner.data.label}（下游连线已自动重定向）`);
      scheduleAutoSave();
    },

    expandIteratorShots: (iteratorNodeId) => {
      const { nodes, edges } = get();
      const iterNode = nodes.find((n) => n.id === iteratorNodeId);
      if (!iterNode) return;

      // Look for shots from iterator output or upstream script node
      const scriptEdge = edges.find((e) => e.target === iteratorNodeId);
      const scriptNode = scriptEdge
        ? nodes.find((n) => n.id === scriptEdge.source)
        : nodes.find((n) => n.type === "script");

      const scriptData =
        scriptNode?.data.nodeType === "script"
          ? (scriptNode.data as ScriptNodeData)
          : undefined;
      const shots =
        iterNode.data.output?.shots ??
        (scriptData?.storyboardShots && scriptData.storyboardShots.length > 0
          ? scriptData.storyboardShots
          : undefined) ??
        scriptNode?.data.output?.shots ??
        [];
      if (shots.length === 0) {
        get().showToast("info", "请先运行上游「剧本大纲」节点生成分镜数组，再执行扇出展开");
        return;
      }

      pushHistory();
      const timelineNode = nodes.find((n) => n.type === "timeline");
      const charNodes = nodes.filter((n) => n.type === "character");
      const newNodes: WorkflowNode[] = [];
      const newEdges: WorkflowEdge[] = [];

      const baseIndex =
        nodes
          .filter((n) => n.type === "i2v")
          .reduce((m, n) => Math.max(m, (n.data as I2VNodeData).shotIndex || 0), 0);

      let lipSyncCount = 0;

      shots.forEach((shot, i) => {
        const idx = baseIndex + i + 1;
        const t2iId = uid(`t2i_s${idx}`);
        const ttsId = uid(`tts_s${idx}`);
        const i2vId = uid(`i2v_s${idx}`);
        const clampedDuration = Math.min(
          15,
          Math.max(5, Number(shot.estimatedDurationSec) || 8)
        );
        const detailedPrompt = [
          shot.sceneAlias && !shot.visualPrompt.includes(`#${shot.sceneAlias}`)
            ? `#${shot.sceneAlias}`
            : "",
          shot.visualPrompt,
          shot.sceneSetting && !shot.visualPrompt.includes(shot.sceneSetting)
            ? `场景：${shot.sceneSetting}`
            : "",
          shot.characterAction && !shot.visualPrompt.includes(shot.characterAction)
            ? `动作：${shot.characterAction}`
            : "",
        ]
          .filter(Boolean)
          .join("，");

        const t2iNode: WorkflowNode = {
          id: t2iId,
          type: "t2i",
          position: { x: 460, y: idx * 340 },
          data: {
            label: `S${idx} 关键帧 · ${shot.title}`,
            nodeType: "t2i",
            status: "dirty",
            progress: 0,
            shotIndex: idx,
            prompt: detailedPrompt,
            negativePrompt: "lowres, blurry, extra fingers",
            model: "sandbox-flux",
            aspectRatio: "9:16",
            seed: 300000 + idx * 17,
            steps: 24,
            loraStrength: 0.85,
          },
        };

        const ttsNode: WorkflowNode = {
          id: ttsId,
          type: "tts",
          position: { x: 460, y: idx * 340 + 180 },
          data: {
            label: `S${idx} 配音 · ${shot.characterAliases[0] ?? "旁白"}`,
            nodeType: "tts",
            status: "dirty",
            progress: 0,
            shotIndex: idx,
            dialogue: shot.dialogue,
            speakerAlias: shot.characterAliases[0] ?? "旁白",
            emotion: shot.emotion,
            speed: 1.0,
            provider: "sandbox-wav",
          },
        };

        const i2vNode: WorkflowNode = {
          id: i2vId,
          type: "i2v",
          position: { x: 860, y: idx * 340 },
          data: {
            label: `S${idx} 视频 (${clampedDuration}s) · ${shot.cameraMove}`,
            nodeType: "i2v",
            status: "dirty",
            progress: 0,
            shotIndex: idx,
            prompt: `${detailedPrompt}，${shot.cameraMove}`,
            model: "sandbox-wan22",
            cameraMove: shot.cameraMove,
            durationSec: clampedDuration,
            fps: 24,
            seed: 900000 + idx * 29,
            useLightningLora: true,
          },
        };

        newNodes.push(t2iNode, ttsNode, i2vNode);
        newEdges.push(
          {
            id: uid("edge"),
            source: iteratorNodeId,
            sourceHandle: "out_text",
            target: t2iId,
            targetHandle: "in_text",
            data: { portType: "text" },
          },
          {
            id: uid("edge"),
            source: t2iId,
            sourceHandle: "out_image",
            target: i2vId,
            targetHandle: "in_image",
            data: { portType: "image" },
          },
          {
            id: uid("edge"),
            source: ttsId,
            sourceHandle: "out_audio",
            target: i2vId,
            targetHandle: "in_audio",
            data: { portType: "audio" },
          }
        );

        // Auto-link referenced character nodes
        for (const alias of shot.characterAliases) {
          const matchedChar = charNodes.find(
            (cn) => (cn.data as CharacterNodeData).alias === alias
          );
          if (matchedChar) {
            newEdges.push({
              id: uid("edge"),
              source: matchedChar.id,
              sourceHandle: "out_asset",
              target: t2iId,
              targetHandle: "in_asset",
              data: { portType: "asset" },
            });
          }
        }

        const wantsLipSync =
          shot.needsLipSync !== false && Boolean(shot.dialogue?.trim());
        let finalVideoSourceId = i2vId;

        if (wantsLipSync) {
          const lipId = uid(`lipsync_s${idx}`);
          lipSyncCount += 1;
          const lipNode: WorkflowNode = {
            id: lipId,
            type: "lipsync",
            position: { x: 1220, y: idx * 340 },
            data: {
              label: `S${idx} 口型同步 · ${shot.characterAliases[0] ?? "角色"}`,
              nodeType: "lipsync",
              status: "dirty",
              progress: 0,
              model: "comfy-latentsync",
              syncStrength: 1.5,
              enhanceFace: true,
            },
          };
          newNodes.push(lipNode);
          newEdges.push(
            {
              id: uid("edge"),
              source: i2vId,
              sourceHandle: "out_video",
              target: lipId,
              targetHandle: "in_video",
              data: { portType: "video" },
            },
            {
              id: uid("edge"),
              source: ttsId,
              sourceHandle: "out_audio",
              target: lipId,
              targetHandle: "in_audio",
              data: { portType: "audio" },
            }
          );
          finalVideoSourceId = lipId;
        }

        if (timelineNode) {
          newEdges.push({
            id: uid("edge"),
            source: finalVideoSourceId,
            sourceHandle: "out_video",
            target: timelineNode.id,
            targetHandle: "in_video",
            data: { portType: "video" },
          });
        }
      });

      const mergedNodes = [...nodes, ...newNodes];
      const mergedEdges = [...edges, ...newEdges];
      set({
        nodes: autoLayoutGraph(mergedNodes, mergedEdges),
        edges: mergedEdges,
      });
      get().showToast(
        "success",
        `Iterator 已扇出展开 ${shots.length} 组 5–15s 分镜链路（含 ${lipSyncCount} 个口型同步节点）`
      );
      scheduleAutoSave();
    },

    syncStoryboardToCanvas: (scriptNodeId) => {
      const { nodes, edges } = get();
      const scriptNode = nodes.find(
        (n) => n.id === scriptNodeId && n.data.nodeType === "script"
      );
      if (!scriptNode) return;
      const sd = scriptNode.data as ScriptNodeData;

      const baseShots: ShotSpec[] =
        sd.storyboardShots && sd.storyboardShots.length > 0
          ? [...sd.storyboardShots]
          : sd.output?.shots && sd.output.shots.length > 0
            ? [...sd.output.shots]
            : [];

      // Merge any existing canvas shots (e.g. legacy 12-shot episodes whose script had fewer shots)
      const coveredIndices = new Set(baseShots.map((s) => s.shotIndex));
      const extraCanvasShots: ShotSpec[] = nodes
        .filter((n) => n.data.nodeType === "i2v")
        .sort(
          (a, b) =>
            ((a.data as I2VNodeData).shotIndex || 0) -
            ((b.data as I2VNodeData).shotIndex || 0)
        )
        .filter((n, idx) => {
          const shotIdx = (n.data as I2VNodeData).shotIndex || idx + 1;
          return !coveredIndices.has(shotIdx);
        })
        .map((i2vN, idx) => {
          const i2vD = i2vN.data as I2VNodeData;
          const shotIdx = i2vD.shotIndex || baseShots.length + idx + 1;
          const t2iD = nodes.find(
            (n) =>
              n.data.nodeType === "t2i" &&
              (n.data as T2INodeData).shotIndex === shotIdx
          )?.data as T2INodeData | undefined;
          const ttsD = nodes.find(
            (n) =>
              n.data.nodeType === "tts" &&
              (n.data as TTSNodeData).shotIndex === shotIdx
          )?.data as TTSNodeData | undefined;
          const dialogue = ttsD?.dialogue ?? "";
          const speaker = ttsD?.speakerAlias ? [ttsD.speakerAlias] : [];
          return {
            id: `shot_${shotIdx}`,
            shotIndex: shotIdx,
            title:
              t2iD?.label.replace(/^S\d+\s*关键帧\s*[·・]?\s*/, "") ||
              `分镜 ${shotIdx}`,
            shotSize: "近景" as const,
            cameraMove: i2vD.cameraMove || "推镜",
            visualPrompt: t2iD?.prompt || i2vD.prompt,
            sceneSetting: "",
            characterAction: "",
            soundDesign: "环境音与清晰人声对白",
            cameraNotes: "自然焦点跟拍，保留说话时口型清晰可见",
            transitionToNext: "fade",
            needsLipSync: Boolean(dialogue.trim()),
            dialogue,
            characterAliases: speaker,
            emotion: ttsD?.emotion || "冷静",
            estimatedDurationSec: Math.min(
              15,
              Math.max(5, Number(i2vD.durationSec) || 8)
            ),
          };
        });

      const sourceShots: ShotSpec[] = [...baseShots, ...extraCanvasShots].sort(
        (a, b) => a.shotIndex - b.shotIndex
      );

      if (sourceShots.length === 0) {
        get().showToast(
          "info",
          "请先运行「剧本大纲」节点生成 5–15s 详细分镜表，再同步到画布"
        );
        return;
      }

      pushHistory();

      const normalizedShots: ShotSpec[] = sourceShots.map((s, idx) => {
        const dur = Math.min(15, Math.max(5, Number(s.estimatedDurationSec) || 8));
        const shotSize = s.shotSize || "近景";
        const cameraMove = s.cameraMove || "推镜";
        const emotion = s.emotion || "冷静";
        const speaker = s.characterAliases[0] ?? "";
        const charAsset = get().assets.find(
          (a) => a.alias === speaker || a.name === speaker
        );
        const charAnchor =
          charAsset?.personalityAnchors?.slice(0, 48) ||
          charAsset?.personality?.slice(0, 40) ||
          "神态自然克制、眼神聚焦有戏";
        const t1 = Number((dur * 0.28).toFixed(1));
        const t2 = Number((dur * 0.82).toFixed(1));

        const cameraAngle =
          s.cameraAngle?.trim() ||
          (shotSize === "特写"
            ? "平视微仰特写，正面略偏15度强化眼神与微表情张力"
            : shotSize === "全景"
              ? "平视略低机位三分构图，交代纵深空间与人物站位关系"
              : "平视过肩近景（OTS）三分构图，焦点锁定主体面部与口型");
        const lensSpec =
          s.lensSpec?.trim() ||
          (shotSize === "特写"
            ? "ARRI Alexa 85mm T1.4 人像特写定焦，极浅景深锐利锁眼"
            : shotSize === "全景"
              ? "ARRI Alexa 35mm T1.8 宽银幕电影定焦，自然纵深景深"
              : "ARRI Alexa 50mm T1.5 电影定焦浅景深，清晰突出眼眸与唇部动态");
        const lightingSpec =
          s.lightingSpec?.trim() ||
          "伦勃朗实用侧逆光勾勒发丝与肩线轮廓，正面柔和补光保皮肤真实毛孔与眼瞳高光，低饱和写实电影调色";
        const microExpression =
          s.microExpression?.trim() ||
          (emotion === "愤怒"
            ? `眉头紧蹙竖起川字纹，咬肌绷紧、眼神凌厉逼视，吐字克制有力；性格锚点（${charAnchor}）`
            : emotion === "惊愕"
              ? `瞳孔瞬间微缩、双唇微张吸气、肩线轻颤，视线迅速转警觉；性格锚点（${charAnchor}）`
              : emotion === "低语" || emotion === "暧昧张力"
                ? `眼睑微敛目光锁住对方，嘴角微扬带克制锋芒，呼吸平稳深沉；性格锚点（${charAnchor}）`
                : `神态沉静笃定、眨眼克制、眼神锐利专注，下颌微收；性格锚点（${charAnchor}）`);
        const characterAction =
          s.characterAction?.trim() ||
          `0-${t1}s：${speaker ? `@${speaker}` : "主角"}稳步入画定住重心；${t1}-${t2}s：保持正面清晰朝向执行单一核心动作并自然说出本镜台词；${t2}-${dur}s：尾音落定眼神定格承接下镜`;
        const motionPrompt =
          s.motionPrompt?.trim() ||
          `以初始写实静帧起幅，${speaker ? `@${speaker}` : "主角"}执行单一连贯微表演（${microExpression.slice(0, 42)}），嘴唇随台词自然清晰开合，镜头平稳温和${cameraMove}，发丝衣料与实用光影保持24fps电影物理连续性`;

        return {
          ...s,
          id: s.id || `shot_${idx + 1}`,
          shotIndex: s.shotIndex || idx + 1,
          cameraAngle,
          lensSpec,
          lightingSpec,
          microExpression,
          characterAction,
          motionPrompt,
          estimatedDurationSec: dur,
          needsLipSync:
            s.needsLipSync !== undefined
              ? s.needsLipSync
              : Boolean(s.dialogue?.trim()),
        };
      });

      let nextNodes: WorkflowNode[] = nodes.map((n) =>
        n.id === scriptNodeId
          ? {
              ...n,
              data: {
                ...(n.data as ScriptNodeData),
                shotCount: normalizedShots.length,
                storyboardShots: normalizedShots,
              },
            }
          : n
      );
      let nextEdges: WorkflowEdge[] = [...edges];

      const timelineNode = nextNodes.find((n) => n.type === "timeline");
      const charNodes = nextNodes.filter((n) => n.type === "character");
      const dirtySeeds: string[] = [];
      let updatedShotCount = 0;
      let addedLipSyncCount = 0;

      for (const shot of normalizedShots) {
        const idx = shot.shotIndex;
        const durationSec = shot.estimatedDurationSec;
        const speaker = shot.characterAliases[0] ?? "旁白";
        const detailedPrompt = [
          shot.sceneAlias && !shot.visualPrompt.includes(`#${shot.sceneAlias}`)
            ? `#${shot.sceneAlias}`
            : "",
          shot.visualPrompt,
          shot.cameraAngle && !shot.visualPrompt.includes(shot.cameraAngle)
            ? `机位构图：${shot.cameraAngle}`
            : "",
          shot.lensSpec && !shot.visualPrompt.includes(shot.lensSpec)
            ? `镜头焦段：${shot.lensSpec}`
            : "",
          shot.lightingSpec && !shot.visualPrompt.includes(shot.lightingSpec)
            ? `物理光影：${shot.lightingSpec}`
            : "",
          shot.microExpression && !shot.visualPrompt.includes(shot.microExpression)
            ? `微表情与性格：${shot.microExpression}`
            : "",
          shot.sceneSetting && !shot.visualPrompt.includes(shot.sceneSetting)
            ? `场景：${shot.sceneSetting}`
            : "",
          shot.characterAction &&
          !shot.visualPrompt.includes(shot.characterAction)
            ? `分时动作：${shot.characterAction}`
            : "",
        ]
          .filter(Boolean)
          .join("；");

        // 1. Sync or create T2I node
        let t2iNode = nextNodes.find(
          (n) =>
            n.data.nodeType === "t2i" &&
            (n.data as T2INodeData).shotIndex === idx
        );
        if (t2iNode) {
          const t2iId = t2iNode.id;
          nextNodes = nextNodes.map((n) =>
            n.id === t2iId
              ? {
                  ...n,
                  data: {
                    ...(n.data as T2INodeData),
                    label: `S${idx} 关键帧 · ${shot.title}`,
                    prompt: detailedPrompt,
                    status: "dirty",
                  },
                }
              : n
          );
          dirtySeeds.push(t2iId);
        } else {
          const t2iId = uid(`t2i_s${idx}`);
          t2iNode = {
            id: t2iId,
            type: "t2i",
            position: { x: 460, y: idx * 360 },
            data: {
              label: `S${idx} 关键帧 · ${shot.title}`,
              nodeType: "t2i",
              status: "dirty",
              progress: 0,
              shotIndex: idx,
              prompt: detailedPrompt,
              negativePrompt: "lowres, blurry, extra fingers, deformed face",
              model: "sandbox-flux",
              aspectRatio: "9:16",
              seed: 310000 + idx * 17,
              steps: 24,
              loraStrength: 0.85,
            },
          };
          nextNodes.push(t2iNode);
          dirtySeeds.push(t2iId);

          for (const alias of shot.characterAliases) {
            const matchedChar = charNodes.find(
              (cn) => (cn.data as CharacterNodeData).alias === alias
            );
            if (matchedChar) {
              nextEdges.push({
                id: uid("edge"),
                source: matchedChar.id,
                sourceHandle: "out_asset",
                target: t2iId,
                targetHandle: "in_asset",
                data: { portType: "asset" },
              });
            }
          }
        }

        // 2. Sync or create TTS node
        let ttsNode = nextNodes.find(
          (n) =>
            n.data.nodeType === "tts" &&
            (n.data as TTSNodeData).shotIndex === idx
        );
        if (ttsNode) {
          const ttsId = ttsNode.id;
          nextNodes = nextNodes.map((n) =>
            n.id === ttsId
              ? {
                  ...n,
                  data: {
                    ...(n.data as TTSNodeData),
                    label: `S${idx} 配音 · ${speaker}`,
                    dialogue: shot.dialogue,
                    speakerAlias: speaker,
                    emotion: shot.emotion,
                    status: "dirty",
                  },
                }
              : n
          );
          dirtySeeds.push(ttsId);
        } else {
          const ttsId = uid(`tts_s${idx}`);
          ttsNode = {
            id: ttsId,
            type: "tts",
            position: { x: 460, y: idx * 360 + 180 },
            data: {
              label: `S${idx} 配音 · ${speaker}`,
              nodeType: "tts",
              status: "dirty",
              progress: 0,
              shotIndex: idx,
              dialogue: shot.dialogue,
              speakerAlias: speaker,
              emotion: shot.emotion,
              speed: 1.0,
              provider: "sandbox-wav",
            },
          };
          nextNodes.push(ttsNode);
          dirtySeeds.push(ttsId);
        }

        // 3. Sync or create I2V node
        let i2vNode = nextNodes.find(
          (n) =>
            n.data.nodeType === "i2v" &&
            (n.data as I2VNodeData).shotIndex === idx
        );
        const i2vPrompt = shot.motionPrompt
          ? `${detailedPrompt}；Wan2.2动态运镜：${shot.motionPrompt}`
          : `${detailedPrompt}，${shot.cameraMove}`;
        if (i2vNode) {
          const i2vId = i2vNode.id;
          nextNodes = nextNodes.map((n) =>
            n.id === i2vId
              ? {
                  ...n,
                  data: {
                    ...(n.data as I2VNodeData),
                    label: `S${idx} 视频 (${durationSec}s) · ${shot.cameraMove}`,
                    prompt: i2vPrompt,
                    cameraMove: shot.cameraMove,
                    durationSec,
                    status: "dirty",
                  },
                }
              : n
          );
          dirtySeeds.push(i2vId);
        } else {
          const i2vId = uid(`i2v_s${idx}`);
          i2vNode = {
            id: i2vId,
            type: "i2v",
            position: { x: 860, y: idx * 360 },
            data: {
              label: `S${idx} 视频 (${durationSec}s) · ${shot.cameraMove}`,
              nodeType: "i2v",
              status: "dirty",
              progress: 0,
              shotIndex: idx,
              prompt: i2vPrompt,
              model: "sandbox-wan22",
              cameraMove: shot.cameraMove,
              durationSec,
              fps: 24,
              seed: 910000 + idx * 29,
              useLightningLora: true,
            },
          };
          nextNodes.push(i2vNode);
          dirtySeeds.push(i2vId);
        }

        // Ensure T2I -> I2V and TTS -> I2V edges exist
        if (
          !nextEdges.some(
            (e) => e.source === t2iNode!.id && e.target === i2vNode!.id
          )
        ) {
          nextEdges.push({
            id: uid("edge"),
            source: t2iNode.id,
            sourceHandle: "out_image",
            target: i2vNode.id,
            targetHandle: "in_image",
            data: { portType: "image" },
          });
        }
        if (
          !nextEdges.some(
            (e) => e.source === ttsNode!.id && e.target === i2vNode!.id
          )
        ) {
          nextEdges.push({
            id: uid("edge"),
            source: ttsNode.id,
            sourceHandle: "out_audio",
            target: i2vNode.id,
            targetHandle: "in_audio",
            data: { portType: "audio" },
          });
        }

        // 4. Ensure LipSync node exists on EVERY speaking shot
        const wantsLipSync =
          shot.needsLipSync !== false && Boolean(shot.dialogue?.trim());
        const existingLipEdge = nextEdges.find(
          (e) =>
            e.source === i2vNode!.id &&
            nextNodes.some((n) => n.id === e.target && n.type === "lipsync")
        );

        if (wantsLipSync) {
          if (!existingLipEdge) {
            const lipId = uid(`lipsync_s${idx}`);
            const lipNode: WorkflowNode = {
              id: lipId,
              type: "lipsync",
              position: { x: 1220, y: idx * 360 },
              data: {
                label: `S${idx} 口型同步 · ${speaker}`,
                nodeType: "lipsync",
                status: "dirty",
                progress: 0,
                model: "comfy-latentsync",
                syncStrength: 1.5,
                enhanceFace: true,
              } as LipSyncNodeData,
            };
            nextNodes.push(lipNode);
            addedLipSyncCount += 1;
            dirtySeeds.push(lipId);

            // Rewire existing outgoing video edges from i2vNode to come from lipId instead
            let rewiredAny = false;
            nextEdges = nextEdges.map((e) => {
              if (
                e.source === i2vNode!.id &&
                (e.sourceHandle === "out_video" ||
                  e.data?.portType === "video")
              ) {
                rewiredAny = true;
                return {
                  ...e,
                  source: lipId,
                  sourceHandle: "out_video",
                };
              }
              return e;
            });

            // Wire i2v -> lipsync and tts -> lipsync
            nextEdges.push(
              {
                id: uid("edge"),
                source: i2vNode.id,
                sourceHandle: "out_video",
                target: lipId,
                targetHandle: "in_video",
                data: { portType: "video" },
              },
              {
                id: uid("edge"),
                source: ttsNode.id,
                sourceHandle: "out_audio",
                target: lipId,
                targetHandle: "in_audio",
                data: { portType: "audio" },
              }
            );

            if (!rewiredAny && timelineNode) {
              nextEdges.push({
                id: uid("edge"),
                source: lipId,
                sourceHandle: "out_video",
                target: timelineNode.id,
                targetHandle: "in_video",
                data: { portType: "video" },
              });
            }
          } else {
            const lipId = existingLipEdge.target;
            if (
              !nextEdges.some(
                (e) => e.source === ttsNode!.id && e.target === lipId
              )
            ) {
              nextEdges.push({
                id: uid("edge"),
                source: ttsNode.id,
                sourceHandle: "out_audio",
                target: lipId,
                targetHandle: "in_audio",
                data: { portType: "audio" },
              });
            }
            dirtySeeds.push(lipId);
          }
        } else if (
          timelineNode &&
          !nextEdges.some(
            (e) =>
              e.source === i2vNode!.id &&
              (e.sourceHandle === "out_video" || e.data?.portType === "video")
          )
        ) {
          nextEdges.push({
            id: uid("edge"),
            source: i2vNode.id,
            sourceHandle: "out_video",
            target: timelineNode.id,
            targetHandle: "in_video",
            data: { portType: "video" },
          });
        }

        updatedShotCount += 1;
      }

      const dirtyNodes =
        dirtySeeds.length > 0
          ? propagateDirty(nextNodes, nextEdges, dirtySeeds)
          : nextNodes;

      set({
        nodes: autoLayoutGraph(dirtyNodes, nextEdges),
        edges: nextEdges,
      });

      const totalSec = normalizedShots.reduce(
        (sum, s) => sum + s.estimatedDurationSec,
        0
      );
      get().showToast(
        "success",
        `已同步 ${updatedShotCount} 组 5–15s 详细分镜（总时长 ${totalSec}s）${
          addedLipSyncCount > 0 ? `，并补齐 ${addedLipSyncCount} 个口型同步节点` : "，口型同步节点已全覆盖"
        }`
      );
      scheduleAutoSave();
    },

    rescanProjectCast: async () => {
      const { projectId } = get();
      if (!projectId) return 0;
      try {
        const res = await fetch("/api/agent/rescan-cast", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId, maxCharacters: 12 }),
        });
        const data = (await res.json()) as {
          addedCharacters?: CharacterAsset[];
          assets?: CharacterAsset[];
          totalCharacters?: number;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error ?? "重扫原著角色失败");
        }
        const added = data.addedCharacters ?? [];
        if (data.assets) {
          set({ assets: data.assets });
        }
        if (added.length > 0) {
          const names = added.map((c) => `@${c.alias}`).join("、");
          get().showToast(
            "success",
            `已重扫原著并补全 ${added.length} 位角色：${names}（当前共 ${data.totalCharacters ?? added.length} 位）`
          );
        } else {
          get().showToast(
            "info",
            `重扫完成，当前角色圣经已覆盖原著主要角色（共 ${data.totalCharacters ?? get().assets.length} 位）`
          );
        }
        return added.length;
      } catch (err) {
        get().showToast(
          "error",
          err instanceof Error ? err.message : "重扫原著角色失败"
        );
        return 0;
      }
    },

    upsertAsset: (asset) => {
      pushHistory();
      const { assets, nodes, edges } = get();
      const exists = assets.some((a) => a.id === asset.id);
      const nextAssets = exists
        ? assets.map((a) => (a.id === asset.id ? asset : a))
        : [...assets, asset];

      // Sync corresponding character node & mark @mentioned nodes dirty
      const dirtySeeds: string[] = [];
      const syncedNodes = nodes.map((n) => {
        if (n.data.nodeType === "character" && n.data.assetId === asset.id) {
          dirtySeeds.push(n.id);
          return {
            ...n,
            data: {
              ...n.data,
              label: `角色圣经 · @${asset.alias}`,
              alias: asset.alias,
              name: asset.name,
              role: asset.role,
              personality: asset.personality,
              personalityAnchors: asset.personalityAnchors,
              signatureProps: asset.signatureProps,
              appearance: asset.appearance,
              outfit: asset.outfit,
              styleTags: asset.styleTags,
              loraName: asset.loraName,
              voiceId: asset.voiceId,
              accentColor: asset.accentColor,
            },
          };
        }
        if (
          "prompt" in n.data &&
          typeof n.data.prompt === "string" &&
          n.data.prompt.includes(`@${asset.alias}`)
        ) {
          dirtySeeds.push(n.id);
        }
        return n;
      });

      set({
        assets: nextAssets,
        nodes:
          dirtySeeds.length > 0
            ? propagateDirty(syncedNodes, edges, dirtySeeds)
            : syncedNodes,
      });
      scheduleAutoSave();
    },

    deleteAsset: (assetId) => {
      pushHistory();
      set((s) => ({ assets: s.assets.filter((a) => a.id !== assetId) }));
      scheduleAutoSave();
    },

    addCharacterNodeFromAsset: (asset) => {
      pushHistory();
      const { nodes } = get();
      const existing = nodes.find(
        (n) => n.data.nodeType === "character" && n.data.assetId === asset.id
      );
      if (existing) {
        set({ selectedNodeId: existing.id });
        get().showToast("info", `画布上已存在 @${asset.alias} 角色节点，已为你选中`);
        return;
      }
      const id = uid("char");
      const node: WorkflowNode = {
        id,
        type: "character",
        position: { x: 60, y: 120 + nodes.filter((n) => n.type === "character").length * 290 },
        data: {
          label: `角色圣经 · @${asset.alias}`,
          nodeType: "character",
          status: "idle",
          progress: 0,
          assetId: asset.id,
          alias: asset.alias,
          name: asset.name,
          role: asset.role,
          personality: asset.personality,
          personalityAnchors: asset.personalityAnchors,
          signatureProps: asset.signatureProps,
          appearance: asset.appearance,
          outfit: asset.outfit,
          styleTags: asset.styleTags,
          loraName: asset.loraName,
          voiceId: asset.voiceId,
          accentColor: asset.accentColor,
        },
      };
      set({ nodes: [...nodes, node], selectedNodeId: id });
      scheduleAutoSave();
    },

    autoLayout: () => {
      pushHistory();
      const { nodes, edges } = get();
      set({ nodes: autoLayoutGraph(nodes, edges) });
      scheduleAutoSave();
    },

    undo: () => {
      const { past, future, nodes, edges, assets } = get();
      if (past.length === 0) return;
      const previous = past[past.length - 1];
      set({
        nodes: previous.nodes,
        edges: previous.edges,
        assets: previous.assets,
        past: past.slice(0, -1),
        future: [{ nodes, edges, assets }, ...future.slice(0, 24)],
      });
      scheduleAutoSave();
    },

    redo: () => {
      const { past, future, nodes, edges, assets } = get();
      if (future.length === 0) return;
      const next = future[0];
      set({
        nodes: next.nodes,
        edges: next.edges,
        assets: next.assets,
        past: [...past, { nodes, edges, assets }],
        future: future.slice(1),
      });
      scheduleAutoSave();
    },

    updateRuntimeSettings: (settings) => {
      if (typeof window !== "undefined") {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
      }
      set({ runtimeSettings: settings });
      get().showToast(
        "success",
        `已切换至 ${settings.mode === "sandbox" ? "Sandbox 零门槛沙盒" : "Live 真实模型"} 模式`
      );
    },

    importWorkflowJson: (jsonText) => {
      try {
        const parsed = JSON.parse(jsonText) as Partial<DramaProject>;
        if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
          throw new Error("无效的工作流 JSON：缺少 nodes 或 edges 数组");
        }
        pushHistory();
        set({
          projectName: parsed.name ?? get().projectName,
          nodes: parsed.nodes,
          edges: parsed.edges,
          assets: Array.isArray(parsed.assets) ? parsed.assets : get().assets,
          selectedNodeId: parsed.nodes[0]?.id ?? null,
        });
        get().showToast("success", `成功导入工作流（${parsed.nodes.length} 节点）`);
        scheduleAutoSave();
      } catch (err) {
        get().showToast(
          "error",
          err instanceof Error ? err.message : "JSON 解析失败"
        );
      }
    },

    applyAgentActions: (actions) => {
      for (const action of actions) {
        if (action.type === "create_character") {
          const asset: CharacterAsset = {
            ...action.payload,
            id: uid("asset"),
            referenceImages: [],
            syntheticOnly: true,
          };
          get().upsertAsset(asset);
          get().addCharacterNodeFromAsset(asset);
        } else if (action.type === "fork_shot_branch") {
          get().forkBranchNode(action.payload.targetNodeId, {
            branchLabel: action.payload.branchLabel,
            promptSuffix: action.payload.promptSuffix,
            cameraMove: action.payload.cameraMove,
          });
        } else if (action.type === "patch_node") {
          get().updateNodeData(
            action.payload.nodeId,
            action.payload.patch as Partial<WorkflowNodeData>
          );
        } else if (action.type === "replace_story_pipeline") {
          pushHistory();
          const { projectName, genre, storyInput, characters, shots } = action.payload;
          const nextAssets: CharacterAsset[] = characters.map((c) => ({
            ...c,
            id: uid("asset"),
            referenceImages: [],
            syntheticOnly: true,
          }));

          const nextNodes: WorkflowNode[] = [];
          const nextEdges: WorkflowEdge[] = [];

          const charNodeIds = new Map<string, string>();
          nextAssets.forEach((a, idx) => {
            const cid = uid("char");
            charNodeIds.set(a.alias, cid);
            nextNodes.push({
              id: cid,
              type: "character",
              position: { x: 0, y: idx * 300 },
              data: {
                label: `角色圣经 · @${a.alias}`,
                nodeType: "character",
                status: "dirty",
                progress: 0,
                assetId: a.id,
                alias: a.alias,
                name: a.name,
                role: a.role,
                appearance: a.appearance,
                outfit: a.outfit,
                styleTags: a.styleTags,
                loraName: a.loraName,
                voiceId: a.voiceId,
                accentColor: a.accentColor,
              },
            });
          });

          const scriptId = uid("script");
          const iterId = uid("iter");
          const timelineId = uid("timeline");

          const normalizedShots: ShotSpec[] = shots.map((shot, i) => ({
            ...shot,
            id: shot.id || `shot_${i + 1}`,
            shotIndex: shot.shotIndex || i + 1,
            estimatedDurationSec: Math.min(
              15,
              Math.max(5, Number(shot.estimatedDurationSec) || 8)
            ),
            needsLipSync:
              shot.needsLipSync !== undefined
                ? shot.needsLipSync
                : Boolean(shot.dialogue?.trim()),
          }));

          nextNodes.push(
            {
              id: scriptId,
              type: "script",
              position: { x: 0, y: nextAssets.length * 300 },
              data: {
                label: `${projectName} · 剧本`,
                nodeType: "script",
                status: "dirty",
                progress: 0,
                genre,
                storyInput,
                shotCount: normalizedShots.length,
                storyboardShots: normalizedShots,
              },
            },
            {
              id: iterId,
              type: "iterator",
              position: { x: 360, y: nextAssets.length * 300 },
              data: {
                label: "分镜扇出器 (Iterator)",
                nodeType: "iterator",
                status: "dirty",
                progress: 0,
                mode: "fan_out",
                expandedShotIds: normalizedShots.map((s) => s.id),
              },
            },
            {
              id: timelineId,
              type: "timeline",
              position: { x: 1560, y: 360 },
              data: {
                label: "成片时间线合成器",
                nodeType: "timeline",
                status: "dirty",
                progress: 0,
                projectTitle: projectName,
                resolution: "1080x1920",
                fps: 24,
                includeSubtitles: true,
              },
            }
          );

          nextEdges.push({
            id: uid("edge"),
            source: scriptId,
            sourceHandle: "out_shots",
            target: iterId,
            targetHandle: "in_shots",
            data: { portType: "shot_array" },
          });

          normalizedShots.forEach((shot, i) => {
            const idx = i + 1;
            const t2iId = uid(`t2i_s${idx}`);
            const ttsId = uid(`tts_s${idx}`);
            const i2vId = uid(`i2v_s${idx}`);
            const durationSec = shot.estimatedDurationSec;

            nextNodes.push(
              {
                id: t2iId,
                type: "t2i",
                position: { x: 420, y: i * 420 },
                data: {
                  label: `S${idx} 关键帧 · ${shot.title}`,
                  nodeType: "t2i",
                  status: "dirty",
                  progress: 0,
                  shotIndex: idx,
                  prompt: shot.visualPrompt,
                  negativePrompt: "lowres, blurry, extra limbs",
                  model: "sandbox-flux",
                  aspectRatio: "9:16",
                  seed: 410000 + idx * 31,
                  steps: 24,
                  loraStrength: 0.85,
                },
              },
              {
                id: ttsId,
                type: "tts",
                position: { x: 420, y: i * 420 + 210 },
                data: {
                  label: `S${idx} 配音 · ${shot.characterAliases[0] ?? "旁白"}`,
                  nodeType: "tts",
                  status: "dirty",
                  progress: 0,
                  shotIndex: idx,
                  dialogue: shot.dialogue,
                  speakerAlias: shot.characterAliases[0] ?? "旁白",
                  emotion: shot.emotion,
                  speed: 1.0,
                  provider: "sandbox-wav",
                },
              },
              {
                id: i2vId,
                type: "i2v",
                position: { x: 840, y: i * 420 },
                data: {
                  label: `S${idx} 视频 (${durationSec}s) · ${shot.cameraMove}`,
                  nodeType: "i2v",
                  status: "dirty",
                  progress: 0,
                  shotIndex: idx,
                  prompt: `${shot.visualPrompt}，${shot.cameraMove}`,
                  model: "sandbox-wan22",
                  cameraMove: shot.cameraMove,
                  durationSec,
                  fps: 24,
                  seed: 720000 + idx * 19,
                  useLightningLora: true,
                },
              }
            );

            nextEdges.push(
              {
                id: uid("edge"),
                source: t2iId,
                sourceHandle: "out_image",
                target: i2vId,
                targetHandle: "in_image",
                data: { portType: "image" },
              },
              {
                id: uid("edge"),
                source: ttsId,
                sourceHandle: "out_audio",
                target: i2vId,
                targetHandle: "in_audio",
                data: { portType: "audio" },
              }
            );

            for (const alias of shot.characterAliases) {
              const cid = charNodeIds.get(alias);
              if (cid) {
                nextEdges.push({
                  id: uid("edge"),
                  source: cid,
                  sourceHandle: "out_asset",
                  target: t2iId,
                  targetHandle: "in_asset",
                  data: { portType: "asset" },
                });
              }
            }

            let finalVideoId = i2vId;
            if (shot.needsLipSync !== false && Boolean(shot.dialogue?.trim())) {
              const lipId = uid(`lipsync_s${idx}`);
              nextNodes.push({
                id: lipId,
                type: "lipsync",
                position: { x: 1120, y: i * 420 },
                data: {
                  label: `S${idx} 口型同步 · ${shot.characterAliases[0] ?? "角色"}`,
                  nodeType: "lipsync",
                  status: "dirty",
                  progress: 0,
                  model: "comfy-latentsync",
                  syncStrength: 1.5,
                  enhanceFace: true,
                },
              });
              nextEdges.push(
                {
                  id: uid("edge"),
                  source: i2vId,
                  sourceHandle: "out_video",
                  target: lipId,
                  targetHandle: "in_video",
                  data: { portType: "video" },
                },
                {
                  id: uid("edge"),
                  source: ttsId,
                  sourceHandle: "out_audio",
                  target: lipId,
                  targetHandle: "in_audio",
                  data: { portType: "audio" },
                }
              );
              finalVideoId = lipId;
            }

            if (idx === 1) {
              const qcId = uid("qc");
              nextNodes.push({
                id: qcId,
                type: "qc",
                position: { x: 1380, y: 0 },
                data: {
                  label: "S1 VLM 视觉质检",
                  nodeType: "qc",
                  status: "dirty",
                  progress: 0,
                  threshold: 85,
                  autoRetry: true,
                  checkFaceConsistency: true,
                  checkAnatomy: true,
                },
              });
              nextEdges.push(
                {
                  id: uid("edge"),
                  source: finalVideoId,
                  sourceHandle: "out_video",
                  target: qcId,
                  targetHandle: "in_video",
                  data: { portType: "video" },
                },
                {
                  id: uid("edge"),
                  source: qcId,
                  sourceHandle: "out_video",
                  target: timelineId,
                  targetHandle: "in_video",
                  data: { portType: "video" },
                }
              );
            } else {
              nextEdges.push({
                id: uid("edge"),
                source: finalVideoId,
                sourceHandle: "out_video",
                target: timelineId,
                targetHandle: "in_video",
                data: { portType: "video" },
              });
            }
          });

          set({
            projectName,
            nodes: autoLayoutGraph(nextNodes, nextEdges),
            edges: nextEdges,
            assets: nextAssets,
            selectedNodeId: scriptId,
          });
          scheduleAutoSave();
        } else if (action.type === "auto_layout") {
          get().autoLayout();
        }
      }
    },

    runWorkflow: async (scope, targetNodeId, forceRefresh = false) => {
      if (get().isRunning) return;
      const {
        projectId,
        activeEpisodeId,
        nodes,
        edges,
        assets,
        scenes,
        worldContext,
        runtimeSettings,
      } = get();
      set({
        isRunning: true,
        lastRunStats: null,
        activeJobId: null,
        activeJobRecord: {
          jobId: "pending",
          projectId,
          episodeId: activeEpisodeId,
          scope,
          mode: runtimeSettings.mode,
          status: "running",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          totalNodes: scope === "single" ? 1 : Math.max(1, nodes.length),
          completedNodes: 0,
          failedNodes: 0,
          currentProgress: 5,
          events: [],
        },
      });
      if (activeJobAbortController) {
        try {
          activeJobAbortController.abort();
        } catch {
          // ignore
        }
      }
      const controller = new AbortController();
      activeJobAbortController = controller;
      const expectedProjectId = projectId;
      let runCompletedCount = 0;
      let runFailedCount = 0;

      appendLog(
        "info",
        `开始执行 (${scope === "all" ? "全图" : scope === "single" ? "单节点" : "上游至当前"} · ${runtimeSettings.mode.toUpperCase()})`
      );

      try {
        const res = await fetch("/api/workflow/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            projectId,
            episodeId: activeEpisodeId,
            nodes,
            edges,
            assets,
            scenes,
            props: get().props,
            worldContext,
            scope,
            targetNodeId,
            forceRefresh,
            settings: runtimeSettings,
          }),
        });

        if (!res.ok || !res.body) {
          throw new Error(`工作流引擎响应异常 (${res.status})`);
        }

        const serverJobId = res.headers.get("X-DramaFlow-Job-Id");
        if (serverJobId) {
          set((s) => ({
            activeJobId: serverJobId,
            activeJobRecord: s.activeJobRecord
              ? { ...s.activeJobRecord, jobId: serverJobId }
              : s.activeJobRecord,
          }));
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        const handleEvent = (ev: ExecutionSSEEvent) => {
          if (get().projectId !== expectedProjectId) return;
          if (ev.jobId && !get().activeJobId) {
            set((s) => ({
              activeJobId: ev.jobId ?? null,
              activeJobRecord: s.activeJobRecord
                ? { ...s.activeJobRecord, jobId: ev.jobId! }
                : s.activeJobRecord,
            }));
          }
          const resolveNodeMeta = (nodeId?: string) => {
            if (!nodeId) return {};
            const found = get().nodes.find((n) => n.id === nodeId);
            return {
              nodeId,
              nodeLabel: ev.nodeLabel ?? found?.data.label ?? nodeId,
              nodeType: ev.nodeType ?? found?.type,
            };
          };

          if (ev.type === "run:start" && ev.message) {
            appendLog("info", ev.message, { stage: "run" });
          } else if (ev.type === "level:start" && ev.message) {
            appendLog("debug", ev.message, { stage: "dag" });
          } else if (ev.type === "node:queued" && ev.nodeId) {
            const meta = resolveNodeMeta(ev.nodeId);
            set((s) => ({
              activeJobRecord: s.activeJobRecord
                ? {
                    ...s.activeJobRecord,
                    activeNodeId: ev.nodeId,
                    activeNodeLabel: meta.nodeLabel,
                    currentProgress: 8,
                    stepInfo: undefined,
                  }
                : s.activeJobRecord,
              nodes: s.nodes.map((n) =>
                n.id === ev.nodeId
                  ? {
                      ...n,
                      data: {
                        ...n.data,
                        status: "queued",
                        progress: 8,
                        error: undefined,
                        logs: [],
                      },
                    }
                  : n
              ),
              edges: s.edges.map((e) =>
                e.target === ev.nodeId ? { ...e, animated: true } : e
              ),
            }));
          } else if (ev.type === "node:log" && ev.nodeId && ev.log) {
            const logEntry = ev.log;
            const meta = resolveNodeMeta(ev.nodeId);
            appendLog(logEntry.level, logEntry.message, {
              ...meta,
              stage: logEntry.stage,
              detail: logEntry.detail,
              timestamp: logEntry.timestamp,
            });
            set((s) => ({
              nodes: s.nodes.map((n) => {
                if (n.id !== ev.nodeId) return n;
                const prev = Array.isArray(n.data.logs) ? n.data.logs : [];
                if (prev.some((x) => x.id === logEntry.id)) return n;
                return {
                  ...n,
                  data: {
                    ...n.data,
                    logs: [...prev.slice(-39), logEntry],
                  },
                };
              }),
            }));
          } else if (ev.type === "node:progress" && ev.nodeId) {
            const meta = resolveNodeMeta(ev.nodeId);
            const stepInfo = ev.stepProgress
              ? `Step ${ev.stepProgress.current}/${ev.stepProgress.max}`
              : undefined;
            if (ev.stepProgress) {
              appendLog(
                "debug",
                `推理进度 Step ${ev.stepProgress.current}/${ev.stepProgress.max} (${ev.progress ?? 50}%)`,
                { ...meta, stage: "progress" }
              );
            }
            set((s) => ({
              activeJobRecord: s.activeJobRecord
                ? {
                    ...s.activeJobRecord,
                    activeNodeId: ev.nodeId,
                    activeNodeLabel: meta.nodeLabel,
                    currentProgress: ev.progress ?? 50,
                    stepInfo,
                  }
                : s.activeJobRecord,
              nodes: s.nodes.map((n) =>
                n.id === ev.nodeId
                  ? {
                      ...n,
                      data: {
                        ...n.data,
                        status: "running",
                        progress: ev.progress ?? 50,
                        stepInfo,
                      },
                    }
                  : n
              ),
            }));
          } else if (ev.type === "node:patched" && ev.nodeId && ev.patch) {
            appendLog("warn", ev.message ?? "自愈更新参数", {
              ...resolveNodeMeta(ev.nodeId),
              stage: "patch",
              detail: ev.patch,
            });
            set((s) => ({
              nodes: s.nodes.map((n) =>
                n.id === ev.nodeId
                  ? {
                      ...n,
                      data: { ...n.data, ...ev.patch } as WorkflowNodeData,
                    }
                  : n
              ),
            }));
          } else if (ev.type === "node:retry" && ev.nodeId) {
            appendLog("warn", ev.message ?? "触发自动重试", {
              ...resolveNodeMeta(ev.nodeId),
              stage: "retry",
            });
            set((s) => ({
              nodes: s.nodes.map((n) =>
                n.id === ev.nodeId
                  ? {
                      ...n,
                      data: { ...n.data, status: "running", progress: ev.progress ?? 68 },
                    }
                  : n
              ),
            }));
          } else if (ev.type === "node:cached" && ev.nodeId) {
            runCompletedCount++;
            const cachedNodeId = ev.nodeId;
            set((s) => ({
              activeJobRecord: s.activeJobRecord
                ? { ...s.activeJobRecord, completedNodes: runCompletedCount }
                : s.activeJobRecord,
              assets: syncCharacterPortraitToVault(
                s.nodes,
                s.assets,
                cachedNodeId,
                ev.output?.imageUrl
              ),
              nodes: s.nodes.map((n) =>
                n.id === cachedNodeId
                  ? {
                      ...n,
                      data: {
                        ...n.data,
                        status: "cached",
                        progress: 100,
                        stepInfo: undefined,
                        contentHash: ev.contentHash,
                        output: ev.output,
                        error: undefined,
                      },
                    }
                  : n
              ),
              edges: s.edges.map((e) =>
                e.target === cachedNodeId ? { ...e, animated: false } : e
              ),
            }));
          } else if (ev.type === "node:succeeded" && ev.nodeId) {
            runCompletedCount++;
            const succeededNodeId = ev.nodeId;
            set((s) => ({
              activeJobRecord: s.activeJobRecord
                ? { ...s.activeJobRecord, completedNodes: runCompletedCount }
                : s.activeJobRecord,
              assets: syncCharacterPortraitToVault(
                s.nodes,
                s.assets,
                succeededNodeId,
                ev.output?.imageUrl
              ),
              nodes: s.nodes.map((n) =>
                n.id === succeededNodeId
                  ? {
                      ...n,
                      data: {
                        ...n.data,
                        status: "succeeded",
                        progress: 100,
                        stepInfo: undefined,
                        contentHash: ev.contentHash,
                        output: ev.output,
                        error: undefined,
                      },
                    }
                  : n
              ),
              edges: s.edges.map((e) =>
                e.target === succeededNodeId ? { ...e, animated: false } : e
              ),
            }));
          } else if (ev.type === "node:failed" && ev.nodeId) {
            runFailedCount++;
            const meta = resolveNodeMeta(ev.nodeId);
            if (!get().runLogs.some((l) => l.nodeId === ev.nodeId && l.stage === "error" && l.text.includes(ev.error ?? ""))) {
              appendLog("error", `节点失败：${ev.error ?? "未知错误"}`, {
                ...meta,
                stage: "error",
                detail: {
                  error: ev.error,
                  hint: ev.errorHint,
                  stack: ev.errorStack,
                },
              });
            }
            const downstream = collectDownstreamIds(get().edges, [ev.nodeId]);
            set((s) => ({
              logsDrawerOpen: true,
              activeJobRecord: s.activeJobRecord
                ? { ...s.activeJobRecord, failedNodes: runFailedCount }
                : s.activeJobRecord,
              nodes: s.nodes.map((n) => {
                if (n.id === ev.nodeId) {
                  return {
                    ...n,
                    data: {
                      ...n.data,
                      status: "failed",
                      progress: 0,
                      stepInfo: undefined,
                      error: ev.error,
                    },
                  };
                }
                if (downstream.has(n.id)) {
                  return { ...n, data: { ...n.data, status: "dirty" } };
                }
                return n;
              }),
              edges: s.edges.map((e) => ({ ...e, animated: false })),
            }));
          } else if (ev.type === "run:complete" && ev.stats) {
            set({ lastRunStats: ev.stats, activeJobRecord: null });
            appendLog(
              ev.stats.failed > 0 ? "warn" : "success",
              `执行结束：新算 ${ev.stats.executed} / 缓存复用 ${ev.stats.cached} / 失败 ${ev.stats.failed}（耗时 ${(ev.stats.durationMs / 1000).toFixed(2)}s）`,
              { stage: "run", detail: ev.stats as unknown as Record<string, unknown> }
            );
            get().showToast(
              ev.stats.failed > 0 ? "error" : "success",
              `完成：执行 ${ev.stats.executed} 个，命中缓存 ${ev.stats.cached} 个${ev.stats.failed > 0 ? `，失败 ${ev.stats.failed} 个（已自动展开排障日志）` : ""}`
            );
          } else if (ev.type === "run:error") {
            appendLog("error", ev.error ?? "执行中断", { stage: "run" });
            set({ logsDrawerOpen: true, activeJobRecord: null });
            get().showToast("error", ev.error ?? "DAG 执行出错");
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          for (const frame of frames) {
            const line = frame.trim();
            if (!line.startsWith("data:")) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;
            handleEvent(JSON.parse(jsonStr) as ExecutionSSEEvent);
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          const msg = err instanceof Error ? err.message : String(err);
          appendLog("error", msg);
          get().showToast("error", msg);
        }
      } finally {
        if (activeJobAbortController === controller) {
          activeJobAbortController = null;
          set((s) => ({
            isRunning: false,
            activeJobId: null,
            activeJobRecord: null,
            edges: s.edges.map((e) => ({ ...e, animated: false })),
          }));
          if (get().projectId === expectedProjectId) {
            void get().saveProjectToServer();
          }
        }
      }
    },

    getTimelineClips: () => {
      const { nodes, edges } = get();
      const timelineNode = nodes.find((n) => n.type === "timeline");
      if (!timelineNode) return [];

      const incomingSources = edges
        .filter((e) => e.target === timelineNode.id)
        .map((e) => nodes.find((n) => n.id === e.source))
        .filter((n): n is WorkflowNode => Boolean(n));

      const clips: TimelineClip[] = [];

      for (const src of incomingSources) {
        if (!src.data.output?.videoUrl) continue;
        if (src.data.branchGroupId && src.data.isWinner === false) continue;

        // Trace back to TTS dialogue & shotIndex if src is QC or I2V
        let shotIndex = 99;
        let dialogue = "";
        let audioUrl = src.data.output.audioUrl;

        const findI2V = (node: WorkflowNode, depth = 0): WorkflowNode | undefined => {
          if (node.type === "i2v") return node;
          if (depth > 4) return undefined;
          const upstreamNodes = edges
            .filter((e) => e.target === node.id)
            .map((e) => nodes.find((n) => n.id === e.source))
            .filter((n): n is WorkflowNode => Boolean(n));
          for (const up of upstreamNodes) {
            const found = findI2V(up, depth + 1);
            if (found) return found;
          }
          return undefined;
        };

        const i2vNode = findI2V(src);
        if (i2vNode && i2vNode.data.nodeType === "i2v") {
          shotIndex = i2vNode.data.shotIndex || 1;
          const ttsNode = edges
            .filter((e) => e.target === i2vNode.id)
            .map((e) => nodes.find((n) => n.id === e.source))
            .find((n) => n?.type === "tts");
          if (ttsNode && ttsNode.data.nodeType === "tts") {
            dialogue = (ttsNode.data as TTSNodeData).dialogue;
            audioUrl = audioUrl ?? ttsNode.data.output?.audioUrl;
          }
        }

        clips.push({
          id: `clip_${src.id}`,
          nodeId: src.id,
          shotIndex,
          title: src.data.label,
          videoUrl: src.data.output.videoUrl,
          posterUrl: src.data.output.posterUrl,
          audioUrl,
          dialogue,
          durationSec: src.data.output.durationSec ?? 4,
          isWinner: src.data.isWinner ?? true,
          sceneBlockId:
            i2vNode && i2vNode.data.nodeType === "i2v"
              ? (i2vNode.data as I2VNodeData).sceneBlockId
              : undefined,
          audioBridge:
            i2vNode && i2vNode.data.nodeType === "i2v"
              ? (i2vNode.data as I2VNodeData).audioBridge
              : undefined,
          audioBridgeSec:
            i2vNode && i2vNode.data.nodeType === "i2v"
              ? (i2vNode.data as I2VNodeData).audioBridgeSec
              : undefined,
          continuityMode:
            i2vNode && i2vNode.data.nodeType === "i2v"
              ? (i2vNode.data as I2VNodeData).continuityMode
              : undefined,
        });
      }

      return clips.sort((a, b) => a.shotIndex - b.shotIndex);
    },
  };
});

export { PORT_COLORS };
