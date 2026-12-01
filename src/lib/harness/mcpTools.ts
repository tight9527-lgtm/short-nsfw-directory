import { listProjects, loadProject, saveProject } from "@/lib/storage/projects";
import { adaptNovelToProject } from "@/lib/agent/novelAdapter";
import {
  compareHarnessRuns,
  dryRunHarness,
  getHarnessRunRecord,
  resolveHarnessGate,
  resumeHarnessRun,
  startHarnessRun,
} from "@/lib/harness/runner";
import { evaluateEpisode } from "@/lib/harness/evaluator";
import {
  createCheckpoint,
  diffCheckpoints,
  listCheckpoints,
  loadCheckpoint,
  restoreCheckpoint,
} from "@/lib/harness/checkpoints";
import {
  deleteGlobalLibraryItem,
  loadGlobalLibrary,
  upsertGlobalCameraPreset,
  upsertGlobalCharacter,
  upsertGlobalLora,
} from "@/lib/storage/library";
import { renderTimelineToMp4, type ColorGradePresetId } from "@/lib/export/ffmpeg";
import {
  exportProjectBibleToMarkdown,
  exportTimelineToSrt,
} from "@/lib/export/storyboard";
import { getDirectorPreset } from "@/lib/directors/presets";
import { readTraceEvents } from "@/lib/harness/trace";
import type {
  GlobalCameraPreset,
  GlobalCharacterCard,
  GlobalLibraryKind,
  GlobalLoraAsset,
} from "@/types/library";
import type { ScriptNodeData, TimelineNodeData } from "@/types/workflow";

export const MCP_SERVER_INFO = {
  name: "dramaflow-harness-http",
  version: "0.30.0",
};

