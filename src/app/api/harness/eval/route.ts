import { NextRequest, NextResponse } from "next/server";
import { loadProject } from "@/lib/storage/projects";
import { evaluateEpisode } from "@/lib/harness/evaluator";
import type { RuntimeSettings } from "@/types/workflow";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      projectId: string;
      episodeId?: string;
      passScore?: number;
      settings?: RuntimeSettings;
    };
    if (!body.projectId) {
      return NextResponse.json({ error: "缺少 projectId" }, { status: 400 });
    }
    const project = await loadProject(body.projectId);
    const report = await evaluateEpisode({
      project,
      episodeId: body.episodeId,
      passScore: body.passScore ?? 82,
      settings: body.settings,
    });
    return NextResponse.json({ report });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "短剧评测执行失败" },
      { status: 500 }
    );
  }
}
