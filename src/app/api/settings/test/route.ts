import { NextRequest, NextResponse } from "next/server";
import { sendHarnessWebhook } from "@/lib/harness/webhook";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      target: "comfyui" | "llm" | "webhook";
      url: string;
      apiKey?: string;
    };
    const base = (body.url || "").trim().replace(/\/$/, "");
    if (!base) {
      return NextResponse.json({ ok: false, message: "请输入服务端地址" });
    }

    if (body.target === "webhook") {
      const sent = await sendHarnessWebhook(base, {
        event: "test",
        runId: "test_ping",
        projectName: "DramaFlow Harness v0.9",
        title: "Webhook 连通性测试",
        message: "恭喜！您的飞书 / 钉钉 / Slack / 自定义 Webhook 已成功接入 DramaFlow Harness 告警通道。",
      });
      return NextResponse.json({
        ok: sent.sent,
        message: sent.sent
          ? `Webhook 测试推送成功 (${sent.status ?? 200})`
          : `Webhook 推送失败: ${sent.error ?? "未知错误"}`,
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
      const probeUrl =
        body.target === "comfyui" ? `${base}/system_stats` : `${base}/models`;
      const res = await fetch(probeUrl, {
        signal: controller.signal,
        headers: body.apiKey ? { Authorization: `Bearer ${body.apiKey}` } : {},
      });
      clearTimeout(timer);
      if (res.ok) {
        return NextResponse.json({
          ok: true,
          message: `连接成功 (${res.status})`,
        });
      }
      return NextResponse.json({
        ok: false,
        message: `服务端返回 HTTP ${res.status}`,
      });
    } catch (err) {
      clearTimeout(timer);
      return NextResponse.json({
        ok: false,
        message: `连接超时或无法访问: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : "测试失败" },
      { status: 400 }
    );
  }
}
