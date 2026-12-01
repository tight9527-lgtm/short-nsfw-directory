import fs from "fs/promises";
import path from "path";
import type {
  CharacterAsset,
  DramaProject,
  EpisodeData,
  ProjectSummary,
  SceneAsset,
  WorkflowEdge,
  WorkflowNode,
  WorldContextBible,
} from "@/types/workflow";
import { getTemplateById } from "./templates";
import {
  getDirectorPreset,
  mergeWorldContextWithDirector,
} from "@/lib/directors/presets";

const PROJECTS_DIR = path.join(process.cwd(), "data", "projects");

function safeProjectId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "") || "proj_neon_contract";
}

const DEFAULT_SCENES: SceneAsset[] = [
  {
    id: "scene_rooftop",
    name: "霓虹雨夜天台",
    alias: "霓虹天台",
    environment: "赛博朋克高楼潮湿天台，全息巨幕广告牌林立，细密雨丝",
    lighting: "冷青主光与洋红霓虹轮廓逆光，积水镜面反光",
    cameraNotes: "变形宽银幕电影镜头，浅景深霓虹散景",
    styleTags: "neo-noir cyberpunk rain, wet reflections, 8k",
    accentColor: "#06B6D4",
  },
  {
    id: "scene_corridor",
    name: "全息暗红走廊",
    alias: "全息走廊",
    environment: "未来财团地下金属通道，透明数据光柱闪烁",
    lighting: "低照度暖金与暗红警示逆光，高对比明暗层次",
    cameraNotes: "35mm 低机位环绕跟拍，电影胶片颗粒",
    styleTags: "dramatic volumetric corridor light, filmic shadows",
    accentColor: "#F43F5E",
  },
];

const DEFAULT_WORLD_CONTEXT: WorldContextBible = {
  era: "近未来都市 / 霓虹赛博夜境",
  atmosphere: "高反差冷暖光影、细腻雨雾与紧凑微短剧戏剧张力",
  visualStyle: "电影级变形宽银幕质感、8K 真实光追反射与精细肌肤纹理",
  colorPalette: "冷青 #06B6D4、霓虹洋红 #F43F5E、午夜深蓝 #0B0F19、琥珀暖金 #F59E0B",
  narrativeTone: "强节奏反转、情感张力克制而锋利、每 5 秒视觉钩子",
  dialogueStyle: "短促凌厉、富有潜台词与情绪留白",
  soundscape: "雨夜环境底噪、低频合成器脉冲与关键帧心跳重音",
};

/**
 * Smoothly upgrades legacy single-episode projects into v0.6 multi-episode + tri-bible schema
 * without breaking any existing saved JSON files.
 */
export function normalizeProject(raw: DramaProject): DramaProject {
  const scenes: SceneAsset[] =
    Array.isArray(raw.scenes) && raw.scenes.length > 0
      ? raw.scenes
      : raw.id === "proj_neon_contract"
        ? DEFAULT_SCENES
        : raw.scenes ?? [];

  const worldContext: WorldContextBible = raw.worldContext
    ? { ...DEFAULT_WORLD_CONTEXT, ...raw.worldContext }
    : { ...DEFAULT_WORLD_CONTEXT };

  let episodes: EpisodeData[] = Array.isArray(raw.episodes) ? raw.episodes : [];
  if (episodes.length === 0) {
    episodes = [
      {
        id: "ep_01",
        code: "EP01",
        title: "第1集",
        nodes: raw.nodes ?? [],
        edges: raw.edges ?? [],
        updatedAt: raw.updatedAt ?? new Date().toISOString(),
      },
    ];
  }

  const activeEpisodeId =
    raw.activeEpisodeId && episodes.some((e) => e.id === raw.activeEpisodeId)
      ? raw.activeEpisodeId
      : episodes[0].id;

  const activeEp = episodes.find((e) => e.id === activeEpisodeId) ?? episodes[0];

  return {
    ...raw,
    scenes,
    worldContext,
    episodes,
    activeEpisodeId,
    nodes: activeEp.nodes,
    edges: activeEp.edges,
  };
}

export function createDefaultProject(): DramaProject {
  return normalizeProject(
    getTemplateById("tpl_cyber_noir").build("proj_neon_contract")
  );
}

export async function listProjects(): Promise<ProjectSummary[]> {
  await fs.mkdir(PROJECTS_DIR, { recursive: true });
  let files = (await fs.readdir(PROJECTS_DIR)).filter((f) => f.endsWith(".json"));
  if (files.length === 0) {
    await saveProject(createDefaultProject());
    files = ["proj_neon_contract.json"];
  }

  const summaries: ProjectSummary[] = [];
  for (const file of files) {
    try {
      const raw = await fs.readFile(path.join(PROJECTS_DIR, file), "utf-8");
      const p = JSON.parse(raw) as DramaProject;
      summaries.push({
        id: p.id,
        name: p.name,
        description: p.description ?? "",
        updatedAt: p.updatedAt ?? new Date().toISOString(),
        nodeCount: p.nodes?.length ?? 0,
        assetCount: p.assets?.length ?? 0,
      });
    } catch {
      // Ignore corrupt files
    }
  }

  return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function loadProject(projectId = "proj_neon_contract"): Promise<DramaProject> {
  await fs.mkdir(PROJECTS_DIR, { recursive: true });
  const safeId = safeProjectId(projectId);
  const filePath = path.join(PROJECTS_DIR, `${safeId}.json`);
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    return normalizeProject(JSON.parse(raw) as DramaProject);
  } catch {
    const seed = normalizeProject(getTemplateById("tpl_cyber_noir").build(safeId));
    await saveProject(seed);
    return seed;
  }
}

