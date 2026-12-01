import { NextRequest, NextResponse } from "next/server";
import { inspectComfyUICapabilities } from "@/lib/engine/adapters/comfyui";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const serverUrl =
    req.nextUrl.searchParams.get("serverUrl") || "http://127.0.0.1:8188";
  try {
    const report = await inspectComfyUICapabilities(serverUrl);
    return NextResponse.json(report, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        online: false,
        serverUrl,
        latencyMs: 0,
        allReady: false,
        readyCount: 0,
        totalCount: 0,
        checks: [],
        inventory: {
          ckpts: [],
          loras: [],
          unets: [],
          clips: [],
          vaes: [],
          upscaleModels: [],
          rifeModels: [],
          vhsFormats: [],
        },
        error: err instanceof Error ? err.message : "ComfyUI 资产探测失败",
      },
      { status: 500 }
    );
  }
}
