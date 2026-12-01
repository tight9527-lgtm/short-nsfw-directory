import { NextRequest, NextResponse } from "next/server";
import { listRecentJobs } from "@/lib/engine/jobManager";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const projectId = req.nextUrl.searchParams.get("projectId") || undefined;
    const jobs = await listRecentJobs(projectId);
    return NextResponse.json({ jobs });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "查询任务失败" },
      { status: 500 }
    );
  }
}
