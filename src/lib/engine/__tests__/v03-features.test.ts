import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  getRoomPeerCount,
  joinCollabRoom,
  publishYjsUpdate,
  updatePeerAwareness,
  type CollabServerEvent,
} from "@/lib/collab/roomBroker";
import { buildCloudVideoPayload } from "@/lib/engine/adapters/cloud-video";
import {
  DEFAULT_DEPLOY_CONFIG,
  generateLightCCBootstrapSh,
  generateLightCCDockerfile,
  generateLightCCModelPathsYaml,
  generateLightCCTunnelScript,
  generateModalWorkerPy,
  generateRunPodDockerfile,
  generateRunPodHandler,
} from "@/lib/deploy/generators";
import { computeWorkflowCostReport } from "@/lib/engine/cost";
import { WORKFLOW_TEMPLATES } from "@/lib/storage/templates";
import type { I2VNodeData } from "@/types/workflow";

describe("v0.3 Yjs CRDT collab, Cloud Video adapters, and Serverless GPU deploy generators", () => {
  it("converges concurrent Yjs CRDT edits cleanly across two documents", () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();

    const mapA = docA.getMap<string>("nodes");
    const mapB = docB.getMap<string>("nodes");

    mapA.set("node_1", JSON.stringify({ id: "node_1", x: 100 }));
    mapB.set("node_2", JSON.stringify({ id: "node_2", x: 300 }));

    // Exchange state updates bidirectionally
    const updateA = Y.encodeStateAsUpdate(docA);
    const updateB = Y.encodeStateAsUpdate(docB);
    Y.applyUpdate(docB, updateA);
    Y.applyUpdate(docA, updateB);

    expect(mapA.get("node_1")).toBe(mapB.get("node_1"));
    expect(mapA.get("node_2")).toBe(mapB.get("node_2"));
    expect(mapA.size).toBe(2);
    expect(mapB.size).toBe(2);
  });

  it("broadcasts presence and Yjs updates across peers in a collab room", () => {
    const roomId = `room_test_${Date.now()}`;
    const eventsA: CollabServerEvent[] = [];
    const eventsB: CollabServerEvent[] = [];

    const leaveA = joinCollabRoom({
      roomId,
      clientId: "peer_a",
      name: "导演-A",
      color: "#A855F7",
      send: (e) => eventsA.push(e),
    });
    const leaveB = joinCollabRoom({
      roomId,
      clientId: "peer_b",
      name: "美术-B",
      color: "#F59E0B",
      send: (e) => eventsB.push(e),
    });

    expect(getRoomPeerCount(roomId)).toBe(2);

    updatePeerAwareness({
      roomId,
      clientId: "peer_a",
      name: "导演-A",
      color: "#A855F7",
      cursor: { x: 420, y: 180 },
      selectedNodeId: "i2v_s1",
    });

    publishYjsUpdate({
      roomId,
      senderId: "peer_a",
      updateBase64: "AQID",
    });

    expect(eventsB.some((e) => e.type === "collab:update" && e.updateBase64 === "AQID")).toBe(
      true
    );
    expect(
      eventsB.some(
        (e) =>
          e.type === "collab:presence" &&
          e.peers.some((p) => p.clientId === "peer_a" && p.selectedNodeId === "i2v_s1")
      )
    ).toBe(true);

    leaveA();
    leaveB();
    expect(getRoomPeerCount(roomId)).toBe(0);
  });

  it("builds valid Volcengine Ark Seedance and Kling cloud video payloads", () => {
    const sampleI2V: I2VNodeData = {
      label: "S1",
      nodeType: "i2v",
      status: "idle",
      progress: 0,
      shotIndex: 1,
      prompt: "雨夜回眸",
      model: "cloud-api",
      cameraMove: "推镜",
      durationSec: 5,
      fps: 24,
      seed: 123,
      useLightningLora: true,
    };

    const ark = buildCloudVideoPayload({
      settings: {
        provider: "ark-seedance",
        baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
        apiKey: "test",
        model: "doubao-seedance-1-0-pro-250528",
        enabled: true,
      },
      data: sampleI2V,
      compiledPrompt: "林风 雨夜天台",
      durationSec: 5,
      startImageUrl: "https://cdn.example.com/start.png",
    });
    expect(ark.endpoint).toBe(
      "https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks"
    );
    expect((ark.body.content as Array<unknown>).length).toBe(2);

    const kling = buildCloudVideoPayload({
      settings: {
        provider: "kling",
        baseUrl: "https://api.klingai.com",
        apiKey: "test",
        model: "kling-v2-master",
        enabled: true,
      },
      data: sampleI2V,
      compiledPrompt: "林风 雨夜天台",
      durationSec: 5,
      startImageUrl: "https://cdn.example.com/start.png",
    });
    expect(kling.endpoint).toBe("https://api.klingai.com/v1/videos/image2video");
    expect(kling.body.model_name).toBe("kling-v2-master");
  });

  it("generates customized LightCC (光算云), RunPod, and Modal serverless GPU configs", () => {
    const cfg = {
      ...DEFAULT_DEPLOY_CONFIG,
      gpuTier: "A100_80GB" as const,
      quantization: "gguf_q5" as const,
      idleTimeoutSec: 600,
      volumeName: "my-drama-vol",
      lightccDataDir: "/data/custom_lightcc",
      lightccUseCnMirror: true,
      lightccVramMode: "lowvram" as const,
      lightccSshHost: "gpu-sh01.lightcc.cloud",
      lightccSshPort: 31022,
    };

    const lightccBoot = generateLightCCBootstrapSh(cfg);
    const lightccYaml = generateLightCCModelPathsYaml(cfg);
    const lightccTunnel = generateLightCCTunnelScript(cfg);
    const lightccDocker = generateLightCCDockerfile(cfg);

    expect(lightccBoot).toContain("https://lightcc.cloud/");
    expect(lightccBoot).toContain("https://hf-mirror.com");
    expect(lightccBoot).toContain("/data/custom_lightcc");
    expect(lightccBoot).toContain("--lowvram");
    expect(lightccYaml).toContain("base_path: /data/custom_lightcc/models/");
    expect(lightccTunnel).toContain("root@gpu-sh01.lightcc.cloud -p 31022");
    expect(lightccDocker).toContain("pypi.tuna.tsinghua.edu.cn");

    const docker = generateRunPodDockerfile(cfg);
    const handler = generateRunPodHandler(cfg);
    const modal = generateModalWorkerPy(cfg);

    expect(docker).toContain("wan2.2_i2v_14B_Q5_K_M.gguf");
    expect(docker).toContain("my-drama-vol");
    expect(handler).toContain("runpod.serverless.start");
    expect(modal).toContain('gpu="A100-80GB"');
    expect(modal).toContain("scaledown_window=600");
  });

  it("calculates LightCC CNY per-second cost alongside RunPod USD", () => {
    const proj = WORKFLOW_TEMPLATES[0].build("lightcc_cost");
    const report = computeWorkflowCostReport(proj.nodes);
    expect(report.lightccDirtyCny).toBeGreaterThan(0);
    expect(report.lightccIfAll20StepCny).toBeGreaterThan(report.lightccDirtyCny);
  });
});
