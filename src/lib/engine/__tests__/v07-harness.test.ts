import { describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import path from "node:path";
import { adaptNovelToProject } from "@/lib/agent/novelAdapter";
import { saveProject, loadProject } from "@/lib/storage/projects";
import {
  createCheckpoint,
  diffCheckpoints,
  restoreCheckpoint,
} from "@/lib/harness/checkpoints";
import { evaluateEpisode } from "@/lib/harness/evaluator";
import {
  getHarnessRunRecord,
  resolveHarnessGate,
  startHarnessRun,
} from "@/lib/harness/runner";
import { readTraceEvents } from "@/lib/harness/trace";

const NOVEL_EXCERPT = `《暗潮回响》第一章：天台对峙
暴雨倾盆的霓虹夜，沈青鸢站在金融塔天台边，冷冷盯着缓步走来的顾沉舟。
顾沉舟低声道：“三年前的契约，今晚我来画上句号。”
沈青鸢举起加密芯片回应：“除非你把真相全部说出来！”`;

async function waitForStatus(
  runId: string,
  targets: string[],
  timeoutMs = 25_000
) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const rec = await getHarnessRunRecord(runId);
    if (rec && targets.includes(rec.status)) return rec;
    await new Promise((r) => setTimeout(r, 150));
  }
  return getHarnessRunRecord(runId);
}