export const MCP_TOOLS = [
  {
    name: "dramaflow_list_projects",
    description: "List all short-drama projects in DramaFlow.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "dramaflow_adapt_novel",
    description:
      "Adapt a novel or script into a dynamic Multi-Season & Multi-Episode DramaFlow project with optional Master Director style & 7-Agent polishing.",
    inputSchema: {
      type: "object",
      required: ["novelText"],
      properties: {
        title: { type: "string" },
        novelText: { type: "string" },
        genre: { type: "string" },
        directorStyleId: {
          type: "string",
          description: "Optional Master Director ID (23 directors, e.g. wong_kar_wai, bi_gan, christopher_nolan)",
        },
        targetEpisodeDurationSec: {
          type: "integer",
          minimum: 15,
          maximum: 600,
          description: "Target duration per episode in seconds (default 60). Agent decides total seasons & episodes dynamically.",
        },
        episodeCount: { type: "integer", minimum: 1, maximum: 60 },
        shotsPerEpisode: { type: "integer", minimum: 2, maximum: 8 },
        aspectRatio: { type: "string", enum: ["9:16", "16:9"] },
        enableLipSync: { type: "boolean" },
        enableUpscale: { type: "boolean" },
      },
    },
  },
  {
    name: "dramaflow_run_harness",
    description:
      "Start an autonomous Short-Drama Harness v0.30 run (or zero-cost dryRun pre-flight check) with project locking, idempotency, anti-regression rollback, and director color grading.",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: {
        projectId: { type: "string" },
        seasonId: { type: "string", description: "Optional season ID/code (e.g. season_01 or S01)" },
        episodeIds: {
          oneOf: [
            { type: "string", enum: ["all"] },
            { type: "array", items: { type: "string" } },
          ],
        },
        dryRun: { type: "boolean", description: "If true, perform zero-cost pre-flight cost/risk analysis without executing nodes" },
        idempotencyKey: { type: "string", description: "Optional idempotency key to avoid duplicate launches on retry" },
        tier: { type: "string", enum: ["draft", "hero"] },
        directorStyleId: { type: "string" },
        aspectRatio: { type: "string", enum: ["9:16", "16:9"] },
        colorGrade: { type: "string" },
        continueOnEpisodeError: { type: "boolean" },
        passScore: { type: "number" },
        maxCostCny: { type: "number" },
        maxIterations: { type: "integer" },
        gates: {
          type: "array",
          items: {
            type: "string",
            enum: ["bible_script", "keyframe_lock", "final_master"],
          },
        },
      },
    },
  },
  {
    name: "dramaflow_get_harness_run",
    description:
      "Inspect status, deliverables, telemetry, Eval history, JSONL trace, or compare two runs side-by-side (via compareWithRunId).",
    inputSchema: {
      type: "object",
      required: ["runId"],
      properties: {
        runId: { type: "string" },
        compareWithRunId: {
          type: "string",
          description: "Optional second runId to compute an A/B benchmark comparison",
        },
      },
    },
  },
  {
    name: "dramaflow_resolve_gate",
    description:
      "Approve, reject with director notes, increase budget, cancel, or durably resume a paused/interrupted Harness run (survives server restarts).",
    inputSchema: {
      type: "object",
      required: ["runId", "action"],
      properties: {
        runId: { type: "string" },
        action: {
          type: "string",
          enum: ["approve_gate", "reject_gate", "increase_budget", "cancel", "resume"],
        },
        note: { type: "string" },
        extraBudgetCny: { type: "number" },
      },
    },
  },
  {
    name: "dramaflow_eval_episode",
    description:
      "Run Short-Drama Eval Suite v0.30 (ffprobe + blackdetect + freezedetect + volumedetect + Tri-Bible consistency + pacing).",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: {
        projectId: { type: "string" },
        episodeId: { type: "string" },
        passScore: { type: "number" },
      },
    },
  },
  {
    name: "dramaflow_manage_checkpoints",
    description:
      "List, create, diff (nodes + directorStyle + characters + scenes + worldContext), or restore Git-like project checkpoints.",
    inputSchema: {
      type: "object",
      required: ["projectId", "action"],
      properties: {
        projectId: { type: "string" },
        action: { type: "string", enum: ["list", "create", "diff", "restore"] },
        tag: { type: "string" },
        note: { type: "string" },
        checkpointId: { type: "string" },
        diffA: { type: "string" },
        diffB: { type: "string" },
      },
    },
  },
  {
    name: "dramaflow_export_master",
    description:
      "Export master MP4 (with 23-director cinema color grading & adaptive 16:9/9:16), standalone .srt subtitles, or 3-in-1 Project Bible Markdown.",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: {
        projectId: { type: "string" },
        format: { type: "string", enum: ["mp4", "srt", "bible"] },
        aspectRatio: { type: "string", enum: ["9:16", "16:9"] },
        colorGrade: { type: "string" },
        directorStyleId: { type: "string" },
        burnSubtitles: { type: "boolean" },
        mixBgm: { type: "boolean" },
        transition: {
          type: "string",
          enum: ["cut", "fade", "dissolve", "smoothleft", "smoothright", "fadeblack", "fadewhite"],
        },
      },
    },
  },
  {
    name: "dramaflow_library",
    description: "Query or upsert cross-project global characters, LoRAs, and viral camera recipes.",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: {
        action: {
          type: "string",
          enum: ["list", "upsert_character", "upsert_lora", "upsert_camera", "delete_item"],
        },
        query: { type: "string" },
        character: { type: "object" },
        lora: { type: "object" },
        cameraPreset: { type: "object" },
        kind: { type: "string", enum: ["characters", "loras", "cameraPresets"] },
        id: { type: "string" },
      },
    },
  },
];

