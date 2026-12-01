import { NextRequest, NextResponse } from "next/server";
import {
  getHarnessRunRecord,
  resolveHarnessGate,
  resumeHarnessRun,
  subscribeToHarnessRun,
} from "@/lib/harness/runner";
import type { RuntimeSettings } from "@/types/workflow";
import { readRawTraceJsonl, readTraceEvents } from "@/lib/harness/trace";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ runId: string }> }
) {
  const { runId } = await context.params;
  const wantTrace = req.nextUrl.searchParams.get("trace") === "1";
  const wantRawTrace = req.nextUrl.searchParams.get("rawTrace") === "1";
  const wantStream = req.nextUrl.searchParams.get("stream") === "1";

  if (wantRawTrace) {
    const raw = await readRawTraceJsonl(runId);
    return new Response(raw, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Content-Disposition": `attachment; filename="${runId}.trace.jsonl"`,
      },
    });
  }

  if (wantTrace) {
    const events = await readTraceEvents(runId);
    return NextResponse.json({ runId, events });
  }

  if (wantStream) {
    const encoder = new TextEncoder();
    let unsub: (() => void) | null = null;
    const stream = new ReadableStream({
      async start(controller) {
        const closeSafe = () => {
          if (unsub) {
            unsub();
            unsub = null;
          }
          try {
            controller.close();
          } catch {
            // already closed
          }
        };

        unsub = await subscribeToHarnessRun(runId, (payload) => {
          try {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)
            );
          } catch {
            closeSafe();
            return;
          }
          const st = payload.record.status;
          if (st === "completed" || st === "failed" || st === "cancelled") {
            closeSafe();
          }
        });
      },
      cancel() {
        if (unsub) {
          unsub();
          unsub = null;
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

  const record = await getHarnessRunRecord(runId);
  if (!record) {
    return NextResponse.json({ error: "未找到 Harness 任务" }, { status: 404 });
  }
  const traceEvents = await readTraceEvents(runId);
  return NextResponse.json({ record, traceEvents });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ runId: string }> }
) {
  try {
    const { runId } = await context.params;
    const body = (await req.json()) as {
      action:
        | "approve_gate"
        | "reject_gate"
        | "increase_budget"
        | "cancel"
        | "resume";
      note?: string;
      extraBudgetCny?: number;
      settings?: RuntimeSettings;
    };

    if (body.action === "resume") {
      const record = await resumeHarnessRun(runId, { settings: body.settings });
      return NextResponse.json({ record });
    }

    const decision =
      body.action === "approve_gate"
        ? "approve"
        : body.action === "reject_gate"
          ? "reject"
          : body.action === "increase_budget"
            ? "increase_budget"
            : "cancel";

    const record = await resolveHarnessGate(
      runId,
      {
        decision,
        note: body.note,
        extraBudgetCny: body.extraBudgetCny,
      },
      body.settings
    );
    return NextResponse.json({ record });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "处理审批指令失败" },
      { status: 400 }
    );
  }
}
