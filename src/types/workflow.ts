import type { EpisodeMemoryState } from "./harness";

export type PortType =
  | "text"
  | "asset"
  | "shot_array"
  | "image"
  | "audio"
  | "video";

export type NodeType =
  | "script"
  | "character"
  | "iterator"
  | "t2i"
  | "tts"
  | "i2v"
  | "lipsync"
  | "upscale"
  | "qc"
  | "timeline";

export type ReviewStatus = "pending" | "approved" | "rejected";

export interface ReviewComment {
  id: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface SceneCameraAngleVariant {
  id: string;
  label: string;
  horizontalAngle: number;
  verticalAngle: number;
  zoom: number;
  imageUrl: string;
}

export interface SceneAsset {
  id: string;
  name: string;
  /** Short mention handle without #, e.g. "霓虹天台" -> used as "#霓虹天台" */
  alias: string;
  environment: string;
  lighting: string;
  cameraNotes: string;
  styleTags: string;
  accentColor: string;
  referenceImageUrl?: string;
  /** Multi-angle views generated from the same master scene reference via QwenMultiangle */
  cameraAngleVariants?: SceneCameraAngleVariant[];
}

export interface PropStateVariant {
  id: string;
  name: string;
  description: string;
  referenceImageUrl?: string;
}

export interface PropAsset {
  id: string;
  /** Short mention handle without $, e.g. "琥珀香水瓶" -> used as "$琥珀香水瓶" */
  alias: string;
  name: string;
  category: "product" | "prop" | "document" | "accessory" | "vehicle";
  /** Immutable geometry, materials, colorway, surface texture & hand-scale proportions */
  materialSpec: string;
  description: string;
  /** Supports uploaded real commercial product photography or AI studio turnaround images */
  referenceImages: string[];
  /** When true, pure product insert shots preserve original photo pixels so brand logos never morph */
  isRealProductPhoto?: boolean;
  /** Physical state variants across scenes, e.g. "未开封" | "已打开" | "握持使用" */
  states?: PropStateVariant[];
  defaultStateId?: string;
  accentColor: string;
}

export interface SegmentCameraCue {
  segmentIndex: number;
  cameraMove: ShotSpec["cameraMove"];
  promptNote?: string;
}

export interface CharacterLedgerState {
  alias: string;
  name: string;
  location: string;
  outfitName: string;
  emotion: ShotSpec["emotion"];
  facingDirection: "left" | "right" | "front";
  heldPropAliases: string[];
  physicalState: string;
}

export interface PropLedgerState {
  alias: string;
  name: string;
  holderOrLocation: string;
  physicalState: string;
}

export interface WorldStateLedger {
  sceneBlockCount: number;
  totalAccumulatedSec: number;
  currentSceneAlias: string;
  currentLightingAnchor: string;
  lastShotEndPose: string;
  lastShotSize?: ShotSpec["shotSize"];
  characterStates: Record<string, CharacterLedgerState>;
  propStates: Record<string, PropLedgerState>;
  plotSummaryRolling: string[];
  updatedAt: string;
}

export interface SceneBlockMeta {
  id: string;
  blockIndex: number;
  title: string;
  sceneAlias?: string;
  shotCount: number;
  estimatedDurationSec: number;
  summary: string;
  createdAt: string;
}

export interface WorldContextBible {
  /** 时代与世界观背景 */
  era: string;
  /** 全局环境与情绪氛围 */
  atmosphere: string;
  /** 视觉画风与质感 */
  visualStyle: string;
  /** 全剧色彩基调 */
  colorPalette: string;
  /** 叙事语境与节奏风格 */
  narrativeTone: string;
  /** 台词语境与人物说话风格 */
  dialogueStyle: string;
  /** 环境音与配乐语境 */
  soundscape: string;
  /** Selected master director style preset ID for whole-project aesthetic direction */
  directorStyleId?: string;
  /** Human-readable director style badge (e.g. "王家卫 · 港风霓虹 · 暧昧孤寂文艺") */
  directorStyleName?: string;
}

export type NodeStatus =
  | "idle"
  | "dirty"
  | "queued"
  | "running"
  | "succeeded"
  | "cached"
  | "failed";

export type NodeLogLevel =
  | "debug"
  | "info"
  | "warn"
  | "error"
  | "success"
  | "cache";

export interface NodeExecutionLogEntry {
  id: string;
  timestamp: string;
  level: NodeLogLevel;
  stage: string;
  message: string;
  detail?: Record<string, unknown>;
}

export interface PortSpec {
  id: string;
  label: string;
  type: PortType;
  multiple?: boolean;
}

export interface CharacterOutfit {
  id: string;
  /** Short wardrobe label, e.g. "酒店工装", "雨夜便衣", "晚宴西装", "战损外套" */
  name: string;
  /** Scene / plot context where this outfit is worn */
  sceneContext: string;
  /** Detailed fabric, tailoring, layers, colors & footwear description */
  description: string;
  /** Optional outfit-specific casting reference image (face-locked via Qwen-Image-Edit) */
  referenceImageUrl?: string;
}

export interface CharacterFacialDNA {
  ageExact: string;
  faceShape: string;
  eyeShape: string;
  eyebrows: string;
  noseShape: string;
  lipShape: string;
  skinTexture: string;
  distinctMarks: string;
  hairDetail: string;
  facialHairOrMakeup: string;
  buildPosture: string;
  /** Cast-unique casting index to prevent hash collisions across cast members */
  castSlot?: number;
}

export interface CharacterAsset {
  id: string;
  name: string;
  /** Short mention handle without @, e.g. "林风" -> used as "@林风" */
  alias: string;
  role: string;
  /** Core personality traits, temperament & inner motivation */
  personality?: string;
  /** Personality translated into visual camera anchors: gaze, posture, micro-expression baseline & signature habits */
  personalityAnchors?: string;
  /** Signature props, accessories & worn details for cross-shot identity lock */
  signatureProps?: string;
  /** Structured 14-dimension facial bone-structure DNA to eliminate same-face collapse across cast */
  facialDna?: CharacterFacialDNA;
  /** Physical body proportions, hand/knuckle details, posture & habitual limb mannerisms */
  physicalSpecs?: string;
  appearance: string;
  /** Default primary outfit description (kept for backwards compatibility) */
  outfit: string;
  /** Multi-outfit wardrobe so the character changes clothes naturally across scenes & episodes */
  outfits?: CharacterOutfit[];
  defaultOutfitId?: string;
  styleTags: string;
  loraName: string;
  voiceId: string;
  /** Optional explicit speech accent ("auto" | "mandarin" | "sichuan" | "beijing" | ...); defaults to standard Mandarin unless script explicitly specifies a spoken regional accent */
  speechAccent?: string;
  accentColor: string;
  referenceImages: string[];
  syntheticOnly: true;
}

export interface ShotSpec {
  id: string;
  shotIndex: number;
  title: string;
  shotSize: "特写" | "近景" | "中景" | "全景" | "航拍";
  cameraMove: "推镜" | "拉镜" | "左摇" | "右摇" | "环绕" | "固定";
  /** Scene handle without #, e.g. "心怡酒店" */
  sceneAlias?: string;
  /** Detailed scene location, time of day, weather & physical set dressing */
  sceneSetting?: string;
  /** Camera angle & framing composition (e.g. 平视过肩OTS / 微仰拍三分构图) */
  cameraAngle?: string;
  /** Physical cinema lens & depth-of-field spec (e.g. 50mm T1.5 浅景深焦点锁眼) */
  lensSpec?: string;
  /** Physical lighting sources, direction, color temperature & 3-color grade */
  lightingSpec?: string;
  /** Concrete physical micro-expression & personality-anchored facial muscle cues */
  microExpression?: string;
  /** Phased character blocking, gestures, prop interactions (e.g. 0-3s起势 → 3-8s对白 → 8-12s定格) */
  characterAction?: string;
  /** Exact left/center/right & foreground/midground spatial blocking, facing, eyeline & hand-held prop placement */
  spatialBlocking?: string;
  /** Foreground/midground/background set dressing, materials, weather particles & surface reflections */
  environmentDetails?: string;
  /** Physical continuity state: fabric creases, rain/wetness, hair wind motion, sweat & prop wear */
  physicalState?: string;
  /** Flux / T2I master keyframe visual prompt */
  visualPrompt: string;
  /** Wan 2.2 / Seedance / Kling physics-driven continuous motion prompt */
  motionPrompt?: string;
  dialogue: string;
  /** Ambient sound, SFX & music pacing cues */
  soundDesign?: string;
  /** Lens focal length, camera angle & framing transition notes */
  cameraNotes?: string;
  /** Recommended transition into the next shot */
  transitionToNext?: "fade" | "dissolve" | "smoothleft" | "smoothright" | "fadeblack" | "cut";
  /** Whether this shot features on-camera speaking requiring Lip-Sync (LatentSync) */
  needsLipSync?: boolean;
  emotion: "冷静" | "愤怒" | "低语" | "惊愕" | "悲伤" | "暧昧张力";
  characterAliases: string[];
  /** Per-shot outfit override map: { [characterAlias]: outfitNameOrId } */
  characterOutfits?: Record<string, string>;
  /** Prop handles without $, e.g. ["琥珀香水瓶"] -> referenced as "$琥珀香水瓶" */
  propAliases?: string[];
  /** Per-shot prop state override map: { [propAlias]: stateNameOrId } */
  propStates?: Record<string, string>;
  /** Camera angle preset for multi-angle consistent cutaways */
  cameraAnglePreset?:
    | "front"
    | "side_45"
    | "over_shoulder"
    | "high_angle"
    | "low_angle"
    | "prop_insert";
  /** Shot continuity strategy: hard/audio-bridged cut, unbounded single-shot extend, or FLF2V transition bridge */
  continuityMode?: "cut" | "extend_single_shot" | "flf2v_bridge";
  /** 3D camera trajectory speed scalar (0.2 - 2.0) */
  cameraSpeed?: number;
  /** Per-segment camera movement schedule inside long extended shots */
  segmentCameraSchedule?: SegmentCameraCue[];
  /** Audio overlap bridge into/out of adjacent shots */
  audioBridge?: "none" | "j_cut" | "l_cut";
  /** Audio bridge overlap duration in seconds (0.2 - 0.6s) */
  audioBridgeSec?: number;
  /** Scene block ID grouping shots for hierarchical infinite-duration export */
  sceneBlockId?: string;
  /** Shot duration in seconds (supports long continuous shots without hard 15s cap) */
  estimatedDurationSec: number;
}

export interface NodeOutputPayload {
  summary?: string;
  text?: string;
  shots?: ShotSpec[];
  imageUrl?: string;
  posterUrl?: string;
  lastFrameUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  durationSec?: number;
  executionMs?: number;
  qcScore?: number;
  qcPassed?: boolean;
  qcNotes?: string;
  retried?: boolean;
  compiledPrompt?: string;
  matchedAliases?: string[];
  loras?: string[];
  comfyPromptId?: string;
  provider?: string;
  updatedAt?: string;
}

export interface BaseNodeData {
  [key: string]: unknown;
  label: string;
  nodeType: NodeType;
  status: NodeStatus;
  progress: number;
  stepInfo?: string;
  contentHash?: string;
  output?: NodeOutputPayload;
  error?: string;
  /** Per-node structured execution & troubleshooting log trail (latest 40 entries) */
  logs?: NodeExecutionLogEntry[];
  /** Non-destructive branch comparison */
  branchGroupId?: string;
  branchLabel?: string;
  isWinner?: boolean;
  /** Director Review Mode metadata */
  reviewStatus?: ReviewStatus;
  reviewComments?: ReviewComment[];
}

export type PipelineAgentId =
  | "script_analyst"
  | "character_analyst"
  | "scene_analyst"
  | "storyboard_director"
  | "dialogue_coach"
  | "prompt_engineer"
  | "continuity_producer";

export type PipelinePresetId = "director_full" | "fast" | "custom";

export interface MultiAgentPipelineConfig {
  preset: PipelinePresetId;
  enabledAgents: PipelineAgentId[];
  polishDepth?: "standard" | "deep";
}

export interface AgentStageTrace {
  agentId: PipelineAgentId;
  name: string;
  roleTitle: string;
  accentColor: string;
  status: "pending" | "running" | "completed" | "skipped" | "failed";
  mode?: "live" | "sandbox" | "fallback";
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  summary?: string;
  highlights?: string[];
  metrics?: Record<string, string | number>;
  error?: string;
}

export interface ContinuityAuditReport {
  score: number;
  passed: boolean;
  autoFixes: string[];
  warnings: string[];
  shotCount: number;
  lipSyncShotCount: number;
  totalDurationSec: number;
}

export interface ScriptNodeData extends BaseNodeData {
  nodeType: "script";
  genre: string;
  storyInput: string;
  shotCount: number;
  /** Editable detailed 5–15s storyboard sheet attached directly to the script node */
  storyboardShots?: ShotSpec[];
  /** Multi-Agent polishing pipeline configuration for this script node */
  pipelineConfig?: MultiAgentPipelineConfig;
  /** Latest Multi-Agent pipeline stage trace & polish report */
  agentTraces?: AgentStageTrace[];
  /** Latest Continuity Producer audit score & findings */
  auditReport?: ContinuityAuditReport;
}

export interface CharacterNodeData extends BaseNodeData {
  nodeType: "character";
  assetId: string;
  alias: string;
  name: string;
  role: string;
  personality?: string;
  personalityAnchors?: string;
  signatureProps?: string;
  facialDna?: CharacterFacialDNA;
  physicalSpecs?: string;
  appearance: string;
  outfit: string;
  outfits?: CharacterOutfit[];
  defaultOutfitId?: string;
  styleTags: string;
  loraName: string;
  voiceId: string;
  /** Optional explicit speech accent ("auto" | "mandarin" | "sichuan" | "beijing" | ...); defaults to standard Mandarin unless script explicitly specifies a spoken regional accent */
  speechAccent?: string;
  accentColor: string;
}

export interface IteratorNodeData extends BaseNodeData {
  nodeType: "iterator";
  mode: "fan_out";
  expandedShotIds: string[];
}

export interface T2INodeData extends BaseNodeData {
  nodeType: "t2i";
  shotIndex: number;
  prompt: string;
  negativePrompt: string;
  model: "sandbox-flux" | "flux-dev" | "sdxl-illustrious" | "qwen-image";
  aspectRatio: "9:16" | "16:9" | "1:1";
  seed: number;
  steps: number;
  loraStrength: number;
  /** Per-shot wardrobe selection map: { [characterAlias]: outfitNameOrId } */
  characterOutfits?: Record<string, string>;
  /** Prop handles referenced in this keyframe */
  propAliases?: string[];
  /** Per-shot prop state override map: { [propAlias]: stateNameOrId } */
  propStates?: Record<string, string>;
  /** Camera angle preset for same-scene consistent cutaways */
  cameraAnglePreset?: ShotSpec["cameraAnglePreset"];
  sceneBlockId?: string;
}

export type VoiceProfileType =
  | "auto"
  | "male_deep"
  | "male_young"
  | "female_crisp"
  | "female_warm"
  | "narrator";

export interface TTSNodeData extends BaseNodeData {
  nodeType: "tts";
  shotIndex: number;
  dialogue: string;
  speakerAlias: string;
  emotion: ShotSpec["emotion"];
  speed: number;
  voiceProfile?: VoiceProfileType;
  provider:
    | "local-speech"
    | "comfy-qwen3-tts"
    | "sandbox-wav"
    | "cosyvoice"
    | "fish-speech"
    | "openai-tts";
}

export interface I2VNodeData extends BaseNodeData {
  nodeType: "i2v";
  shotIndex: number;
  prompt: string;
  model:
    | "sandbox-wan22"
    | "comfy-wan22-14b"
    | "comfy-wan-flf2v"
    | "comfy-wan-vace"
    | "comfy-wan-camera"
    | "comfy-ltx2"
    | "cloud-api";
  cameraMove: ShotSpec["cameraMove"];
  durationSec: number;
  fps: number;
  seed: number;
  useLightningLora: boolean;
  continuityMode?: ShotSpec["continuityMode"];
  cameraSpeed?: number;
  segmentCameraSchedule?: SegmentCameraCue[];
  audioBridge?: ShotSpec["audioBridge"];
  audioBridgeSec?: number;
  sceneBlockId?: string;
}

export interface LipSyncNodeData extends BaseNodeData {
  nodeType: "lipsync";
  model: "sandbox-lipsync" | "comfy-latentsync" | "comfy-musetalk";
  syncStrength: number;
  enhanceFace: boolean;
}

export interface UpscaleNodeData extends BaseNodeData {
  nodeType: "upscale";
  model: "sandbox-ffmpeg" | "comfy-rife-esrgan";
  targetFps: 24 | 60;
  targetResolution: "1080p" | "2k";
}

export interface QCNodeData extends BaseNodeData {
  nodeType: "qc";
  threshold: number;
  autoRetry: boolean;
  checkFaceConsistency: boolean;
  checkAnatomy: boolean;
}

export interface TimelineNodeData extends BaseNodeData {
  nodeType: "timeline";
  projectTitle: string;
  resolution: "1080x1920" | "1920x1080";
  fps: number;
  includeSubtitles: boolean;
  customBgmUrl?: string;
  customBgmName?: string;
}

export type WorkflowNodeData =
  | ScriptNodeData
  | CharacterNodeData
  | IteratorNodeData
  | T2INodeData
  | TTSNodeData
  | I2VNodeData
  | LipSyncNodeData
  | UpscaleNodeData
  | QCNodeData
  | TimelineNodeData;

export interface WorkflowNode {
  id: string;
  type: NodeType;
  position: { x: number; y: number };
  data: WorkflowNodeData;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
  type?: string;
  animated?: boolean;
  data?: {
    portType?: PortType;
  };
}

export interface RuntimeSettings {
  mode: "sandbox" | "live";
  llm: {
    baseUrl: string;
    apiKey: string;
    model: string;
  };
  comfyui: {
    serverUrl: string;
    enabled: boolean;
    customT2iTemplate?: string;
    customI2vTemplate?: string;
    customLipsyncTemplate?: string;
    customUpscaleTemplate?: string;
  };
  tts: {
    provider:
      | "local-speech"
      | "comfy-qwen3-tts"
      | "openai-tts"
      | "cosyvoice"
      | "fish-speech";
    baseUrl: string;
    apiKey: string;
    voice: string;
    enabled: boolean;
  };
  cloudVideo: {
    provider: "ark-seedance" | "kling" | "generic";
    baseUrl: string;
    apiKey: string;
    model: string;
    enabled: boolean;
  };
  resilience?: {
    comfyMaxConcurrency: number;
    enableFallbackChain: boolean;
    webhookUrl?: string;
  };
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  updatedAt: string;
  nodeCount: number;
  assetCount: number;
}

export interface WorkflowTemplateMeta {
  id: string;
  name: string;
  genre: string;
  description: string;
  highlights: string[];
  accentColor: string;
  nodeCount: number;
}

export interface EpisodeData {
  id: string;
  code: string;
  title: string;
  seasonId?: string;
  seasonNumber?: number;
  seasonCode?: string;
  targetDurationSec?: number;
  synopsis?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  updatedAt: string;
}

export interface PlannedEpisodeOutline {
  id: string;
  seasonId: string;
  seasonNumber: number;
  seasonCode: string;
  code: string;
  title: string;
  synopsis: string;
  cliffhanger: string;
  targetDurationSec: number;
  recommendedShots: number;
  sourceExcerpt: string;
  /** Optional 1-based chapter range `[startChapter, endChapter]` in indexed full-book storage */
  chapterRange?: [number, number];
  /** Optional bookId reference for zero-bloat lazy chapter loading */
  bookId?: string;
  materialized: boolean;
}

export interface SeasonPlan {
  id: string;
  seasonNumber: number;
  code: string;
  title: string;
  arcSummary: string;
  episodeIds: string[];
}

export interface DramaSeasonPlan {
  targetEpisodeDurationSec: number;
  totalSeasons: number;
  totalEpisodes: number;
  estimatedTotalDurationSec: number;
  sourceCharCount: number;
  detectedChapters: number;
  planningMode: "auto-agent" | "manual-override";
  rationale: string;
  /** Indexed full-book metadata when adapted from a multi-megabyte full novel */
  bookId?: string;
  sourceEncoding?: string;
  totalBookChapters?: number;
  chaptersPerEpisode?: number;
  seasons: SeasonPlan[];
  outlines: PlannedEpisodeOutline[];
}

export interface DramaProject {
  id: string;
  name: string;
  description: string;
  updatedAt: string;
  /** Mirror of active episode nodes/edges for backward compatibility */
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  assets: CharacterAsset[];
  scenes?: SceneAsset[];
  /** Reusable props & commercial products locked with $alias across shots */
  props?: PropAsset[];
  /** Persistent continuity ledger for unbounded plot-driven episode/scene-block expansion */
  worldStateLedger?: WorldStateLedger;
  /** Recorded scene blocks appended over time for hierarchical export & cache reuse */
  sceneBlocks?: SceneBlockMeta[];
  worldContext?: WorldContextBible;
  episodes?: EpisodeData[];
  activeEpisodeId?: string;
  seasonPlan?: DramaSeasonPlan;
  bookId?: string;
  episodeMemories?: EpisodeMemoryState[];
  activeRecipeId?: string;
}

export type ExecutionScope = "all" | "single" | "upTo";

export interface ExecutionSSEEvent {
  type:
    | "run:start"
    | "level:start"
    | "node:queued"
    | "node:log"
    | "node:progress"
    | "node:cached"
    | "node:succeeded"
    | "node:failed"
    | "node:retry"
    | "node:patched"
    | "run:complete"
    | "run:error";
  jobId?: string;
  nodeId?: string;
  nodeLabel?: string;
  nodeType?: NodeType;
  levelIndex?: number;
  totalLevels?: number;
  progress?: number;
  stepProgress?: { current: number; max: number };
  message?: string;
  log?: NodeExecutionLogEntry;
  contentHash?: string;
  output?: NodeOutputPayload;
  patch?: Record<string, unknown>;
  error?: string;
  errorStack?: string;
  errorHint?: string;
  stats?: {
    executed: number;
    cached: number;
    failed: number;
    durationMs: number;
  };
}

export interface WorkflowJobRecord {
  jobId: string;
  projectId: string;
  episodeId: string;
  scope: ExecutionScope;
  mode: "sandbox" | "live";
  status: "running" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
  totalNodes: number;
  completedNodes?: number;
  failedNodes?: number;
  activeNodeId?: string;
  activeNodeLabel?: string;
  currentProgress?: number;
  stepInfo?: string;
  events: ExecutionSSEEvent[];
  stats?: ExecutionSSEEvent["stats"];
  error?: string;
}

export interface OneClickProductionRecord {
  productionId: string;
  projectId?: string;
  projectName: string;
  episodeId?: string;
  genre: string;
  directorStyleId?: string;
  pipelineConfig?: MultiAgentPipelineConfig;
  agentTraces?: AgentStageTrace[];
  auditReport?: ContinuityAuditReport;
  status: "running" | "completed" | "failed" | "cancelled";
  stage:
    | "indexing"
    | "adapting"
    | "rendering"
    | "exporting"
    | "completed"
    | "failed"
    | "cancelled";
  stageMessage: string;
  stageLogs: Array<{ timestamp: string; stage: string; message: string }>;
  progress: number;
  workflowJobId?: string;
  exportedMp4Url?: string;
  totalDurationSec?: number;
  summary?: {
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
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TimelineClip {
  id: string;
  nodeId: string;
  shotIndex: number;
  title: string;
  videoUrl: string;
  posterUrl?: string;
  audioUrl?: string;
  dialogue?: string;
  durationSec: number;
  isWinner: boolean;
  sceneBlockId?: string;
  audioBridge?: "none" | "j_cut" | "l_cut";
  audioBridgeSec?: number;
  continuityMode?: ShotSpec["continuityMode"];
}

export type AgentAction =
  | {
      type: "create_character";
      payload: Omit<CharacterAsset, "id" | "referenceImages" | "syntheticOnly">;
    }
  | {
      type: "replace_story_pipeline";
      payload: {
        projectName: string;
        genre: string;
        storyInput: string;
        characters: Array<
          Omit<CharacterAsset, "id" | "referenceImages" | "syntheticOnly">
        >;
        shots: ShotSpec[];
      };
    }
  | {
      type: "fork_shot_branch";
      payload: {
        targetNodeId: string;
        branchLabel: string;
        promptSuffix: string;
        cameraMove?: ShotSpec["cameraMove"];
      };
    }
  | {
      type: "patch_node";
      payload: {
        nodeId: string;
        patch: Record<string, unknown>;
      };
    }
  | {
      type: "auto_layout";
    };
