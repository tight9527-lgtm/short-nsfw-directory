import { describe, expect, it } from "vitest";
import { computeWorkflowCostReport } from "../cost";
import { parseCustomComfyTemplate } from "../adapters/comfyui";
import { WORKFLOW_TEMPLATES } from "@/lib/storage/templates";
import { buildAssSubtitles } from "@/lib/export/ffmpeg";
import { hasCycle } from "@/lib/dag/compiler";

describe("v0.2 templates, cost estimator, custom ComfyUI parser, and ASS subtitles", () => {
  it("all 4 workflow templates build valid acyclic DAGs with character assets", () => {
    expect(WORKFLOW_TEMPLATES).toHaveLength(4);
    for (const tpl of WORKFLOW_TEMPLATES) {
      const proj = tpl.build(`test_${tpl.meta.id}`);
      expect(proj.nodes.length).toBeGreaterThanOrEqual(6);
      expect(proj.assets.length).toBeGreaterThanOrEqual(1);
      expect(hasCycle(proj.nodes, proj.edges)).toBe(false);
    }
  });

  it("computes RunPod Lightning vs 20-step savings and SHA-256 cache savings accurately", () => {
    const proj = WORKFLOW_TEMPLATES[0].build("cost_test");
    const initial = computeWorkflowCostReport(proj.nodes);

    expect(initial.dirtyNodes).toBe(proj.nodes.length);
    expect(initial.cachedNodes).toBe(0);
    expect(initial.runpodDirtyUsd).toBeGreaterThan(0);
    expect(initial.runpodIfAll20StepUsd).toBeGreaterThan(initial.runpodDirtyUsd);
    expect(initial.commercialApiDirtyUsd).toBeGreaterThan(initial.runpodDirtyUsd);

    // Mark half the nodes cached
    const halfCached = proj.nodes.map((n, i) =>
      i % 2 === 0 ? { ...n, data: { ...n.data, status: "cached" as const } } : n
    );
    const afterCache = computeWorkflowCostReport(halfCached);
    expect(afterCache.cachedNodes).toBeGreaterThan(0);
    expect(afterCache.runpodCachedSavedUsd).toBeGreaterThan(0);
    expect(afterCache.runpodDirtyUsd).toBeLessThan(initial.runpodDirtyUsd);
  });

  it("parses valid custom ComfyUI JSON and safely falls back on invalid JSON", () => {
    const fallback = { "1": { class_type: "Fallback" } };
    expect(parseCustomComfyTemplate("", fallback)).toEqual(fallback);
    expect(parseCustomComfyTemplate("{broken json", fallback)).toEqual(fallback);
    expect(
      parseCustomComfyTemplate('{"99":{"class_type":"CustomNode"}}', fallback)
    ).toEqual({ "99": { class_type: "CustomNode" } });
  });

  it("generates timed ASS subtitle script with DramaSub style", () => {
    const ass = buildAssSubtitles([
      {
        id: "c1",
        nodeId: "n1",
        shotIndex: 1,
        title: "S1",
        videoUrl: "/api/media/a.mp4",
        dialogue: "第一句测试字幕",
        durationSec: 4.2,
        isWinner: true,
      },
      {
        id: "c2",
        nodeId: "n2",
        shotIndex: 2,
        title: "S2",
        videoUrl: "/api/media/b.mp4",
        dialogue: "第二句测试字幕",
        durationSec: 3.5,
        isWinner: true,
      },
    ]);
    expect(ass).toContain("Style: DramaSub");
    expect(ass).toContain("0:00:00.00,0:00:04.20,DramaSub,,0,0,0,,第一句测试字幕");
    expect(ass).toContain("0:00:04.20,0:00:07.70,DramaSub,,0,0,0,,第二句测试字幕");
  });
});
