import { NextRequest, NextResponse } from "next/server";
import { loadProject } from "@/lib/storage/projects";
import {
  createCheckpoint,
  diffCheckpoints,
  listCheckpoints,
  loadCheckpoint,
  restoreCheckpoint,
} from "@/lib/harness/checkpoints";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const projectId = req.nextUrl.searchParams.get("projectId");
    if (!projectId) {
      return NextResponse.json({ error: "缺少 projectId" }, { status: 400 });
    }
    const diffA = req.nextUrl.searchParams.get("diffA");
    const diffB = req.nextUrl.searchParams.get("diffB");

    if (diffA && diffB) {
      const ckptA = await loadCheckpoint(projectId, diffA);
      const ckptB = await loadCheckpoint(projectId, diffB);
      if (!ckptA || !ckptB) {
        return NextResponse.json({ error: "指定的快照不存在" }, { status: 404 });
      }
      return NextResponse.json({ diff: diffCheckpoints(ckptA, ckptB) });
    }

    const checkpoints = await listCheckpoints(projectId);
    return NextResponse.json({ checkpoints });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "读取快照失败" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action: "create" | "restore";
      projectId: string;
      checkpointId?: string;
      tag?: string;
      note?: string;
    };

    if (!body.projectId) {
      return NextResponse.json({ error: "缺少 projectId" }, { status: 400 });
    }

    if (body.action === "restore") {
      if (!body.checkpointId) {
        return NextResponse.json({ error: "缺少 checkpointId" }, { status: 400 });
      }
      const restored = await restoreCheckpoint(body.projectId, body.checkpointId);
      const checkpoints = await listCheckpoints(body.projectId);
      return NextResponse.json({ project: restored, checkpoints });
    }

    const project = await loadProject(body.projectId);
    const checkpoint = await createCheckpoint(project, {
      tag: body.tag || `manual_${new Date().toISOString().slice(11, 19).replace(/:/g, "")}`,
      note: body.note || "手动保存版本快照",
    });
    const checkpoints = await listCheckpoints(body.projectId);
    return NextResponse.json({ checkpoint, checkpoints });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "快照操作失败" },
      { status: 400 }
    );
  }
}
