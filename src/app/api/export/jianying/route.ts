import { NextRequest, NextResponse } from "next/server";
import { buildJianyingDraft } from "@/lib/export/jianying";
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
    };
    const bundle = buildJianyingDraft({
      projectId: body.projectId || "proj_default",
      projectTitle: body.projectTitle || "DramaFlow_EP01",
      resolution: body.resolution,
      fps: body.fps,
      clips: body.clips ?? [],
    });
    return NextResponse.json(bundle);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "剪映草稿导出失败" },
      { status: 400 }
    );
  }
}
