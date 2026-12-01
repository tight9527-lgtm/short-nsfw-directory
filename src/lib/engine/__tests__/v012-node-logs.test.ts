import { describe, expect, it } from "vitest";
import { executeWorkflowDAG } from "@/lib/engine/executor";
import { createDefaultProject } from "@/lib/storage/projects";
import type { ExecutionSSEEvent, RuntimeSettings, T2INodeData } from "@/types/workflow";

const SANDBOX_SETTINGS: RuntimeSettings = {
  mode: "sandbox",
  llm: { baseUrl: "", apiKey: "", model: "gpt-4o-mini" },
  comfyui: { serverUrl: "http://127.0.0.1:8188", enabled: false },
  tts: { provider: "openai-tts", baseUrl: "", apiKey: "", voice: "alloy", enabled: false },
  cloudVideo: {
    provider: "ark-seedance",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    apiKey: "",
    model: "doubao-seedance-1-0-pro-250528",
    enabled: false,
  },
};

describe("v0.12 Node Execution Structured Logging & Troubleshooting Diagnostics", () => {
  it("emits structured node:log events across inputs, bible, cache, adapter, and output stages", async () => {
    const proj = createDefaultProject();
    const t2iNode = proj.nodes.find((n) => n.type === "t2i")!;
    const events: ExecutionSSEEvent[] = [];

    await executeWorkflowDAG({
      nodes: proj.nodes,
      edges: proj.edges,
      assets: proj.assets,
      scenes: proj.scenes,
      worldContext: proj.worldContext,
      scope: "single",
      targetNodeId: t2iNode.id,
      settings: SANDBOX_SETTINGS,
      forceRefresh: true,
      onEvent: (ev) => events.push(ev),
    });

    const nodeLogs = events.filter(
      (e) => e.type === "node:log" && e.nodeId === t2iNode.id && e.log
    );
    const stages = nodeLogs.map((e) => e.log!.stage);

    expect(stages).toContain("inputs");
    expect(stages).toContain("cache");
    expect(stages).toContain("adapter");
    expect(stages).toContain("output");

    const outputLog = nodeLogs.find((e) => e.log!.stage === "output");
    expect(outputLog?.log?.level).toBe("success");
    expect(outputLog?.log?.detail?.contentHash).toBeTruthy();
    expect(typeof outputLog?.log?.detail?.executionMs).toBe("number");
  });

  it("emits actionable errorHint, errorStack, and error stage node:log when a node fails guardrail", async () => {
    const proj = createDefaultProject();
    const t2iNode = proj.nodes.find((n) => n.type === "t2i")!;
    (t2iNode.data as T2INodeData).prompt = "明星换脸 deepfake real person test";

    const events: ExecutionSSEEvent[] = [];
    await executeWorkflowDAG({
      nodes: proj.nodes,
      edges: proj.edges,
      assets: proj.assets,
      scenes: proj.scenes,
      worldContext: proj.worldContext,
      scope: "single",
      targetNodeId: t2iNode.id,
      settings: SANDBOX_SETTINGS,
      forceRefresh: true,
      onEvent: (ev) => events.push(ev),
    });

    const guardrailLog = events.find(
      (e) => e.type === "node:log" && e.nodeId === t2iNode.id && e.log?.stage === "guardrail"
    );
    const failedEvent = events.find(
      (e) => e.type === "node:failed" && e.nodeId === t2iNode.id
    );

    expect(guardrailLog?.log?.level).toBe("error");
    expect(failedEvent).toBeDefined();
    expect(failedEvent?.errorHint).toContain("合规安全护栏");
    expect(failedEvent?.errorStack).toBeTruthy();
  });
});
