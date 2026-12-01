import { describe, expect, it } from "vitest";
import fs from "fs/promises";
import path from "path";
import {
  getJobRecord,
  listRecentJobs,
  startBackgroundWorkflowJob,
  subscribeToJob,
} from "@/lib/engine/jobManager";
import { saveProject, loadProject } from "@/lib/storage/projects";
import type {
  DramaProject,
  ExecutionSSEEvent,
  RuntimeSettings,
  WorkflowNode,
} from "@/types/workflow";

const SANDBOX_SETTINGS: RuntimeSettings = {
  mode: "sandbox",
  llm: { baseUrl: "", apiKey: "", model: "gpt-4o-mini" },
  comfyui: { serverUrl: "http://127.0.0.1:8188", enabled: false },
  tts: { provider: "local-speech", baseUrl: "", apiKey: "", voice: "", enabled: false },
  cloudVideo: { provider: "ark-seedance", baseUrl: "", apiKey: "", model: "", enabled: false },
};

describe("v0.18 Durable Background Job Persistence & Project Re-Entry Monitoring", () => {
  it("persists background job progress & flushes completed node outputs back to project JSON even without an active browser subscriber", async () => {
    const projectId = `proj_v018_persist_${Date.now().toString(36)}`;
    const node: WorkflowNode = {
      id: "char_v018_1",
      type: "character",
      position: { x: 0, y: 0 },
      data: {
        label: "角色圣经 · @测试角色",
        nodeType: "character",
        status: "idle",
        progress: 0,
        assetId: "asset_v018",
        alias: "测试角色",
        name: "测试角色",
        role: "主角",
        appearance: "写实青年男性",
        outfit: "黑色夹克",
        styleTags: "cinematic",
        loraName: "none",
        voiceId: "male-deep",
        accentColor: "#38BDF8",
      },
    };

    const project: DramaProject = {
      id: projectId,
      name: "持久化测试项目",
      description: "v0.18 persistence test",
      updatedAt: new Date().toISOString(),
      nodes: [node],
      edges: [],
      assets: [],
      episodes: [
        {
          id: "ep_01",
          code: "EP01",
          title: "第1集",
          nodes: [node],
          edges: [],
          updatedAt: new Date().toISOString(),
        },
      ],
      activeEpisodeId: "ep_01",
    };

    await saveProject(project);

    const jobId = startBackgroundWorkflowJob({
      projectId,
      episodeId: "ep_01",
      nodes: [node],
      edges: [],
      assets: [],
      scenes: [],
      scope: "single",
      targetNodeId: "char_v018_1",
      forceRefresh: true,
      settings: SANDBOX_SETTINGS,
    });

    // Simulate user refreshing / re-entering project via subscribeToJob
    const replayed: ExecutionSSEEvent[] = [];
    await new Promise<void>((resolve) => {
      void subscribeToJob(jobId, (ev) => {
        replayed.push(ev);
        if (ev.type === "run:complete" || ev.type === "run:error") {
          resolve();
        }
      });
    });

    expect(replayed.some((e) => e.type === "node:succeeded")).toBe(true);
    expect(replayed.some((e) => e.type === "run:complete")).toBe(true);

    // Verify job record is persisted & queryable by projectId
    const rec = await getJobRecord(jobId);
    expect(rec?.status).toBe("completed");
    expect(rec?.completedNodes).toBeGreaterThanOrEqual(1);

    const listed = await listRecentJobs(projectId);
    expect(listed.some((j) => j.jobId === jobId)).toBe(true);

    // Wait briefly for project flush in finally block
    await new Promise((r) => setTimeout(r, 150));
    const reloaded = await loadProject(projectId);
    const savedNode = reloaded.nodes.find((n) => n.id === "char_v018_1");
    expect(savedNode?.data.status).toBe("succeeded");
    expect(savedNode?.data.output?.imageUrl).toMatch(/^\/api\/media\/char_/);

    // Cleanup test project & job files
    await fs.unlink(path.join(process.cwd(), "data", "projects", `${projectId}.json`)).catch(() => {});
    await fs.unlink(path.join(process.cwd(), "data", "jobs", `${jobId}.json`)).catch(() => {});
  });

  it("heals orphaned 'running' jobs left on disk after a server restart", async () => {
    const orphanId = `job_orphan_${Date.now().toString(36)}`;
    const orphanPath = path.join(process.cwd(), "data", "jobs", `${orphanId}.json`);
    await fs.mkdir(path.dirname(orphanPath), { recursive: true });
    const oldTime = new Date(Date.now() - 60_000).toISOString();
    await fs.writeFile(
      orphanPath,
      JSON.stringify({
        jobId: orphanId,
        projectId: "proj_orphan_test",
        episodeId: "ep_01",
        scope: "all",
        mode: "live",
        status: "running",
        createdAt: oldTime,
        updatedAt: oldTime,
        totalNodes: 5,
        events: [],
      }),
      "utf-8"
    );

    try {
      const rec = await getJobRecord(orphanId);
      expect(rec?.status).toBe("failed");
      expect(rec?.error).toContain("重启");
    } finally {
      await fs.unlink(orphanPath).catch(() => {});
    }
  });
});
