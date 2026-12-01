import fs from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { extractCharactersFromNovel } from "@/lib/agent/novelAdapter";
import { loadProject, saveProject } from "@/lib/storage/projects";
import type { CharacterAsset, ScriptNodeData } from "@/types/workflow";

export const runtime = "nodejs";

/**
 * Rescans a project's full indexed book (early/mid/late multi-arc sample) or all episode scripts
 * to recover all characters (up to 12) for legacy projects that were capped at 3 characters.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      projectId?: string;
      maxCharacters?: number;
    };
    if (!body.projectId) {
      return NextResponse.json({ error: "缺少 projectId" }, { status: 400 });
    }

    const project = await loadProject(body.projectId);
    const maxChars = Math.max(4, Math.min(16, Number(body.maxCharacters) || 12));
    const genre =
      project.worldContext?.era ||
      (project.nodes.find((n) => n.data.nodeType === "script")?.data as
        | ScriptNodeData
        | undefined)?.genre ||
      "都市动作悬疑微短剧";

    let sourceText = "";
    const effectiveBookId = project.bookId || project.seasonPlan?.bookId;
    if (effectiveBookId) {
      const safeBookId = effectiveBookId.replace(/[^a-zA-Z0-9_-]/g, "");
      if (safeBookId) {
        try {
          const fullText = await fs.readFile(
            path.join(process.cwd(), "data", "books", safeBookId, "full.txt"),
            "utf-8"
          );
          const chunks: string[] = [fullText.slice(0, Math.min(fullText.length, 38000))];
          if (fullText.length > 48000) {
            for (const ratio of [0.15, 0.35, 0.55, 0.78]) {
              const start = Math.floor(fullText.length * ratio);
              chunks.push(fullText.slice(start, start + 5000));
            }
          }
          sourceText = chunks.join("\n\n");
        } catch {
          // fallback to scripts below
        }
      }
    }

    if (!sourceText) {
      const scriptChunks: string[] = [];
      for (const ep of project.episodes ?? []) {
        if (ep.synopsis) scriptChunks.push(ep.synopsis);
        for (const n of ep.nodes) {
          if (n.data.nodeType === "script") {
            const sd = n.data as ScriptNodeData;
            if (sd.storyInput) scriptChunks.push(sd.storyInput);
            for (const sh of sd.storyboardShots ?? []) {
              if (sh.dialogue) scriptChunks.push(sh.dialogue);
              if (sh.characterAction) scriptChunks.push(sh.characterAction);
            }
          }
        }
      }
      for (const n of project.nodes) {
        if (n.data.nodeType === "script") {
          const sd = n.data as ScriptNodeData;
          if (sd.storyInput) scriptChunks.push(sd.storyInput);
        }
      }
      sourceText = scriptChunks.join("\n");
    }

    if (sourceText.trim().length < 10) {
      return NextResponse.json(
        { error: "当前项目未关联原著文件且剧本正文过短，无法重扫角色" },
        { status: 400 }
      );
    }

    const discovered = extractCharactersFromNovel(sourceText, genre, maxChars);
    const existingKeys = new Set(
      project.assets.flatMap((a) => [a.alias.trim(), a.name.trim()])
    );

    const addedCharacters: CharacterAsset[] = [];
    for (const cand of discovered) {
      if (existingKeys.has(cand.alias) || existingKeys.has(cand.name)) continue;
      existingKeys.add(cand.alias);
      existingKeys.add(cand.name);
      addedCharacters.push({
        ...cand,
        id: `asset_rescan_${Date.now().toString(36)}_${addedCharacters.length + 1}`,
      });
    }

    const mergedAssets = [...project.assets, ...addedCharacters];
    if (addedCharacters.length > 0) {
      project.assets = mergedAssets;
      await saveProject(project);
    }

    return NextResponse.json({
      addedCharacters,
      assets: mergedAssets,
      totalCharacters: mergedAssets.length,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "重扫原著角色失败" },
      { status: 400 }
    );
  }
}
