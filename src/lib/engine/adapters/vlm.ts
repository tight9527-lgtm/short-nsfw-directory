import fs from "fs/promises";
import path from "path";
import { z } from "zod";
import type { NodeOutputPayload, RuntimeSettings } from "@/types/workflow";
import { resolveLocalMediaPath } from "@/lib/engine/cache";

const VlmQcSchema = z.object({
  score: z.number().min(0).max(100),
  passed: z.boolean().optional(),
  notes: z.string().min(1),
});

async function loadImageAsDataUrl(url?: string): Promise<string | null> {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  const localPath = resolveLocalMediaPath(url);
  if (!localPath) return null;
  const ext = path.extname(localPath).toLowerCase();
  if (![".jpg", ".jpeg", ".png", ".webp"].includes(ext)) return null;
  try {
    const bytes = await fs.readFile(localPath);
    const mime =
      ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    return `data:${mime};base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  }
}

/**
 * Live Multimodal Vision QC adapter calling any OpenAI-compatible Vision endpoint
 * (GPT-4o, Qwen-VL, Gemini OpenAI-compat, etc.) to inspect face/anatomy consistency.
 */
export async function runLiveVLMQualityCheck(params: {
  settings: RuntimeSettings["llm"];
  frameUrl?: string;
  referenceImageUrls?: string[];
  threshold: number;
  attempt: number;
}): Promise<NodeOutputPayload> {
  const { settings, threshold, attempt } = params;
  if (!settings.baseUrl || !settings.apiKey) {
    throw new Error("未配置 OpenAI 兼容多模态 LLM API");
  }

  const contentParts: Array<Record<string, unknown>> = [
    {
      type: "text",
      text: `你是专业 AI 短剧视觉质检总监。请评估生成画面的人脸一致性、手部/身体解剖完整性与光影连续性，按 0-100 打分（及格线 ${threshold}）。严格只输出 JSON：{"score": 88, "passed": true, "notes": "一句中文简评"}`,
    },
  ];

  const mainImg = await loadImageAsDataUrl(params.frameUrl);
  if (mainImg) {
    contentParts.push({ type: "image_url", image_url: { url: mainImg } });
  }
  for (const ref of (params.referenceImageUrls ?? []).slice(0, 2)) {
    const refData = await loadImageAsDataUrl(ref);
    if (refData) {
      contentParts.push({ type: "image_url", image_url: { url: refData } });
    }
  }

  const endpoint = `${settings.baseUrl.replace(/\/$/, "")}/chat/completions`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${settings.apiKey}`,
    },
    body: JSON.stringify({
      model: settings.model,
      temperature: 0.2,
      messages: [{ role: "user", content: contentParts }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Live VLM QC HTTP ${res.status}: ${errText.slice(0, 160)}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const raw = json.choices?.[0]?.message?.content ?? "";
  const match = raw.match(/\{[\s\S]*\}/);
  const parsed = VlmQcSchema.parse(JSON.parse(match ? match[0] : raw));
  const passed = parsed.score >= threshold;

  return {
    summary: passed
      ? `Live VLM 通过 (${parsed.score}分 ≥ ${threshold})`
      : `Live VLM 拦截 (${parsed.score}分 < ${threshold})`,
    qcScore: Math.round(parsed.score),
    qcPassed: passed,
    qcNotes: parsed.notes,
    retried: attempt > 1,
    provider: `live-vlm:${settings.model}`,
    updatedAt: new Date().toISOString(),
  };
}
