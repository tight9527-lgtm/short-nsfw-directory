import { describe, expect, it, afterAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { adaptNovelToProject } from "@/lib/agent/novelAdapter";
import { saveProject } from "@/lib/storage/projects";
import { createCheckpoint, diffCheckpoints } from "@/lib/harness/checkpoints";
import { evaluateEpisode } from "@/lib/harness/evaluator";
import {
  __simulateProcessRestartForTest,
  compareHarnessRuns,
  dryRunHarness,
  getHarnessRunRecord,
  resolveHarnessGate,
  startHarnessRun,
} from "@/lib/harness/runner";
import { readTraceEvents } from "@/lib/harness/trace";
import { dispatchMcpTool } from "@/lib/harness/mcpTools";

const execFileAsync = promisify(execFile);

const NOVEL_EXCERPT = `《凯里雨夜》第一章：老车站重逢
雾气笼罩的南方县城老车站，陈升提着旧布包停在绿漆长椅前。
林婉低声问道：“这趟车晚点了三年，你还等吗？”
陈升抬头望向雨幕：“只要灯还亮着，我就不会走。”`;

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

describe("v0.30 Production Harness Core (Dry-Run, Project Lock, Idempotency, Durable Resume, FFmpeg Freeze/Silent Eval, A/B Compare)", () => {
  const createdFiles: string[] = [];

  afterAll(async () => {
    for (const f of createdFiles) {
      await fs.unlink(f).catch(() => {});
    }
  });

  it("performs zero-cost Dry-Run pre-flight check with director/color-grade resolution and warnings", async () => {
    const adapted = await adaptNovelToProject({
      title: "v030_dryrun_test",
      novelText: NOVEL_EXCERPT,
      genre: "乡村文艺诗意短剧",
      directorStyleId: "bi_gan",
      episodeCount: 2,
      shotsPerEpisode: 2,
      aspectRatio: "16:9",
      enableLipSync: false,
      enableUpscale: false,
    });
    const proj = await saveProject(adapted.project);

    const report = await dryRunHarness({
      projectId: proj.id,
      episodeIds: "all",
      recipe: {
        tier: "draft",
        colorGrade: "director_auto",
        budget: {
          maxCostCny: 0.01,
          maxCostUsd: 0.01,
          maxIterations: 2,
          maxRetriesPerShot: 2,
        },
      },
    });

    expect(report.totalEpisodes).toBe(2);
    expect(report.aspectRatio).toBe("16:9");
    expect(report.directorStyleName).toBe("毕赣");
    expect(report.colorGradeLabel).toContain("潮湿山城青苔梦境");
    expect(report.withinBudget).toBe(false);
    expect(report.warnings.some((w) => w.includes("超过当前预算熔断上限"))).toBe(true);
  });

  it("enforces idempotencyKey deduplication, per-project mutex lock, and survives simulated server restart on HITL gate", async () => {
    const adapted = await adaptNovelToProject({
      title: "v030_durable_resume_test",
      novelText: NOVEL_EXCERPT,
      genre: "乡村文艺诗意短剧",
      directorStyleId: "wong_kar_wai",
      episodeCount: 1,
      shotsPerEpisode: 2,
      aspectRatio: "16:9",
      enableLipSync: false,
      enableUpscale: false,
    });
    const proj = await saveProject(adapted.project);

    const idemKey = `idem_${Date.now()}`;
    const first = await startHarnessRun({
      projectId: proj.id,
      episodeIds: ["ep_01"],
      idempotencyKey: idemKey,
      recipe: {
        tier: "draft",
        passScore: 70,
        gates: ["keyframe_lock"],
        autoExportMp4: true,
        colorGrade: "director_auto",
        budget: {
          maxCostCny: 5.0,
          maxCostUsd: 2.0,
          maxIterations: 2,
          maxRetriesPerShot: 2,
        },
      },
    });

    // Duplicate retry with same idempotencyKey returns identical runId
    const retrySame = await startHarnessRun({
      projectId: proj.id,
      episodeIds: ["ep_01"],
      idempotencyKey: idemKey,
    });
    expect(retrySame.runId).toBe(first.runId);

    // Concurrent launch with different key on same project is blocked by project mutex lock
    await expect(
      startHarnessRun({
        projectId: proj.id,
        episodeIds: ["ep_01"],
        idempotencyKey: `${idemKey}_other`,
      })
    ).rejects.toThrow("已有进行中的 Harness 任务");

    const waiting = await waitForStatus(first.runId, ["waiting_gate", "failed"]);
    expect(waiting?.status).toBe("waiting_gate");

    // Simulate full Node server process restart wiping in-memory activeRuns & waiters!
    __simulateProcessRestartForTest(first.runId);

    // Resolving gate post-restart must durably reload from disk, resume, and complete!
    await resolveHarnessGate(first.runId, {
      decision: "approve",
      note: "重启后恢复放行",
    });

    const completed = await waitForStatus(first.runId, ["completed", "failed"]);
    expect(completed?.status).toBe("completed");
    expect(completed?.resumedCount).toBe(1);
    expect(completed?.deliverables.length).toBe(1);
    expect(completed?.deliverables[0].aspectRatio).toBe("16:9");
    expect(completed?.deliverables[0].colorGradeApplied).toBe("wkw_emerald");
    expect(completed?.telemetry?.nodesExecuted).toBeGreaterThanOrEqual(0);
    expect(completed?.telemetry?.cacheHitRatePct).toBeGreaterThan(0);

    const traces = await readTraceEvents(first.runId);
    expect(traces.some((t) => t.stage === "resume")).toBe(true);
  }, 35_000);

  it("detects frozen video frames & silent audio in FFmpeg Eval, emits switch_hero on iter>=2, and diffs full Tri-Bible checkpoints", async () => {
    const generatedDir = path.join(process.cwd(), "public", "generated");
    await fs.mkdir(generatedDir, { recursive: true });
    const frozenName = `test_v030_frozen_silent_${Date.now()}.mp4`;
    const frozenPath = path.join(generatedDir, frozenName);
    createdFiles.push(frozenPath);

    // Create a 3.0s solid static frame + pure silence MP4 to trigger BOTH freezedetect and volumedetect!
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=0x336699:s=540x960:r=24:d=3.0",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=44100:cl=stereo",
        "-t",
        "3.0",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-shortest",
        frozenPath,
      ],
      { timeout: 15_000, windowsHide: true }
    );

    const adapted = await adaptNovelToProject({
      title: "v030_eval_freeze_test",
      novelText: NOVEL_EXCERPT,
      genre: "乡村文艺诗意短剧",
      directorStyleId: "bi_gan",
      episodeCount: 1,
      shotsPerEpisode: 1,
      aspectRatio: "9:16",
      enableLipSync: false,
      enableUpscale: false,
    });
    const proj = adapted.project;
    const ep = proj.episodes![0];
    const i2v = ep.nodes.find((n) => n.type === "i2v")!;
    i2v.data.output = {
      videoUrl: `/api/media/${frozenName}`,
      durationSec: 3.0,
    };
    const tts = ep.nodes.find((n) => n.type === "tts");
    if (tts && tts.data.nodeType === "tts") {
      tts.data.dialogue = "这句台词对应静音故障音轨";
    }

    const report = await evaluateEpisode({
      project: proj,
      episodeId: ep.id,
      passScore: 85,
      iteration: 2,
      allowHeroEscalation: true,
    });

    expect(report.shots[0].metrics?.ffprobeVerified).toBe(true);
    expect(report.shots[0].metrics?.freezeFrameRatio).toBeGreaterThan(0.65);
    expect(report.shots[0].metrics?.isSilentAudio).toBe(true);
    expect(
      report.actionablePatches.some((p) => p.action === "switch_hero")
    ).toBe(true);

    // Full Tri-Bible Checkpoint Diff (directorStyleId + character + scene)
    const savedA = await saveProject(proj);
    const ckptA = await createCheckpoint(savedA, { tag: "v030_a" });
    savedA.worldContext = {
      ...savedA.worldContext!,
      directorStyleId: "christopher_nolan",
      directorStyleName: "诺兰",
    };
    if (savedA.assets[0]) savedA.assets[0].voiceId = "cosy_male_deep";
    if (savedA.scenes?.[0]) savedA.scenes[0].lighting = "冷钢蓝 IMAX 顶光";
    const savedB = await saveProject(savedA);
    const ckptB = await createCheckpoint(savedB, { tag: "v030_b" });

    const diff = diffCheckpoints(ckptA, ckptB);
    expect(diff.changes.some((c) => c.scope === "worldContext" && c.field === "directorStyleId")).toBe(true);
    expect(diff.changes.some((c) => c.scope === "character" && c.field === "voiceId")).toBe(true);
    expect(diff.changes.some((c) => c.scope === "scene" && c.field === "lighting")).toBe(true);
  }, 25_000);

  it("compares two Harness runs A/B and serves v0.30 MCP dryRun & bible/srt exports", async () => {
    const adapted = await adaptNovelToProject({
      title: "v030_compare_mcp_test",
      novelText: NOVEL_EXCERPT,
      genre: "都市悬疑情感微短剧",
      directorStyleId: "david_fincher",
      episodeCount: 1,
      shotsPerEpisode: 1,
      aspectRatio: "9:16",
      enableLipSync: false,
      enableUpscale: false,
    });
    const proj = await saveProject(adapted.project);

    const runA = await startHarnessRun({
      projectId: proj.id,
      episodeIds: ["ep_01"],
      recipe: { tier: "draft", passScore: 70, autoExportMp4: false },
    });
    const doneA = await waitForStatus(runA.runId, ["completed", "failed"]);
    expect(doneA?.status).toBe("completed");

    const runB = await startHarnessRun({
      projectId: proj.id,
      episodeIds: ["ep_01"],
      recipe: { tier: "hero", passScore: 70, autoExportMp4: false },
    });
    const doneB = await waitForStatus(runB.runId, ["completed", "failed"]);
    expect(doneB?.status).toBe("completed");

    const cmp = await compareHarnessRuns(runA.runId, runB.runId);
    expect(cmp.runA.tier).toBe("draft");
    expect(cmp.runB.tier).toBe("hero");
    expect(cmp.winnerRunId).toBeTruthy();

    // MCP v0.30 enriched calls (still 9 tools!)
    const dryRes = (await dispatchMcpTool("dramaflow_run_harness", {
      projectId: proj.id,
      dryRun: true,
    })) as { dryRun: { totalEpisodes: number } };
    expect(dryRes.dryRun.totalEpisodes).toBe(1);

    const bibleRes = (await dispatchMcpTool("dramaflow_export_master", {
      projectId: proj.id,
      format: "bible",
    })) as { format: string; markdown: string };
    expect(bibleRes.format).toBe("bible");
    expect(bibleRes.markdown).toContain("全剧三合一制片圣经与拍摄手册");
  }, 35_000);
});
