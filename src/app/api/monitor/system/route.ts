import { NextRequest, NextResponse } from "next/server";
import {
  collectSystemTelemetry,
  freeComfyUIVram,
} from "@/lib/monitor/systemTelemetry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const comfyUrl =
      req.nextUrl.searchParams.get("comfyUrl") || "http://127.0.0.1:8188";
    const comfyEnabled =
      req.nextUrl.searchParams.get("comfyEnabled") === "true";

    const snapshot = await collectSystemTelemetry({
      comfyUrl,
      comfyEnabled,
    });
    return NextResponse.json(snapshot);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "系统状态采集失败" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: "free_comfy_vram";
      comfyUrl?: string;
      comfyEnabled?: boolean;
    };

    if (body.action === "free_comfy_vram") {
      const targetUrl = body.comfyUrl || "http://127.0.0.1:8188";
      const result = await freeComfyUIVram(targetUrl);
      const snapshot = await collectSystemTelemetry({
        comfyUrl: targetUrl,
        comfyEnabled: Boolean(body.comfyEnabled),
      });
      return NextResponse.json({ ...result, snapshot });
    }

    return NextResponse.json({ error: "不支持的操作类型" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "监控操作失败" },
      { status: 400 }
    );
  }
}
