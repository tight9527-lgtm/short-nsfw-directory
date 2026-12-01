import type {
  AgentStageTrace,
  CharacterAsset,
  ContinuityAuditReport,
  DramaSeasonPlan,
  MultiAgentPipelineConfig,
  PipelineAgentId,
  PipelinePresetId,
  PlannedEpisodeOutline,
  RuntimeSettings,
  SceneAsset,
  ShotSpec,
  WorldContextBible,
} from "@/types/workflow";
import type { BookIndexResult } from "@/lib/agent/bookIndexer";

export interface PipelineAgentMeta {
  id: PipelineAgentId;
  order: number;
  name: string;
  shortName: string;
  roleTitle: string;
  accentColor: string;
  description: string;
  deliverable: string;
  required?: boolean;
}

export const PIPELINE_AGENT_REGISTRY: PipelineAgentMeta[] = [
  {
    id: "script_analyst",
    order: 1,
    name: "剧本分析 Agent",
    shortName: "剧本分析",
    roleTitle: "总编剧 & 结构节拍规划师",
    accentColor: "#A855F7",
    description:
      "提炼核心卖点、黄金 3 秒钩子、戏剧冲突曲线与分集节拍表，锁定全剧世界观与导演风格语境。",
    deliverable: "StoryBeat 节拍表 + 世界观语境圣经 + 动态季集规划",
    required: true,
  },
  {
    id: "character_analyst",
    order: 2,
    name: "角色分析 Agent",
    shortName: "角色分析",
    roleTitle: "选角导演 & 10维人物造型师",
    accentColor: "#F59E0B",
    description:
      "挖掘全员 3–12 位核心与配角，构建人物关系图谱、10 维写实锁脸外貌、性格视觉锚点与多层次实拍穿搭。",
    deliverable: "@角色圣经 (3–12人) + 人物关系冲突图谱",
  },
  {
    id: "scene_analyst",
    order: 3,
    name: "场景分析 Agent",
    shortName: "场景美术",
    roleTitle: "美术指导 & 物理光影氛围师",
    accentColor: "#06B6D4",
    description:
      "拆解全剧高频实景空间、前景/中景/背景道具层次、色温主辅光源方向与三色电影调色板。",
    deliverable: "#场景光影圣经 + 镜头纵深陈设规范",
  },
  {
    id: "storyboard_director",
    order: 4,
    name: "分镜导演 Agent",
    shortName: "分镜导演",
    roleTitle: "视听分镜导演 & 机位调度师",
    accentColor: "#EC4899",
    description:
      "将节拍、@角色与 #场景编排为 5–15s 工业分镜骨架：景别节奏、机位构图、物理焦段与分时主动作调度。",
    deliverable: "5–15s 逐镜视听分镜骨架",
    required: true,
  },
  {
    id: "dialogue_coach",
    order: 5,
    name: "台词口型 Agent",
    shortName: "台词口型",
    roleTitle: "对白精修 & 表演微表情教练",
    accentColor: "#10B981",
    description:
      "去除书面旁白感、精修短剧强张力口语对白，按真实语速校准 5–15s 时长、五官肌肉微表情与口型同步标记。",
    deliverable: "口语张力台词 + 语速时长校准 + LatentSync 标记",
  },
  {
    id: "prompt_engineer",
    order: 6,
    name: "提示词精炼 Agent",
    shortName: "提示词精炼",
    roleTitle: "AI 视效摄影与双轨 Prompt 工程师",
    accentColor: "#38BDF8",
    description:
      "编译 Flux.1 静态关键帧与 Wan 2.2 动态运镜双轨工业提示词，强制锚定 @/# 圣经并注入大师导演胶片肌理。",
    deliverable: "Flux 关键帧 Prompt + Wan2.2 动态运镜 Prompt",
  },
  {
    id: "continuity_producer",
    order: 7,
    name: "制片终审 Agent",
    shortName: "制片终审",
    roleTitle: "总制片人 & 连续性自愈审校官",
    accentColor: "#F43F5E",
    description:
      "核查 @角色/#场景 断链并自动补全，消除相邻镜头跳切，校验 5–15s 时长与口型覆写并输出制片就绪评分。",
    deliverable: "制片就绪度评分 (0–100) + 自动修复与成片交付",
  },
];

export const ALL_PIPELINE_AGENT_IDS: PipelineAgentId[] =
  PIPELINE_AGENT_REGISTRY.map((a) => a.id);

export const PIPELINE_PRESETS: Record<
  Exclude<PipelinePresetId, "custom">,
  {
    id: Exclude<PipelinePresetId, "custom">;
    label: string;
    badge: string;
    description: string;
    enabledAgents: PipelineAgentId[];
    polishDepth: "standard" | "deep";
  }
> = {
  director_full: {
    id: "director_full",
    label: "导演全链路精修（7 Agent）",
    badge: "推荐",
    description:
      "完整经历剧本→角色→场景→分镜→台词口型→提示词→制片终审 7 道工种打磨，成片质量最高。",
    enabledAgents: [...ALL_PIPELINE_AGENT_IDS],
    polishDepth: "deep",
  },
  fast: {
    id: "fast",
    label: "极速出片（4 Agent）",
    badge: "省耗时",
    description:
      "保留核心 4 工种（剧本分析→角色分析→场景美术→分镜导演），快速出图与验证创意。",
    enabledAgents: [
      "script_analyst",
      "character_analyst",
      "scene_analyst",
      "storyboard_director",
    ],
    polishDepth: "standard",
  },
};

export const DEFAULT_PIPELINE_CONFIG: MultiAgentPipelineConfig = {
  preset: "director_full",
  enabledAgents: [...PIPELINE_PRESETS.director_full.enabledAgents],
  polishDepth: "deep",
};

