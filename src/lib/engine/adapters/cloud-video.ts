import fs from "fs/promises";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import type {
  I2VNodeData,
  NodeOutputPayload,
  RuntimeSettings,
} from "@/types/workflow";

const execFileAsync = promisify(execFile);
const GENERATED_DIR = path.join(process.cwd(), "public", "generated");

export interface CloudVideoRequestPayload {
  provider: RuntimeSettings["cloudVideo"]["provider"];
  endpoint: string;
  body: Record<string, unknown>;
}

/**
 * Pure request builder translating DramaFlow I2V node data into provider-specific REST payloads:
 * - Volcengine Ark / Seedance (Contents Generation Tasks API)
 * - Kling AI (Image2Video API)
 * - Generic OpenAI/Fal-compatible Video Aggregator
 */
export function buildCloudVideoPayload(params: {
  settings: RuntimeSettings["cloudVideo"];
  data: I2VNodeData;
  compiledPrompt: string;
  durationSec: number;
  startImageUrl?: string;
}): CloudVideoRequestPayload {
  const { settings, data, compiledPrompt, durationSec, startImageUrl } = params;
  const base = settings.baseUrl.replace(/\/$/, "");
  const fullPrompt = `${compiledPrompt}，运镜方式：${data.cameraMove}`;

  if (settings.provider === "ark-seedance") {
    const content: Array<Record<string, unknown>> = [
      {
        type: "text",
        text: `${fullPrompt} --ratio 9:16 --dur ${Math.round(durationSec)}`,
      },
    ];
    if (startImageUrl && /^https?:\/\//i.test(startImageUrl)) {
      content.push({
        type: "image_url",
        image_url: { url: startImageUrl },
      });
    }
    return {
      provider: "ark-seedance",
      endpoint: `${base}/contents/generations/tasks`,
      body: {
        model: settings.model || "doubao-seedance-1-0-pro-250528",
        content,
      },
    };
  }

  if (settings.provider === "kling") {
    return {
      provider: "kling",
      endpoint: `${base}/v1/videos/image2video`,
      body: {
        model_name: settings.model || "kling-v2-master",
        prompt: fullPrompt,
        negative_prompt: "blurry, distorted face, extra limbs",
        image: startImageUrl ?? "",
        duration: durationSec > 5 ? "10" : "5",
        mode: data.useLightningLora ? "std" : "pro",
        aspect_ratio: "9:16",
      },
    };
  }

  return {
    provider: "generic",
    endpoint: `${base}/videos/generations`,
    body: {
      model: settings.model || "video-gen-v1",
      prompt: fullPrompt,
      image_url: startImageUrl,
      duration: durationSec,
      fps: data.fps,
      seed: data.seed,
    },
  };
}

/**
 * Executes a live commercial cloud video generation request, polls until completion,
 * downloads the MP4 locally into public/generated/, and extracts the last frame.
 */
