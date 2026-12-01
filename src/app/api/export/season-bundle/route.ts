import fs from "fs/promises";
import path from "path";
import JSZip from "jszip";
import { NextRequest, NextResponse } from "next/server";
import { loadProject } from "@/lib/storage/projects";
import { resolveLocalMediaPath } from "@/lib/engine/cache";
import type { HarnessDeliverable } from "@/types/harness";
import type { TTSNodeData } from "@/types/workflow";

export const runtime = "nodejs";

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? "");
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Full-Season Distribution Bundle (.zip):
 * Packages rendered episode MP4s, poster thumbnails, project metadata JSON,
 * and a UTF-8 BOM `distribution_manifest.csv` ready for Douyin / Hongguo / TikTok upload.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      projectId: string;
      deliverables?: HarnessDeliverable[];
    };
    if (!body.projectId) {
      return NextResponse.json({ error: "缺少 projectId" }, { status: 400 });
    }

    const project = await loadProject(body.projectId);
    const episodes = project.episodes ?? [];
    const delivMap = new Map(
      (body.deliverables ?? []).map((d) => [d.episodeId, d])
    );

    const zip = new JSZip();
    const safeTitle =
      project.name.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 32) ||
      "DramaFlow_Season";
    const root = zip.folder(safeTitle)!;

    let fileCount = 0;
    const csvRows: string[] = [
      [
        "剧名",
        "分集号",
        "分集标题",
        "成片文件",
        "时长(秒)",
        "Eval评分",
        "开场台词钩子",
        "核心角色",
        "推荐投放标签",
      ].join(","),
    ];

    const charList = project.assets.map((a) => `@${a.alias}`).join(" / ");
    const baseTags = [
      "AI短剧",
      project.worldContext?.era?.slice(0, 12) || "都市悬疑",
      "DramaFlow",
    ].join(" ");

    for (const ep of episodes) {
      const del = delivMap.get(ep.id);
      let mp4FileName = "";
      if (del?.mp4Url) {
        const localMp4 = resolveLocalMediaPath(del.mp4Url);
        if (localMp4) {
          try {
            const bytes = await fs.readFile(localMp4);
            mp4FileName = `${ep.code}_${safeTitle}.mp4`;
            root.file(`videos/${mp4FileName}`, bytes);
            fileCount++;
          } catch {
            // Skip missing file
          }
        }
      }

      // Include first available poster/keyframe cover per episode
      const coverUrl = ep.nodes.find(
        (n) => n.data.output?.posterUrl || n.data.output?.imageUrl
      )?.data.output?.posterUrl ??
        ep.nodes.find((n) => n.data.output?.imageUrl)?.data.output?.imageUrl;

      if (coverUrl) {
        const localCover = resolveLocalMediaPath(coverUrl);
        if (localCover) {
          try {
            const ext = path.extname(localCover) || ".svg";
            const bytes = await fs.readFile(localCover);
            root.file(`covers/${ep.code}_cover${ext}`, bytes);
            fileCount++;
          } catch {
            // ignore
          }
        }
      }

      const firstTts = ep.nodes.find((n) => n.type === "tts");
      const hookDialogue =
        firstTts && firstTts.data.nodeType === "tts"
          ? (firstTts.data as TTSNodeData).dialogue
          : "";

      csvRows.push(
        [
          project.name,
          ep.code,
          ep.title,
          mp4FileName ? `videos/${mp4FileName}` : "(待渲染)",
          del?.totalDurationSec ?? "",
          del?.evalScore ?? "",
          hookDialogue,
          charList,
          baseTags,
        ]
          .map(escapeCsvCell)
          .join(",")
      );
    }

    // UTF-8 BOM for direct Excel opening on Windows
    root.file("distribution_manifest.csv", `\uFEFF${csvRows.join("\n")}\n`);
    root.file("project_snapshot.json", JSON.stringify(project, null, 2));
    fileCount += 2;

    const buffer = await zip.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    });

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${encodeURIComponent(safeTitle)}_season_bundle.zip"`,
        "X-Packaged-Files": String(fileCount),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "打包全季投放包失败" },
      { status: 500 }
    );
  }
}