export function normalizePipelineConfig(
  input?: Partial<MultiAgentPipelineConfig> | null
): MultiAgentPipelineConfig {
  if (!input) return { ...DEFAULT_PIPELINE_CONFIG, enabledAgents: [...DEFAULT_PIPELINE_CONFIG.enabledAgents] };
  if (input.preset && input.preset !== "custom" && (!input.enabledAgents || input.enabledAgents.length === 0)) {
    const presetDef = PIPELINE_PRESETS[input.preset];
    return {
      preset: presetDef.id,
      enabledAgents: [...presetDef.enabledAgents],
      polishDepth: input.polishDepth ?? presetDef.polishDepth,
    };
  }
  const validSet = new Set<PipelineAgentId>(ALL_PIPELINE_AGENT_IDS);
  const picked = new Set<PipelineAgentId>(
    (input.enabledAgents ?? ALL_PIPELINE_AGENT_IDS).filter((id): id is PipelineAgentId =>
      validSet.has(id as PipelineAgentId)
    )
  );
  // Required core stages must always remain enabled for valid graph synthesis
  picked.add("script_analyst");
  picked.add("storyboard_director");

  const ordered = ALL_PIPELINE_AGENT_IDS.filter((id) => picked.has(id));
  const isFull = ordered.length === ALL_PIPELINE_AGENT_IDS.length;
  const isFast =
    ordered.length === PIPELINE_PRESETS.fast.enabledAgents.length &&
    PIPELINE_PRESETS.fast.enabledAgents.every((id) => picked.has(id));

  return {
    preset: isFull ? "director_full" : isFast ? "fast" : "custom",
    enabledAgents: ordered,
    polishDepth: input.polishDepth ?? (isFull ? "deep" : "standard"),
  };
}

export function createInitialAgentTraces(
  config: MultiAgentPipelineConfig
): AgentStageTrace[] {
  const enabled = new Set(config.enabledAgents);
  return PIPELINE_AGENT_REGISTRY.map((meta) => ({
    agentId: meta.id,
    name: meta.name,
    roleTitle: meta.roleTitle,
    accentColor: meta.accentColor,
    status: enabled.has(meta.id) ? "pending" : "skipped",
    summary: enabled.has(meta.id) ? "等待上一工种交接…" : "已按配置跳过",
  }));
}

export interface StoryBeat {
  beatIndex: number;
  label: string;
  phase: "hook" | "escalation" | "turning_point" | "climax" | "cliffhanger";
  summary: string;
  conflict: string;
  targetEmotion: ShotSpec["emotion"];
  suggestedShotSize: ShotSpec["shotSize"];
}

export interface StoryAnalysisReport {
  projectName: string;
  logline: string;
  openingHook: string;
  coreConflict: string;
  pacingArc: string;
  themes: string[];
  beats: StoryBeat[];
}

export interface CharacterRelationship {
  fromAlias: string;
  toAlias: string;
  relation: string;
  tension: string;
}

export interface EpisodeStoryboardDraft {
  outline: PlannedEpisodeOutline;
  shots: ShotSpec[];
}

export interface MultiAgentPipelineParams {
  title?: string;
  novelText: string;
  genre: string;
  directorStyleId?: string;
  bookIndex?: BookIndexResult;
  targetEpisodeDurationSec?: number;
  episodeCount?: number;
  shotsPerEpisode?: number;
  maxMaterializedEpisodes?: number;
  preferredCharacters?: CharacterAsset[];
  existingScenes?: SceneAsset[];
  existingWorldContext?: WorldContextBible | null;
  pipelineConfig?: Partial<MultiAgentPipelineConfig>;
  /** Optional partial re-run: start execution from this specific agent onward while preserving upstream seedState */
  startFromAgent?: PipelineAgentId;
  /** Optional per-agent director revision instructions injected into each targeted specialist agent */
  directorNotes?: Partial<Record<PipelineAgentId, string>>;
  /** Optional cross-episode continuity summary (previous episode cliffhanger & character state) */
  previousEpisodeSummary?: string;
  /** Optional upstream state hydrated when re-running from a mid-pipeline agent */
  seedState?: {
    shots?: ShotSpec[];
    previousTraces?: AgentStageTrace[];
  };
  settings?: RuntimeSettings;
  signal?: AbortSignal;
  onTraceUpdate?: (traces: AgentStageTrace[], active: AgentStageTrace) => void;
}

export interface PipelineSharedContext {
  params: MultiAgentPipelineParams;
  config: MultiAgentPipelineConfig;
  cleanText: string;
  castSample: string;
  isFullBook: boolean;
  targetDurationSec: number;
  seasonPlan: DramaSeasonPlan;
  outlinesToBuild: PlannedEpisodeOutline[];
  analysis: StoryAnalysisReport;
  worldContext: WorldContextBible;
  characters: CharacterAsset[];
  relationships: CharacterRelationship[];
  scenes: SceneAsset[];
  episodeDrafts: EpisodeStoryboardDraft[];
  audit: ContinuityAuditReport;
}

export interface MultiAgentPipelineResult {
  projectName: string;
  logline: string;
  seasonPlan: DramaSeasonPlan;
  worldContext: WorldContextBible;
  characters: CharacterAsset[];
  relationships: CharacterRelationship[];
  scenes: SceneAsset[];
  episodeDrafts: EpisodeStoryboardDraft[];
  analysis: StoryAnalysisReport;
  audit: ContinuityAuditReport;
  traces: AgentStageTrace[];
  pipelineConfig: MultiAgentPipelineConfig;
  mode: "live" | "sandbox";
}