describe("v0.7 Short-Drama Harness (Eval, Autonomous Loop, Budget Guard, HITL Gate, Checkpoints, MCP)", () => {
  it("runs full autonomous closed-loop across 2 episodes with cross-episode memory, Eval, and master MP4 export", async () => {
    const adapted = await adaptNovelToProject({
      title: "暗潮回响_Harness测试",
      novelText: NOVEL_EXCERPT,
      genre: "都市悬疑情感微短剧",
      episodeCount: 2,
      shotsPerEpisode: 2,
      aspectRatio: "9:16",
      enableLipSync: false,
      enableUpscale: false,
    });

    // Intentionally strip @character/#scene mentions on EP01 S1 T2I to trigger autonomous Eval -> Auto-Patch self-repair!
    const ep1 = adapted.project.episodes![0];
    const t2iNode = ep1.nodes.find((n) => n.type === "t2i");
    if (t2iNode && t2iNode.data.nodeType === "t2i") {
      t2iNode.data.prompt = "模糊的雨夜背影镜头";
    }
    await saveProject(adapted.project);

    const started = await startHarnessRun({
      projectId: adapted.project.id,
      episodeIds: "all",
      recipe: {
        tier: "draft",
        passScore: 85,
        gates: [],
        autoExportMp4: true,
        budget: {
          maxCostCny: 5.0,
          maxCostUsd: 2.0,
          maxIterations: 3,
          maxRetriesPerShot: 3,
        },
      },
    });

    const finished = await waitForStatus(started.runId, ["completed", "failed"]);
    expect(finished?.status).toBe("completed");
    expect(finished?.deliverables.length).toBe(2);
    expect(finished?.deliverables[0].mp4Url).toMatch(/^\/api\/media\/exports\/.*\.mp4$/);
    expect(finished?.deliverables[1].mp4Url).toMatch(/^\/api\/media\/exports\/.*\.mp4$/);
    expect(finished?.checkpointIds.length).toBeGreaterThanOrEqual(2);

    const trace = await readTraceEvents(started.runId);
    expect(trace.some((e) => e.stage === "eval")).toBe(true);
    expect(trace.some((e) => e.stage === "memory_handoff")).toBe(true);
    expect(trace.some((e) => e.stage === "export")).toBe(true);

    // Cross-episode memory persisted on project
    const updatedProj = await loadProject(adapted.project.id);
    expect(updatedProj.episodeMemories?.length).toBe(2);

    // Standalone Eval on EP01 verifies real ffprobe metrics
    const report = await evaluateEpisode({
      project: updatedProj,
      episodeId: ep1.id,
      passScore: 82,
    });
    expect(report.shotCount).toBe(2);
    expect(report.shots[0].metrics?.ffprobeVerified).toBe(true);
    expect(report.overallScore).toBeGreaterThanOrEqual(80);
  }, 35_000);

  it("pauses on Budget Guard when cost cap is exceeded and resumes after budget increase", async () => {
    const adapted = await adaptNovelToProject({
      title: "预算熔断测试",
      novelText: NOVEL_EXCERPT,
      genre: "都市悬疑情感微短剧",
      episodeCount: 1,
      shotsPerEpisode: 2,
      aspectRatio: "9:16",
      enableLipSync: false,
      enableUpscale: false,
    });
    await saveProject(adapted.project);

    const started = await startHarnessRun({
      projectId: adapted.project.id,
      episodeIds: ["ep_01"],
      recipe: {
        tier: "draft",
        passScore: 75,
        gates: [],
        autoExportMp4: false,
        budget: {
          maxCostCny: 0.001, // Intentionally tiny to trigger hard budget pause!
          maxCostUsd: 0.0001,
          maxIterations: 1,
          maxRetriesPerShot: 1,
        },
      },
    });

    const paused = await waitForStatus(started.runId, ["paused_budget", "completed", "failed"]);
    expect(paused?.status).toBe("paused_budget");
    expect(paused?.budgetPauseReason).toContain("超出硬预算上限");

    await resolveHarnessGate(started.runId, {
      decision: "increase_budget",
      extraBudgetCny: 5.0,
    });

    const completed = await waitForStatus(started.runId, ["completed", "failed"]);
    expect(completed?.status).toBe("completed");
  }, 25_000);

  it("pauses on HITL keyframe_lock gate and completes after director approval", async () => {
    const adapted = await adaptNovelToProject({
      title: "HITL门禁测试",
      novelText: NOVEL_EXCERPT,
      genre: "都市悬疑情感微短剧",
      episodeCount: 1,
      shotsPerEpisode: 2,
      aspectRatio: "9:16",
      enableLipSync: false,
      enableUpscale: false,
    });
    await saveProject(adapted.project);

    const started = await startHarnessRun({
      projectId: adapted.project.id,
      episodeIds: ["ep_01"],
      recipe: {
        tier: "draft",
        passScore: 75,
        gates: ["keyframe_lock"],
        autoExportMp4: false,
        budget: {
          maxCostCny: 5.0,
          maxCostUsd: 2.0,
          maxIterations: 2,
          maxRetriesPerShot: 2,
        },
      },
    });

    const waiting = await waitForStatus(started.runId, ["waiting_gate", "failed"]);
    expect(waiting?.status).toBe("waiting_gate");
    expect(waiting?.pendingGate?.gate).toBe("keyframe_lock");

    await resolveHarnessGate(started.runId, {
      decision: "approve",
      note: "构图达标，放行",
    });

    const completed = await waitForStatus(started.runId, ["completed", "failed"]);
    expect(completed?.status).toBe("completed");
  }, 25_000);

  it("creates checkpoints, computes Prompt/Seed diffs, and restores previous state cleanly", async () => {
    const adapted = await adaptNovelToProject({
      title: "快照回滚测试",
      novelText: NOVEL_EXCERPT,
      genre: "都市悬疑情感微短剧",
      episodeCount: 1,
      shotsPerEpisode: 2,
      aspectRatio: "9:16",
      enableLipSync: false,
      enableUpscale: false,
    });
    const proj = await saveProject(adapted.project);
    const ckptA = await createCheckpoint(proj, { tag: "v1_orig" });

    const t2i = proj.nodes.find((n) => n.type === "t2i");
    const origPrompt = t2i && t2i.data.nodeType === "t2i" ? t2i.data.prompt : "";
    if (t2i && t2i.data.nodeType === "t2i") {
      t2i.data.prompt = "已修改的新分镜提示词";
      t2i.data.seed = 987654;
    }
    const savedB = await saveProject(proj);
    const ckptB = await createCheckpoint(savedB, { tag: "v2_edited" });

    const diff = diffCheckpoints(ckptA, ckptB);
    expect(diff.changes.some((c) => c.field === "prompt")).toBe(true);
    expect(diff.changes.some((c) => c.field === "seed" && c.after === "987654")).toBe(true);

    const restored = await restoreCheckpoint(proj.id, ckptA.checkpointId);
    const restoredT2i = restored.nodes.find((n) => n.id === t2i?.id);
    expect(
      restoredT2i && restoredT2i.data.nodeType === "t2i"
        ? restoredT2i.data.prompt
        : ""
    ).toBe(origPrompt);
  });

  it("handshakes over stdio JSON-RPC 2.0 with scripts/dramaflow-mcp.mjs and lists 8 tools", async () => {
    const scriptPath = path.join(process.cwd(), "scripts", "dramaflow-mcp.mjs");
    const child = spawn(process.execPath, [scriptPath], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    const responses: Array<Record<string, unknown>> = [];
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error("MCP handshake timeout"));
      }, 6000);

      let buf = "";
      child.stdout.on("data", (chunk) => {
        buf += chunk.toString("utf-8");
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          responses.push(JSON.parse(line));
          if (responses.length >= 2) {
            clearTimeout(timer);
            child.kill();
            resolve();
          }
        }
      });

      child.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })}\n`
      );
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })}\n`
      );
    });

    const initRes = responses[0]?.result as { serverInfo?: { name?: string } };
    const listRes = responses[1]?.result as { tools?: Array<{ name: string }> };
    expect(initRes?.serverInfo?.name).toBe("dramaflow-harness");
    expect(listRes?.tools?.length).toBe(9);
    expect(listRes?.tools?.map((t) => t.name)).toContain("dramaflow_run_harness");
    expect(listRes?.tools?.map((t) => t.name)).toContain("dramaflow_library");
  });
});
