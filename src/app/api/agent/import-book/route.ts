import fs from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { indexFullBook } from "@/lib/agent/bookIndexer";
import { adaptNovelToProject } from "@/lib/agent/novelAdapter";
import { planDramaStructure } from "@/lib/agent/seasonPlanner";
import { listProjects, saveProject } from "@/lib/storage/projects";
import {
  incrementGlobalLibraryUsage,
  loadGlobalLibrary,
} from "@/lib/storage/library";
import type { CharacterAsset, RuntimeSettings } from "@/types/workflow";

export const runtime = "nodejs";

function resolveSafeWorkspaceFile(localPath: string): string {
  const workspaceRoot = path.resolve(process.cwd());
  const resolved = path.resolve(workspaceRoot, localPath);
  const rel = path.relative(workspaceRoot, resolved);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("安全拦截：localPath 仅允许读取当前工作区目录内的文件");
  }
  return resolved;
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";
    let fileBuffer: Buffer | null = null;
    let filename: string | undefined;
    let title: string | undefined;
    let genre = "都市动作悬疑微短剧";
    let directorStyleId: string | undefined;
    let targetEpisodeDurationSec = 60;
    let episodeCount: number | undefined;
    let shotsPerEpisode: number | undefined;
    let maxMaterializedEpisodes: number | undefined;
    let aspectRatio: "9:16" | "16:9" = "9:16";
    let enableLipSync = true;
    let enableUpscale = false;
    let previewOnly = false;
    let globalCharacterIds: string[] = [];
    let settings: RuntimeSettings | undefined;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "multipart 请求缺少 file 字段" },
          { status: 400 }
        );
      }
      const arrBuf = await file.arrayBuffer();
      fileBuffer = Buffer.from(arrBuf);
      filename = file.name;
      title = (form.get("title") as string | null)?.trim() || undefined;
      genre = (form.get("genre") as string | null)?.trim() || genre;
      directorStyleId = (form.get("directorStyleId") as string | null)?.trim() || undefined;
      targetEpisodeDurationSec =
        Number(form.get("targetEpisodeDurationSec")) || 60;
      const epRaw = form.get("episodeCount");
      if (epRaw && Number(epRaw) > 0) episodeCount = Number(epRaw);
      const shotsRaw = form.get("shotsPerEpisode");
      if (shotsRaw && Number(shotsRaw) > 0) shotsPerEpisode = Number(shotsRaw);
      const maxMatRaw = form.get("maxMaterializedEpisodes");
      if (maxMatRaw && Number(maxMatRaw) > 0) {
        maxMaterializedEpisodes = Number(maxMatRaw);
      }
      aspectRatio =
        form.get("aspectRatio") === "16:9" ? "16:9" : "9:16";
      enableLipSync = form.get("enableLipSync") !== "false";
      enableUpscale = form.get("enableUpscale") === "true";
      previewOnly = form.get("previewOnly") === "true";
      const gcRaw = form.get("globalCharacterIds") as string | null;
      if (gcRaw) {
        try {
          const parsed = JSON.parse(gcRaw);
          if (Array.isArray(parsed)) globalCharacterIds = parsed.map(String);
        } catch {
          globalCharacterIds = gcRaw.split(",").map((s) => s.trim()).filter(Boolean);
        }
      }
      const settingsRaw = form.get("settings") as string | null;
      if (settingsRaw) {
        try {
          settings = JSON.parse(settingsRaw) as RuntimeSettings;
        } catch {
          // ignore
        }
      }
    } else {
      const body = (await req.json()) as {
        localPath?: string;
        title?: string;
        genre?: string;
        directorStyleId?: string;
        targetEpisodeDurationSec?: number;
        episodeCount?: number;
        shotsPerEpisode?: number;
        maxMaterializedEpisodes?: number;
        aspectRatio?: "9:16" | "16:9";
        enableLipSync?: boolean;
        enableUpscale?: boolean;
        previewOnly?: boolean;
        globalCharacterIds?: string[];
        settings?: RuntimeSettings;
      };
      if (!body.localPath) {
        return NextResponse.json(
          { error: "请通过 multipart 上传 file 或提供工作区内 localPath" },
          { status: 400 }
        );
      }
      const safePath = resolveSafeWorkspaceFile(body.localPath);
      fileBuffer = await fs.readFile(safePath);
      filename = path.basename(safePath);
      title = body.title?.trim() || undefined;
      genre = body.genre?.trim() || genre;
      directorStyleId = body.directorStyleId?.trim() || undefined;
      targetEpisodeDurationSec = Number(body.targetEpisodeDurationSec) || 60;
      episodeCount = body.episodeCount;
      shotsPerEpisode = body.shotsPerEpisode;
      maxMaterializedEpisodes = body.maxMaterializedEpisodes;
      aspectRatio = body.aspectRatio === "16:9" ? "16:9" : "9:16";
      enableLipSync = body.enableLipSync !== false;
      enableUpscale = Boolean(body.enableUpscale);
      previewOnly = Boolean(body.previewOnly);
      globalCharacterIds = Array.isArray(body.globalCharacterIds)
        ? body.globalCharacterIds
        : [];
      settings = body.settings;
    }

    if (!fileBuffer || fileBuffer.byteLength < 10) {
      return NextResponse.json(
        { error: "小说文件内容为空或过短" },
        { status: 400 }
      );
    }

    const bookIndex = await indexFullBook({
      buffer: fileBuffer,
      title,
      filename,
      persist: !previewOnly,
    });

    if (previewOnly) {
      const seasonPlan = await planDramaStructure({
        novelText: bookIndex.openingSample,
        genre,
        targetEpisodeDurationSec,
        bookIndex,
        episodeCountOverride: episodeCount,
        shotsPerEpisodeOverride: shotsPerEpisode,
        settings,
      });
      return NextResponse.json({
        bookIndex: {
          bookId: bookIndex.bookId,
          title: bookIndex.title,
          encoding: bookIndex.encoding,
          byteLength: bookIndex.byteLength,
          totalChars: bookIndex.totalChars,
          totalChapters: bookIndex.totalChapters,
          detectedVolumes: bookIndex.detectedVolumes,
        },
        seasonPlan,
      });
    }

    let preferredCharacters: CharacterAsset[] | undefined;
    if (globalCharacterIds.length > 0) {
      const lib = await loadGlobalLibrary();
      const selected = lib.characters.filter((c) =>
        globalCharacterIds.includes(c.id)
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

    const adapted = await adaptNovelToProject({
      title: title || bookIndex.title,
      novelText: bookIndex.openingSample,
      bookIndex,
      genre,
      directorStyleId,
      targetEpisodeDurationSec,
      episodeCount,
      shotsPerEpisode,
      maxMaterializedEpisodes,
      aspectRatio,
      enableLipSync,
      enableUpscale,
      preferredCharacters,
      settings,
    });

    const saved = await saveProject(adapted.project);
    const projects = await listProjects();

    return NextResponse.json({
      project: saved,
      projects,
      mode: adapted.mode,
      bookIndex: {
        bookId: bookIndex.bookId,
        title: bookIndex.title,
        encoding: bookIndex.encoding,
        byteLength: bookIndex.byteLength,
        totalChars: bookIndex.totalChars,
        totalChapters: bookIndex.totalChapters,
        detectedVolumes: bookIndex.detectedVolumes,
      },
      seasonPlan: adapted.seasonPlan,
      summary: adapted.summary,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "全书导入与编排失败" },
      { status: 400 }
    );
  }
}
