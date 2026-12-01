import { NextRequest, NextResponse } from "next/server";
import { buildJianyingZipBuffer } from "@/lib/export/jianying";
import type { TimelineClip } from "@/types/workflow";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      projectId?: string;
      projectTitle?: string;
      resolution?: "1080x1920" | "1920x1080";
      fps?: number;
      clips?: TimelineClip[];
      customBgmUrl?: string;
    };

    const { buffer, filename, packagedFiles } = await buildJianyingZipBuffer({
      projectId: body.projectId || "proj_default",
      projectTitle: body.projectTitle || "DramaFlow_EP01",
      resolution: body.resolution,
      fps: body.fps,
      clips: body.clips ?? [],
      customBgmUrl: body.customBgmUrl,
    });

    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "X-Packaged-Files": String(packagedFiles),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "剪映草稿包打包失败" },
      { status: 400 }
    );
  }
}
