export interface HarnessWebhookPayload {
  event: "waiting_gate" | "paused_budget" | "completed" | "failed" | "test";
  runId: string;
  projectName: string;
  title: string;
  message: string;
  spentCny?: number;
  deliverableCount?: number;
  timestamp?: string;
}

/**
 * Formats a webhook body compatible with Feishu, DingTalk, Slack, or generic JSON endpoints.
 */
export function buildWebhookBody(
  url: string,
  payload: HarnessWebhookPayload
): Record<string, unknown> {
  const lower = url.toLowerCase();
  const fullText = `[DramaFlow Harness] ${payload.title}\n项目：${payload.projectName}\n任务：${payload.runId}\n详情：${payload.message}${
    typeof payload.spentCny === "number"
      ? `\n累计估算：¥${payload.spentCny.toFixed(3)}`
      : ""
  }`;

  if (lower.includes("feishu.cn") || lower.includes("larksuite.com")) {
    return {
      msg_type: "text",
      content: { text: fullText },
    };
  }

  if (lower.includes("dingtalk.com")) {
    return {
      msgtype: "markdown",
      markdown: {
        title: payload.title,
        text: `### ${payload.title}\n- **项目**：${payload.projectName}\n- **任务**：\`${payload.runId}\`\n- **详情**：${payload.message}`,
      },
    };
  }

  if (lower.includes("slack.com")) {
    return {
      text: fullText,
    };
  }

  return {
    source: "dramaflow-harness",
    ...payload,
    timestamp: payload.timestamp ?? new Date().toISOString(),
  };
}

export async function sendHarnessWebhook(
  url: string | undefined,
  payload: HarnessWebhookPayload
): Promise<{ sent: boolean; status?: number; error?: string }> {
  const trimmed = url?.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) {
    return { sent: false, error: "未配置有效 Webhook URL" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(trimmed, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildWebhookBody(trimmed, payload)),
      signal: controller.signal,
    });
    return {
      sent: res.ok,
      status: res.status,
      error: res.ok ? undefined : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}
