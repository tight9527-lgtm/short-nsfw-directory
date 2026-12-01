import { NextRequest, NextResponse } from "next/server";
import {
  cloneProject,
  createBlankProject,
  createDefaultProject,
  createProjectFromTemplate,
  deleteProject,
  listProjects,
  loadProject,
  saveProject,
} from "@/lib/storage/projects";
import { WORKFLOW_TEMPLATES } from "@/lib/storage/templates";
import { materializeEpisodeWithBookContext } from "@/lib/agent/novelAdapter";
import {
  incrementGlobalLibraryUsage,
  loadGlobalLibrary,
} from "@/lib/storage/library";
import type { CharacterAsset, DramaProject } from "@/types/workflow";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    if (req.nextUrl.searchParams.get("list") === "1") {
      const projects = await listProjects();
      const templates = WORKFLOW_TEMPLATES.map((t) => t.meta);
      return NextResponse.json({ projects, templates });
    }

    const id = req.nextUrl.searchParams.get("id") || "proj_neon_contract";
    const reset = req.nextUrl.searchParams.get("reset") === "1";
    const project = reset
      ? await saveProject(createDefaultProject())
      : await loadProject(id);
    const projects = await listProjects();
    return NextResponse.json({ project, projects });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "加载项目失败" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action:
        | "create_from_template"
        | "clone"
        | "create_blank"
        | "materialize_episode";
      templateId?: string;
      sourceId?: string;
      projectId?: string;
      episodeId?: string;
      name?: string;
      genre?: string;
      directorStyleId?: string;
      aspectRatio?: "9:16" | "16:9";
      globalCharacterIds?: string[];
    };

    if (
      body.action === "materialize_episode" &&
      body.projectId &&
      body.episodeId
    ) {
      const proj = await loadProject(body.projectId);
      const existing = (proj.episodes ?? []).find(
        (e) => e.id === body.episodeId
      );
      if (existing) {
        proj.activeEpisodeId = existing.id;
        proj.nodes = existing.nodes;
        proj.edges = existing.edges;
        const saved = await saveProject(proj);
        return NextResponse.json({ project: saved });
      }
      const outline = proj.seasonPlan?.outlines.find(
        (o) => o.id === body.episodeId
      );
      if (!outline) {
        return NextResponse.json(
          { error: "未找到对应规划分集" },
          { status: 404 }
        );
      }
      // Build cross-episode continuity summary from the immediately preceding outline/episode
      const outlineIdx =
        proj.seasonPlan?.outlines.findIndex((o) => o.id === body.episodeId) ?? -1;
      const prevOutline =
        outlineIdx > 0 ? proj.seasonPlan?.outlines[outlineIdx - 1] : undefined;
      const prevMatEp = prevOutline
        ? (proj.episodes ?? []).find((e) => e.id === prevOutline.id)
        : (proj.episodes ?? []).slice(-1)[0];
      const previousEpisodeSummary = prevOutline
        ? `上一集 ${prevOutline.code}《${prevOutline.title}》：${prevOutline.synopsis}${prevOutline.cliffhanger ? `；结尾悬念：${prevOutline.cliffhanger}` : ""}`
        : prevMatEp?.synopsis
          ? `上一集 ${prevMatEp.code}《${prevMatEp.title}》：${prevMatEp.synopsis}`
          : undefined;

      const builtEp = await materializeEpisodeWithBookContext({
        outline,
        bookId: proj.bookId ?? proj.seasonPlan?.bookId,
        genre: proj.worldContext?.era || "都市悬疑情感微短剧",
        aspectRatio: "9:16",
        characters: proj.assets,
        scenes: proj.scenes ?? [],
        enableLipSync: true,
        enableUpscale: false,
        directorStyleId: proj.worldContext?.directorStyleId,
        worldContext: proj.worldContext,
        previousEpisodeSummary,
      });
      outline.materialized = true;
      // Merge any newly debuting character nodes discovered in this later episode back into project assets
      const newlyDiscoveredAssets: CharacterAsset[] = builtEp.nodes
        .filter((n) => n.data.nodeType === "character")
        .map((n) => {
          const d = n.data;
          if (d.nodeType !== "character") return null;
          return {
            id: d.assetId || n.id,
            name: d.name,
            alias: d.alias,
            role: d.role,
            personality: d.personality,
            personalityAnchors: d.personalityAnchors,
            signatureProps: d.signatureProps,
            appearance: d.appearance,
            outfit: d.outfit,
            styleTags: d.styleTags,
            loraName: d.loraName,
            voiceId: d.voiceId,
            accentColor: d.accentColor,
            referenceImages: [],
            syntheticOnly: true as const,
          };
        })
        .filter((a): a is NonNullable<typeof a> =>
          Boolean(a && !proj.assets.some((existing) => existing.alias === a.alias))
        );
      if (newlyDiscoveredAssets.length > 0) {
        proj.assets = [...proj.assets, ...newlyDiscoveredAssets];
      }
      proj.episodes = [...(proj.episodes ?? []), builtEp];
      proj.activeEpisodeId = builtEp.id;
      proj.nodes = builtEp.nodes;
      proj.edges = builtEp.edges;
      const saved = await saveProject(proj);
      return NextResponse.json({ project: saved });
    }

    let preferredCharacters: CharacterAsset[] | undefined;
    if (
      body.action === "create_blank" &&
      Array.isArray(body.globalCharacterIds) &&
      body.globalCharacterIds.length > 0
    ) {
      const lib = await loadGlobalLibrary();
      const selected = lib.characters.filter((c) =>
        body.globalCharacterIds!.includes(c.id)
      );
      preferredCharacters = selected.map((c) => ({
        id: `asset_${c.id}`,
        name: c.name,
        alias: c.alias,
        role: c.role,
        appearance: c.appearance,
        outfit: c.outfit,
        styleTags: c.styleTags,
        loraName: c.loraName,
        voiceId: c.voiceId,
        accentColor: c.accentColor,
        referenceImages: c.referenceImages,
        syntheticOnly: true,
      }));
      for (const c of selected) {
        await incrementGlobalLibraryUsage("characters", c.id).catch(() => {});
      }
    }

    const project =
      body.action === "clone" && body.sourceId
        ? await cloneProject(body.sourceId, body.name)
        : body.action === "create_blank"
          ? await createBlankProject({
              name: body.name,
              genre: body.genre,
              directorStyleId: body.directorStyleId,
              aspectRatio: body.aspectRatio,
              preferredCharacters,
            })
          : await createProjectFromTemplate(
              body.templateId || "tpl_cyber_noir",
              body.name
            );
    const projects = await listProjects();
    return NextResponse.json({ project, projects });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "创建项目失败" },
      { status: 400 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as { project?: DramaProject };
    if (!body.project || !body.project.id) {
      return NextResponse.json({ error: "缺少有效 project 数据" }, { status: 400 });
    }
    const saved = await saveProject(body.project);
    return NextResponse.json({ project: saved });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "保存项目失败" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "缺少项目 ID" }, { status: 400 });
    }
    await deleteProject(id);
    const projects = await listProjects();
    return NextResponse.json({ projects });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "删除项目失败" },
      { status: 400 }
    );
  }
}
