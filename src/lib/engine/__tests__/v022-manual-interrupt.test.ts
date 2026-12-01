import { describe, expect, it } from "vitest";
import { executeWorkflowDAG } from "@/lib/engine/executor";
import {
  cancelBackgroundWorkflowJob,
  getJobRecord,
  startBackgroundWorkflowJob,
} from "@/lib/engine/jobManager";
import type {
  ExecutionSSEEvent,
  RuntimeSettings,
  WorkflowNode,
} from "@/types/workflow";

const SANDBOX_SETTINGS: RuntimeSettings = {
  mode: "sandbox",
  llm: { baseUrl: "", apiKey: "", model: "gpt-4o-mini" },
  comfyui: { serverUrl: "http://127.0.0.1:8188", enabled: false },
  tts: {
    provider: "local-speech",
    baseUrl: "",
    apiKey: "",
    voice: "",
    enabled: false,
  },
  cloudVideo: {
    provider: "ark-seedance",
    baseUrl: "",
    apiKey: "",
    model: "",
    enabled: false,
  },
  resilience: {
    comfyMaxConcurrency: 1,
    enableFallbackChain: true,
    webhookUrl: "",
  },
};

function makeSimpleNodes(): WorkflowNode[] {
  return [
    {
      id: "n_script",
      type: "script",
      position: { x: 0, y: 0 },
      data: {
        label: "剧本节点",
        nodeType: "script",
        status: "idle",
        progress: 0,
        genre: "都市悬疑",
        storyInput: "雨夜街头对峙，主角冷静反击。",
        shotCount: 2,
      },
    },
    {
      id: "n_t2i",
      type: "t2i",
      position: { x: 300, y: 0 },
      data: {
        label: "关键帧节点",
        nodeType: "t2i",
        status: "idle",
        progress: 0,
        shotIndex: 1,
        prompt: "雨夜街头写实电影画面",
        negativePrompt: "lowres",
        model: "sandbox-flux",
        aspectRatio: "9:16",
        seed: 1001,
        steps: 12,
        loraStrength: 0.8,
      },
    },
  ];
}

describe("v0.22 Manual Interrupt & Cancellation for One-Click Production & DAG Jobs", () => {
  it("immediately halts executeWorkflowDAG when AbortSignal is aborted before scheduling levels", async () => {
    const controller = new AbortController();
    controller.abort("manual_cancel");
    const events: ExecutionSSEEvent[] = [];

    await expect(
      executeWorkflowDAG({
        nodes: makeSimpleNodes(),
        edges: [
          {
            id: "e1",
            source: "n_script",
            sourceHandle: "out_shots",
            target: "n_t2i",
            targetHandle: "in_text",
            data: { portType: "text" },
          },
        ],
        assets: [],
        scenes: [],
        scope: "all",
        settings: SANDBOX_SETTINGS,
        signal: controller.signal,
        onEvent: (ev) => events.push(ev),
      })
    ).rejects.toThrow("手动中断");

    expect(events.some((e) => e.type === "node:succeeded")).toBe(false);
    expect(events.some((e) => e.type === "run:complete")).toBe(false);
  });

  it("cancels a running durable background job via cancelBackgroundWorkflowJob and persists terminal interrupted state", async () => {
    const jobId = startBackgroundWorkflowJob({
      projectId: "proj_cancel_smoke",
      episodeId: "ep_01",
      nodes: makeSimpleNodes(),
      edges: [
        {
          id: "e1",
          source: "n_script",
          sourceHandle: "out_shots",
          target: "n_t2i",
          targetHandle: "in_text",
          data: { portType: "text" },
        },
      ],
      assets: [],
      scenes: [],
      scope: "all",
      forceRefresh: true,
      settings: SANDBOX_SETTINGS,
    });

    const cancelRes = await cancelBackgroundWorkflowJob(jobId);
    expect(cancelRes.cancelled).toBe(true);
    expect(cancelRes.record?.status).toBe("failed");
    expect(cancelRes.record?.error).toContain("手动中断");

    const fetched = await getJobRecord(jobId);
    expect(fetched?.status).toBe("failed");
    expect(fetched?.error).toContain("手动中断");
  });
});
