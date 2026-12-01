import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { resolveAssetContext } from "@/lib/assets/resolver";
import { canConnectPorts } from "@/lib/dag/ports";
import {
  injectComfyTemplate,
  LATENTSYNC_LIPSYNC_COMFY_TEMPLATE,
  RIFE_UPSCALE_COMFY_TEMPLATE,
} from "@/lib/engine/adapters/comfyui-templates";
import { buildJianyingZipBuffer } from "@/lib/export/jianying";
import { normalizeProject } from "@/lib/storage/projects";
import { getJobRecord, startBackgroundWorkflowJob } from "@/lib/engine/jobManager";
import type { CharacterAsset, DramaProject, SceneAsset, WorkflowNode } from "@/types/workflow";

describe("v0.5 Dual-Bible (#Scene), LipSync/Upscale ports & templates, Jianying ZIP, and Multi-Episode", () => {
  it("resolves both @Character and #Scene mentions and invalidates assetDigest on scene edits", () => {
    const chars: CharacterAsset[] = [
      {
        id: "c1",
        name: "林风",
        alias: "林风",
        role: "男主",
        appearance: "黑发冷峻",
        outfit: "机能风衣",
        styleTags: "neo-noir",
        loraName: "linfeng.safetensors",
        voiceId: "v1",
        accentColor: "#38BDF8",
        referenceImages: [],
        syntheticOnly: true,
      },
    ];
    const scenes: SceneAsset[] = [
      {
        id: "s1",
        name: "霓虹雨夜天台",
        alias: "霓虹天台",
        environment: "潮湿高楼天台",
        lighting: "冷青与洋红逆光",
        cameraNotes: "35mm 变形宽银幕",
        styleTags: "wet reflections",
        accentColor: "#06B6D4",
        referenceImageUrl: "/api/media/uploads/ref.png",
      },
    ];

    const r1 = resolveAssetContext({
      prompt: "在 #霓虹天台 上，@林风 回眸凝视",
      vaultAssets: chars,
      vaultScenes: scenes,
    });

    expect(r1.matchedAliases).toEqual(["@林风"]);
    expect(r1.matchedSceneAliases).toEqual(["#霓虹天台"]);
    expect(r1.compiledPrompt).toContain("场景:霓虹雨夜天台");
    expect(r1.compiledPrompt).toContain("冷青与洋红逆光");
    expect(r1.referenceImages).toContain("/api/media/uploads/ref.png");

    const r2 = resolveAssetContext({
      prompt: "在 #霓虹天台 上，@林风 回眸凝视",
      vaultAssets: chars,
      vaultScenes: [{ ...scenes[0], lighting: "暖金黄昏逆光" }],
    });
    expect(r1.assetDigest).not.toBe(r2.assetDigest);
  });

  it("validates LipSync and Upscale port connections and injects ComfyUI templates cleanly", () => {
    const i2v = { id: "v1", type: "i2v", position: { x: 0, y: 0 }, data: {} } as WorkflowNode;
    const tts = { id: "a1", type: "tts", position: { x: 0, y: 0 }, data: {} } as WorkflowNode;
    const lip = { id: "l1", type: "lipsync", position: { x: 0, y: 0 }, data: {} } as WorkflowNode;
    const up = { id: "u1", type: "upscale", position: { x: 0, y: 0 }, data: {} } as WorkflowNode;
    const tl = { id: "t1", type: "timeline", position: { x: 0, y: 0 }, data: {} } as WorkflowNode;

    expect(canConnectPorts(i2v, "out_video", lip, "in_video").valid).toBe(true);
    expect(canConnectPorts(tts, "out_audio", lip, "in_audio").valid).toBe(true);
    expect(canConnectPorts(lip, "out_video", up, "in_video").valid).toBe(true);
    expect(canConnectPorts(up, "out_video", tl, "in_video").valid).toBe(true);
    expect(canConnectPorts(tts, "out_audio", up, "in_video").valid).toBe(false);

    const lipWf = injectComfyTemplate(LATENTSYNC_LIPSYNC_COMFY_TEMPLATE, {
      INPUT_VIDEO: "shot1.mp4",
      INPUT_AUDIO: "voice1.wav",
      SEED: 77,
      STEPS: 20,
      FPS: 24,
    });
    expect((lipWf["22"] as { inputs: Record<string, unknown> }).inputs.seed).toBe(77);

    const upWf = injectComfyTemplate(RIFE_UPSCALE_COMFY_TEMPLATE, {
      INPUT_VIDEO: "shot1.mp4",
      TARGET_FPS: 60,
      SCALE_FACTOR: 2,
    });
    expect((upWf["34"] as { inputs: Record<string, unknown> }).inputs.frame_rate).toBe(60);
  });

  it("packages a valid Jianying .zip draft containing draft_content.json, meta, and README", async () => {
    const { buffer, filename, packagedFiles } = await buildJianyingZipBuffer({
      projectId: "proj_zip_test",
      projectTitle: "ZipTest_EP01",
      clips: [
        {
          id: "c1",
          nodeId: "n1",
          shotIndex: 1,
          title: "Shot 1",
          videoUrl: "/api/media/nonexistent_demo.mp4",
          dialogue: "测试字幕",
          durationSec: 3.5,
          isWinner: true,
        },
      ],
    });

    expect(filename).toBe("ZipTest_EP01_jianying_draft.zip");
    expect(packagedFiles).toBeGreaterThanOrEqual(3);

    const parsedZip = await JSZip.loadAsync(buffer);
    const contentFile = parsedZip.file("ZipTest_EP01/draft_content.json");
    const metaFile = parsedZip.file("ZipTest_EP01/draft_meta_info.json");
    expect(contentFile).not.toBeNull();
    expect(metaFile).not.toBeNull();

    const draftJson = JSON.parse(await contentFile!.async("string")) as {
      duration: number;
      materials: { videos: Array<{ path: string }> };
    };
    expect(draftJson.duration).toBe(3_500_000);
    expect(draftJson.materials.videos[0].path).toContain("materials/videos/shot_01.mp4");
  });

  it("migrates legacy single-episode project JSON seamlessly into multi-episode format", () => {
    const legacy: DramaProject = {
      id: "proj_neon_contract",
      name: "Legacy Drama",
      description: "v0.1 format",
      updatedAt: "2026-01-01T00:00:00.000Z",
      nodes: [],
      edges: [],
      assets: [],
    };
    const migrated = normalizeProject(legacy);
    expect(migrated.episodes).toHaveLength(1);
    expect(migrated.episodes![0].code).toBe("EP01");
    expect(migrated.activeEpisodeId).toBe("ep_01");
    expect(migrated.scenes!.length).toBeGreaterThanOrEqual(2);
  });

  it("persists background durable workflow jobs to disk cleanly", async () => {
    const jobId = startBackgroundWorkflowJob({
      projectId: "proj_job_unit",
      episodeId: "ep_01",
      nodes: [
        {
          id: "s1",
          type: "script",
          position: { x: 0, y: 0 },
          data: {
            label: "Script",
            nodeType: "script",
            status: "idle",
            progress: 0,
            genre: "赛博",
            storyInput: "测试剧情",
            shotCount: 2,
          },
        },
      ],
      edges: [],
      assets: [],
      scenes: [],
      scope: "all",
      settings: {
        mode: "sandbox",
        llm: { baseUrl: "", apiKey: "", model: "gpt-4o-mini" },
        comfyui: { serverUrl: "http://127.0.0.1:8188", enabled: false },
        tts: { provider: "openai-tts", baseUrl: "", apiKey: "", voice: "alloy", enabled: false },
        cloudVideo: { provider: "ark-seedance", baseUrl: "", apiKey: "", model: "", enabled: false },
      },
    });

    await new Promise((r) => setTimeout(r, 250));
    const rec = await getJobRecord(jobId);
    expect(rec).not.toBeNull();
    expect(rec?.status).toBe("completed");
    expect(rec?.stats?.failed).toBe(0);
  });
});
