import { NextRequest, NextResponse } from "next/server";
import {
  cancelBackgroundWorkflowJob,
  getJobRecord,
  subscribeToJob,
} from "@/lib/engine/jobManager";
import type { ExecutionSSEEvent } from "@/types/workflow";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  const wantStream = req.nextUrl.searchParams.get("stream") === "1";

  if (!wantStream) {
    const job = await getJobRecord(jobId);
    if (!job) {
      return NextResponse.json({ error: "任务不存在" }, { status: 404 });
    }
    return NextResponse.json({ job });
  }

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;

  const stream = new ReadableStream({
    async start(controller) {
      const closeSafe = () => {
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
        try {
          controller.close();
        } catch {
          // ignore
        }
      };

      const send = (ev: ExecutionSSEEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
        } catch {
          closeSafe();
          return;
        }
        if (ev.type === "run:complete" || ev.type === "run:error") {
          closeSafe();
        }
      };

      unsubscribe = await subscribeToJob(jobId, send);
    },
    cancel() {
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  let action = "cancel";
  try {
    const body = (await req.json()) as { action?: string };
    if (body.action) action = body.action;
  } catch {
    // allow empty body to default to cancel
  }
  if (action !== "cancel") {
    return NextResponse.json({ error: `不支持的任务操作: ${action}` }, { status: 400 });
  }
  const result = await cancelBackgroundWorkflowJob(jobId);
  return NextResponse.json({
    cancelled: result.cancelled,
    job: result.record,
  });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  const result = await cancelBackgroundWorkflowJob(jobId);
  return NextResponse.json({
    cancelled: result.cancelled,
    job: result.record,
  });
}
