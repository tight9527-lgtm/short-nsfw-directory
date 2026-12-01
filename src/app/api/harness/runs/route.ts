import { NextRequest, NextResponse } from "next/server";
import {
  compareHarnessRuns,
  dryRunHarness,
  listHarnessRuns,
  startHarnessRun,
} from "@/lib/harness/runner";
import type { StartHarnessRunRequest } from "@/types/harness";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const compareA = req.nextUrl.searchParams.get("compareA");
    const compareB = req.nextUrl.searchParams.get("compareB");
    if (compareA && compareB) {
      const comparison = await compareHarnessRuns(compareA, compareB);
      return NextResponse.json({ comparison });
    }

    const projectId = req.nextUrl.searchParams.get("projectId") || undefined;
    const runs = await listHarnessRuns(projectId);
    return NextResponse.json({ runs });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "读取 Harness 运行列表失败" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as StartHarnessRunRequest;
    if (!body.projectId) {
      return NextResponse.json({ error: "缺少 projectId" }, { status: 400 });
    }
    if (body.dryRun) {
      const dryRun = await dryRunHarness(body);
      return NextResponse.json({ dryRun });
    }
    const record = await startHarnessRun(body);
    return NextResponse.json({ runId: record.runId, record });
  } catch (err) {
    const message = err instanceof Error ? err.message : "启动 Harness 闭环失败";
    const status = message.includes("已有进行中的 Harness 任务") ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