export async function runCloudVideoGeneration(params: {
  settings: RuntimeSettings["cloudVideo"];
  data: I2VNodeData;
  compiledPrompt: string;
  matchedAliases: string[];
  loras: string[];
  durationSec: number;
  startImageUrl?: string;
  audioUrl?: string;
  contentHash: string;
  onProgress?: (pct: number) => void;
}): Promise<NodeOutputPayload> {
  const { settings, data, compiledPrompt, durationSec, contentHash } = params;
  if (!settings.baseUrl || !settings.apiKey) {
    throw new Error("未配置商业视频模型 API 的 Base URL 或 API Key");
  }

  const reqSpec = buildCloudVideoPayload({
    settings,
    data,
    compiledPrompt,
    durationSec,
    startImageUrl: params.startImageUrl,
  });

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${settings.apiKey}`,
  };

  const submitRes = await fetch(reqSpec.endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(reqSpec.body),
  });

  if (!submitRes.ok) {
    const errText = await submitRes.text();
    throw new Error(
      `Cloud Video (${settings.provider}) 提交失败 (${submitRes.status}): ${errText.slice(0, 180)}`
    );
  }

  const submitJson = (await submitRes.json()) as Record<string, unknown>;
  const taskId =
    (submitJson.id as string | undefined) ??
    ((submitJson.data as Record<string, unknown> | undefined)?.task_id as
      | string
      | undefined);

  let remoteVideoUrl =
    (submitJson.video_url as string | undefined) ??
    ((submitJson.content as Record<string, unknown> | undefined)?.video_url as
      | string
      | undefined);

  params.onProgress?.(25);

  // Poll async task if remoteVideoUrl not returned immediately
  if (!remoteVideoUrl && taskId) {
    const base = settings.baseUrl.replace(/\/$/, "");
    const pollUrl =
      settings.provider === "ark-seedance"
        ? `${base}/contents/generations/tasks/${taskId}`
        : settings.provider === "kling"
          ? `${base}/v1/videos/image2video/${taskId}`
          : `${base}/videos/generations/${taskId}`;

    const deadline = Date.now() + 240_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 3000));
      const pollRes = await fetch(pollUrl, { headers });
      if (!pollRes.ok) continue;
      const pollData = (await pollRes.json()) as Record<string, unknown>;
      const status = String(
        pollData.status ??
          (pollData.data as Record<string, unknown> | undefined)?.task_status ??
          ""
      ).toLowerCase();

      if (status === "failed" || status === "error") {
        throw new Error(`云端视频任务失败 (${taskId})`);
      }

      const contentObj = pollData.content as Record<string, unknown> | undefined;
      const dataObj = pollData.data as Record<string, unknown> | undefined;
      const taskResult = dataObj?.task_result as
        | { videos?: Array<{ url?: string }> }
        | undefined;

      remoteVideoUrl =
        (contentObj?.video_url as string | undefined) ??
        taskResult?.videos?.[0]?.url ??
        (pollData.video_url as string | undefined);

      if (remoteVideoUrl) break;
      params.onProgress?.(60);
    }
  }

  if (!remoteVideoUrl) {
    throw new Error(`云端视频生成超时或未返回视频地址 (provider=${settings.provider})`);
  }

  // Download MP4 locally so media stays persistent
  await fs.mkdir(GENERATED_DIR, { recursive: true });
  const dlRes = await fetch(remoteVideoUrl);
  if (!dlRes.ok) {
    throw new Error(`下载云端生成视频失败 (${dlRes.status})`);
  }

  const fileName = `cloud_${contentHash.slice(0, 12)}.mp4`;
  const lastFrameName = `cloud_last_${contentHash.slice(0, 12)}.jpg`;
  const localMp4Path = path.join(GENERATED_DIR, fileName);
  const lastFramePath = path.join(GENERATED_DIR, lastFrameName);
  await fs.writeFile(localMp4Path, Buffer.from(await dlRes.arrayBuffer()));

  let lastFrameUrl: string | undefined;
  try {
    await execFileAsync(
      "ffmpeg",
      ["-y", "-sseof", "-0.12", "-i", localMp4Path, "-vframes", "1", "-q:v", "3", lastFramePath],
      { timeout: 10_000 }
    );
    lastFrameUrl = `/api/media/${lastFrameName}`;
  } catch {
    // optional
  }

  params.onProgress?.(100);

  return {
    summary: `Cloud ${settings.provider} 成片完成 (${durationSec}s)`,
    videoUrl: `/api/media/${fileName}`,
    posterUrl: params.startImageUrl ?? lastFrameUrl,
    lastFrameUrl,
    imageUrl: lastFrameUrl ?? params.startImageUrl,
    audioUrl: params.audioUrl,
    durationSec,
    compiledPrompt,
    matchedAliases: params.matchedAliases,
    loras: params.loras,
    provider: `live:${settings.provider}`,
    updatedAt: new Date().toISOString(),
  };
}