export async function dispatchMcpTool(
  name: string,
  args: Record<string, unknown> = {}
): Promise<unknown> {
  switch (name) {
    case "dramaflow_list_projects": {
      const projects = await listProjects();
      return { projects };
    }
    case "dramaflow_adapt_novel": {
      const adapted = await adaptNovelToProject({
        title: typeof args.title === "string" ? args.title : undefined,
        novelText: String(args.novelText ?? ""),
        genre: typeof args.genre === "string" ? args.genre : "都市悬疑情感微短剧",
        directorStyleId:
          typeof args.directorStyleId === "string"
            ? args.directorStyleId
            : undefined,
        targetEpisodeDurationSec: Number(args.targetEpisodeDurationSec) || 60,
        episodeCount: args.episodeCount ? Number(args.episodeCount) : undefined,
        shotsPerEpisode: args.shotsPerEpisode ? Number(args.shotsPerEpisode) : undefined,
        aspectRatio: args.aspectRatio === "16:9" ? "16:9" : "9:16",
        enableLipSync: Boolean(args.enableLipSync),
        enableUpscale: Boolean(args.enableUpscale),
      });
      const saved = await saveProject(adapted.project);
      return {
        projectId: saved.id,
        name: saved.name,
        seasonPlan: adapted.seasonPlan,
        summary: adapted.summary,
      };
    }
    case "dramaflow_run_harness": {
      const reqPayload = {
        projectId: String(args.projectId),
        seasonId: typeof args.seasonId === "string" ? args.seasonId : undefined,
        episodeIds: args.episodeIds as string[] | "all" | undefined,
        idempotencyKey:
          typeof args.idempotencyKey === "string"
            ? args.idempotencyKey
            : undefined,
        dryRun: Boolean(args.dryRun),
        recipe: {
          tier: (args.tier === "hero" ? "hero" : "draft") as "draft" | "hero",
          passScore: Number(args.passScore) || 82,
          directorStyleId:
            typeof args.directorStyleId === "string"
              ? args.directorStyleId
              : undefined,
          aspectRatio:
            args.aspectRatio === "16:9"
              ? ("16:9" as const)
              : args.aspectRatio === "9:16"
                ? ("9:16" as const)
                : undefined,
          colorGrade:
            typeof args.colorGrade === "string"
              ? (args.colorGrade as ColorGradePresetId)
              : "director_auto",
          continueOnEpisodeError:
            typeof args.continueOnEpisodeError === "boolean"
              ? args.continueOnEpisodeError
              : true,
          gates: Array.isArray(args.gates)
            ? (args.gates as Array<"bible_script" | "keyframe_lock" | "final_master">)
            : [],
          budget: {
            maxCostCny: Number(args.maxCostCny) || 3.0,
            maxCostUsd: Number(((Number(args.maxCostCny) || 3.0) * 0.25).toFixed(2)),
            maxIterations: Number(args.maxIterations) || 3,
            maxRetriesPerShot: 3,
          },
        },
      };
      if (reqPayload.dryRun) {
        const dryRun = await dryRunHarness(reqPayload);
        return { dryRun };
      }
      const record = await startHarnessRun(reqPayload);
      return { runId: record.runId, record };
    }
    case "dramaflow_get_harness_run": {
      const runId = String(args.runId);
      if (typeof args.compareWithRunId === "string" && args.compareWithRunId.trim()) {
        const comparison = await compareHarnessRuns(
          runId,
          args.compareWithRunId.trim()
        );
        return { comparison };
      }
      const record = await getHarnessRunRecord(runId);
      const traceEvents = await readTraceEvents(runId);
      return { record, traceEvents };
    }
    case "dramaflow_resolve_gate": {
      const action = String(args.action);
      if (action === "resume") {
        const record = await resumeHarnessRun(String(args.runId));
        return { record };
      }
      const decision =
        action === "approve_gate"
          ? "approve"
          : action === "reject_gate"
            ? "reject"
            : action === "increase_budget"
              ? "increase_budget"
              : "cancel";
      const record = await resolveHarnessGate(String(args.runId), {
        decision,
        note: typeof args.note === "string" ? args.note : undefined,
        extraBudgetCny:
          typeof args.extraBudgetCny === "number" ? args.extraBudgetCny : undefined,
      });
      return { record };
    }
    case "dramaflow_eval_episode": {
      const project = await loadProject(String(args.projectId));
      const report = await evaluateEpisode({
        project,
        episodeId: typeof args.episodeId === "string" ? args.episodeId : undefined,
        passScore: Number(args.passScore) || 82,
      });
      return { report };
    }
    case "dramaflow_manage_checkpoints": {
      const projectId = String(args.projectId);
      const action = String(args.action);
      if (action === "list") {
        return { checkpoints: await listCheckpoints(projectId) };
      }
      if (action === "create") {
        const proj = await loadProject(projectId);
        return {
          checkpoint: await createCheckpoint(proj, {
            tag: typeof args.tag === "string" ? args.tag : "mcp_ckpt",
            note: typeof args.note === "string" ? args.note : "Remote MCP snapshot",
          }),
        };
      }
      if (action === "diff") {
        const a = await loadCheckpoint(projectId, String(args.diffA));
        const b = await loadCheckpoint(projectId, String(args.diffB));
        if (!a || !b) throw new Error("快照不存在");
        return { diff: diffCheckpoints(a, b) };
      }
      if (action === "restore") {
        return {
          project: await restoreCheckpoint(projectId, String(args.checkpointId)),
        };
      }
      throw new Error(`Unsupported checkpoint action: ${action}`);
    }
    case "dramaflow_export_master": {
      const proj = await loadProject(String(args.projectId));
      const format = typeof args.format === "string" ? args.format : "mp4";

      if (format === "bible") {
        const scriptNode = proj.nodes.find((n) => n.data.nodeType === "script");
        const shots =
          scriptNode?.data.nodeType === "script"
            ? (scriptNode.data as ScriptNodeData).storyboardShots
            : undefined;
        return {
          format: "bible",
          markdown: exportProjectBibleToMarkdown({
            projectName: proj.name,
            description: proj.description,
            worldContext: proj.worldContext,
            characters: proj.assets,
            scenes: proj.scenes ?? [],
            shots,
          }),
        };
      }

      const clips = proj.nodes
        .filter(
          (n) =>
            n.data?.output?.videoUrl &&
            !(n.data?.branchGroupId && n.data?.isWinner === false) &&
            (n.type === "i2v" || n.type === "qc" || n.type === "lipsync" || n.type === "upscale")
        )
        .map((n, i) => ({
          id: `clip_${n.id}`,
          nodeId: n.id,
          shotIndex: i + 1,
          title: n.data.label,
          videoUrl: n.data.output!.videoUrl!,
          posterUrl: n.data.output?.posterUrl,
          dialogue:
            proj.nodes.find(
              (t) =>
                t.data.nodeType === "tts" &&
                (t.data.shotIndex === i + 1 || t.data.label.includes(`S${i + 1}`))
            )?.data.nodeType === "tts"
              ? (
                  proj.nodes.find(
                    (t) =>
                      t.data.nodeType === "tts" &&
                      (t.data.shotIndex === i + 1 || t.data.label.includes(`S${i + 1}`))
                  )!.data as { dialogue?: string }
                ).dialogue
              : undefined,
          durationSec: n.data.output?.durationSec ?? 4.0,
          isWinner: true,
        }));

      if (format === "srt") {
        return {
          format: "srt",
          srt: exportTimelineToSrt(clips),
        };
      }

      const tlNode = proj.nodes.find((n) => n.type === "timeline");
      const inferredAspect: "9:16" | "16:9" =
        args.aspectRatio === "16:9"
          ? "16:9"
          : args.aspectRatio === "9:16"
            ? "9:16"
            : (tlNode?.data as TimelineNodeData | undefined)?.resolution === "1920x1080"
              ? "16:9"
              : "9:16";
      const dirId =
        typeof args.directorStyleId === "string"
          ? args.directorStyleId
          : proj.worldContext?.directorStyleId;
      const dir = getDirectorPreset(dirId);

      return renderTimelineToMp4({
        projectTitle: proj.name,
        clips,
        aspectRatio: inferredAspect,
        colorGrade:
          typeof args.colorGrade === "string"
            ? (args.colorGrade as ColorGradePresetId)
            : "director_auto",
        directorStyleId: dirId,
        burnSubtitles: args.burnSubtitles !== false,
        mixBgm: args.mixBgm !== false,
        transition:
          typeof args.transition === "string"
            ? (args.transition as
                | "cut"
                | "fade"
                | "dissolve"
                | "smoothleft"
                | "smoothright"
                | "fadeblack"
                | "fadewhite")
            : dir?.preferredTransition ?? "fade",
      });
    }
    case "dramaflow_library": {
      const action = String(args.action);
      if (action === "list") {
        const lib = await loadGlobalLibrary();
        const q = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
        if (!q) return { library: lib };
        const m = (arr: Array<string | undefined>) =>
          arr.some((x) => (x || "").toLowerCase().includes(q));
        return {
          library: {
            ...lib,
            characters: lib.characters.filter((c) => m([c.name, c.alias, c.role, ...c.tags])),
            loras: lib.loras.filter((l) => m([l.name, l.fileName, l.triggerWords, ...l.tags])),
            cameraPresets: lib.cameraPresets.filter((p) =>
              m([p.name, p.cameraMove, p.promptTemplate, ...p.tags])
            ),
          },
        };
      }
      if (action === "upsert_character" && args.character) {
        return upsertGlobalCharacter(
          args.character as Omit<
            GlobalCharacterCard,
            "id" | "createdAt" | "updatedAt" | "usageCount" | "syntheticOnly"
          >
        );
      }
      if (action === "upsert_lora" && args.lora) {
        return upsertGlobalLora(
          args.lora as Omit<GlobalLoraAsset, "id" | "createdAt" | "updatedAt" | "usageCount">
        );
      }
      if (action === "upsert_camera" && args.cameraPreset) {
        return upsertGlobalCameraPreset(
          args.cameraPreset as Omit<
            GlobalCameraPreset,
            "id" | "createdAt" | "updatedAt" | "usageCount"
          >
        );
      }
      if (action === "delete_item" && args.kind && args.id) {
        return {
          library: await deleteGlobalLibraryItem(
            args.kind as GlobalLibraryKind,
            String(args.id)
          ),
        };
      }
      throw new Error(`Unsupported library action: ${action}`);
    }
    default:
      throw new Error(`Unknown MCP tool: ${name}`);
  }
}