export async function saveProject(project: DramaProject): Promise<DramaProject> {
  await fs.mkdir(PROJECTS_DIR, { recursive: true });
  const safeId = safeProjectId(project.id);
  const normalized = normalizeProject({ ...project, id: safeId });
  const now = new Date().toISOString();

  // Sync top-level nodes/edges back into the active episode entry
  const episodes = (normalized.episodes ?? []).map((ep) =>
    ep.id === normalized.activeEpisodeId
      ? {
          ...ep,
          nodes: project.nodes ?? ep.nodes,
          edges: project.edges ?? ep.edges,
          updatedAt: now,
        }
      : ep
  );

  const updated: DramaProject = {
    ...normalized,
    id: safeId,
    nodes: project.nodes ?? normalized.nodes,
    edges: project.edges ?? normalized.edges,
    episodes,
    updatedAt: now,
  };
  const filePath = path.join(PROJECTS_DIR, `${safeId}.json`);
  await fs.writeFile(filePath, JSON.stringify(updated, null, 2), "utf-8");
  return updated;
}

export async function createProjectFromTemplate(
  templateId: string,
  customName?: string
): Promise<DramaProject> {
  const newId = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const tpl = getTemplateById(templateId);
  const built = tpl.build(newId, customName?.trim() || undefined);
  return saveProject(built);
}

export async function createBlankProject(params: {
  name?: string;
  genre?: string;
  directorStyleId?: string;
  aspectRatio?: "9:16" | "16:9";
  preferredCharacters?: CharacterAsset[];
}): Promise<DramaProject> {
  const newId = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const title = params.name?.trim() || "未命名短剧项目";
  const genre = params.genre?.trim() || "都市情感微短剧";
  const aspectRatio = params.aspectRatio ?? "9:16";
  const prefChars = params.preferredCharacters ?? [];
  const director = getDirectorPreset(params.directorStyleId);

  const charStarterNodes: WorkflowNode[] = prefChars.map((c, idx) => ({
    id: `n_char_blank_${idx + 1}`,
    type: "character",
    position: { x: 80, y: 380 + idx * 240 },
    data: {
      label: `角色圣经 · @${c.alias}`,
      nodeType: "character",
      status: "idle",
      progress: 0,
      assetId: c.id,
      alias: c.alias,
      name: c.name,
      role: c.role,
      appearance: c.appearance,
      outfit: c.outfit,
      styleTags: c.styleTags,
      loraName: c.loraName,
      voiceId: c.voiceId,
      accentColor: c.accentColor,
    },
  }));

  const starterNodes: WorkflowNode[] = [
    {
      id: "n_script_blank",
      type: "script",
      position: { x: 80, y: 140 },
      data: {
        label: "剧本 / 小说输入",
        nodeType: "script",
        status: "idle",
        progress: 0,
        storyInput: `在这里粘贴你的小说节选或故事大纲（题材：${genre}），或直接通过左侧 AI 导演一键改编成片。`,
        genre,
        shotCount: 3,
      },
    },
    ...charStarterNodes,
    {
      id: "n_timeline_blank",
      type: "timeline",
      position: { x: 560, y: 140 },
      data: {
        label: "成片时间线合成",
        nodeType: "timeline",
        status: "idle",
        progress: 0,
        projectTitle: title,
        resolution: aspectRatio === "16:9" ? "1920x1080" : "1080x1920",
        fps: 24,
        includeSubtitles: true,
      },
    },
  ];

  const starterEdges: WorkflowEdge[] = [];

  const baseBlankWorld = {
    ...DEFAULT_WORLD_CONTEXT,
    era: genre,
  };
  const finalWorldContext = director
    ? mergeWorldContextWithDirector(baseBlankWorld, director)
    : baseBlankWorld;

  const blankProject: DramaProject = {
    id: newId,
    name: title,
    description: `空白新建项目 · ${genre} (${aspectRatio})${director ? ` · 导演定向：${director.name}` : ""}${prefChars.length ? ` · 复用 ${prefChars.length} 位全局演员` : ""}`,
    updatedAt: now,
    nodes: starterNodes,
    edges: starterEdges,
    assets: prefChars,
    scenes: [],
    worldContext: finalWorldContext,
    episodes: [
      {
        id: "ep_01",
        code: "EP01",
        title: "第1集",
        nodes: starterNodes,
        edges: starterEdges,
        updatedAt: now,
      },
    ],
    activeEpisodeId: "ep_01",
  };

  return saveProject(blankProject);
}

export async function cloneProject(
  sourceProjectId: string,
  customName?: string
): Promise<DramaProject> {
  const src = await loadProject(sourceProjectId);
  const newId = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const cloned: DramaProject = {
    ...structuredClone(src),
    id: newId,
    name: customName?.trim() || `${src.name} (副本)`,
    updatedAt: new Date().toISOString(),
  };
  return saveProject(cloned);
}

export async function deleteProject(projectId: string): Promise<void> {
  const all = await listProjects();
  if (all.length <= 1) {
    throw new Error("至少需保留一个工作流项目");
  }
  const safeId = safeProjectId(projectId);
  const filePath = path.join(PROJECTS_DIR, `${safeId}.json`);
  await fs.unlink(filePath);
}
