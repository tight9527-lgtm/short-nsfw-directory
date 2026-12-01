#!/usr/bin/env node
/**
 * DramaFlow Harness v0.7 — Zero-Dependency Stdio MCP Server (JSON-RPC 2.0)
 * Allows external agents (Claude Code, Codex, OpenClaw, Antigravity) to autonomously
 * adapt novels, execute Short-Drama Harness closed loops, inspect Eval scorecards,
 * approve HITL gates, manage checkpoints, and export master videos.
 */
import readline from "node:readline";

const BASE_URL = (process.env.DRAMAFLOW_URL || "http://127.0.0.1:3000").replace(
  /\/$/,
  ""
);

const SERVER_INFO = {
  name: "dramaflow-harness",
  version: "0.30.0",
};

const TOOLS = [
  {
    name: "dramaflow_list_projects",
    description: "List all short-drama projects and workflow templates in DramaFlow.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "dramaflow_adapt_novel",
    description:
      "Adapt a novel or script into a dynamic Multi-Season & Multi-Episode project. Agent autonomously decides total Seasons & Episodes from story length/volumes and targetEpisodeDurationSec.",
    inputSchema: {
      type: "object",
      required: ["novelText"],
      properties: {
        title: { type: "string", description: "Optional project title" },
        novelText: { type: "string", description: "Novel chapter or full script text" },
        genre: { type: "string", description: "Drama genre, e.g. 都市悬疑情感微短剧" },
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
      "Start an autonomous Short-Drama Harness run across all seasons, a specific seasonId, or specific episodeIds.",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: {
        projectId: { type: "string" },
        seasonId: { type: "string", description: "Optional season ID/code (e.g. season_01 or S01)" },
        episodeIds: {
          description: "Array of episode IDs or 'all' for full-season batch run",
          oneOf: [
            { type: "string", enum: ["all"] },
            { type: "array", items: { type: "string" } },
          ],
        },
        tier: { type: "string", enum: ["draft", "hero"] },
        dryRun: { type: "boolean", description: "Zero-cost pre-flight analysis without executing nodes" },
        idempotencyKey: { type: "string" },
        directorStyleId: { type: "string" },
        aspectRatio: { type: "string", enum: ["9:16", "16:9"] },
        colorGrade: { type: "string" },
        continueOnEpisodeError: { type: "boolean" },
        passScore: { type: "number", minimum: 50, maximum: 100 },
        maxCostCny: { type: "number", minimum: 0.01 },
        maxIterations: { type: "integer", minimum: 1, maximum: 5 },
        gates: {
          type: "array",
          items: {
            type: "string",
            enum: ["bible_script", "keyframe_lock", "final_master"],
          },
        },
        waitForCompletion: {
          type: "boolean",
          description: "If true, poll until run completes or pauses at a gate/budget limit",
        },
      },
    },
  },
  {
    name: "dramaflow_get_harness_run",
    description: "Inspect status, Eval history, deliverables, and JSONL trace of a Harness run.",
    inputSchema: {
      type: "object",
      required: ["runId"],
      properties: {
        runId: { type: "string" },
        compareWithRunId: { type: "string" },
      },
    },
  },
  {
    name: "dramaflow_resolve_gate",
    description: "Approve, reject with director notes, increase budget, cancel, or durably resume a paused/interrupted Harness run.",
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
      "Run the Short-Drama Eval Suite (ffprobe/ffmpeg hard technical checks + tri-bible consistency + pacing rubric) on an episode.",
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
    description: "List, create, diff, or restore Git-like project checkpoints.",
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
    description: "Load an episode's rendered clips and trigger FFmpeg master MP4 synthesis with hard subtitles & BGM ducking.",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: {
        projectId: { type: "string" },
        burnSubtitles: { type: "boolean" },
        mixBgm: { type: "boolean" },
      },
    },
  },
  {
    name: "dramaflow_library",
    description:
      "Query or upsert cross-project global reusable assets (character cards, LoRA weights, viral short-drama camera presets).",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: {
        action: {
          type: "string",
          enum: ["list", "upsert_character", "upsert_lora", "upsert_camera", "delete_item"],
        },
        query: { type: "string", description: "Optional search keyword for list" },
        character: { type: "object" },
        lora: { type: "object" },
        cameraPreset: { type: "object" },
        kind: { type: "string", enum: ["characters", "loras", "cameraPresets"] },
        id: { type: "string" },
      },
    },
  },
];

async function apiJson(endpoint, opts = {}) {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  const data = JSON.parse(text);
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

async function handleToolCall(name, args = {}) {
  switch (name) {
    case "dramaflow_list_projects": {
      return apiJson("/api/projects?list=1");
    }
    case "dramaflow_adapt_novel": {
      return apiJson("/api/agent/adapt-novel", {
        method: "POST",
        body: JSON.stringify(args),
      });
    }
    case "dramaflow_run_harness": {
      const started = await apiJson("/api/harness/runs", {
        method: "POST",
        body: JSON.stringify({
          projectId: args.projectId,
          seasonId: args.seasonId,
          episodeIds: args.episodeIds,
          dryRun: Boolean(args.dryRun),
          idempotencyKey: args.idempotencyKey,
          recipe: {
            tier: args.tier ?? "draft",
            directorStyleId: args.directorStyleId,
            aspectRatio: args.aspectRatio,
            colorGrade: args.colorGrade ?? "director_auto",
            continueOnEpisodeError: args.continueOnEpisodeError ?? true,
            passScore: args.passScore ?? 82,
            gates: args.gates ?? [],
            budget: {
              maxCostCny: args.maxCostCny ?? 3.0,
              maxIterations: args.maxIterations ?? 3,
            },
          },
        }),
      });
      if (args.dryRun || !args.waitForCompletion) return started;
      // Poll until completed / paused / failed
      for (let i = 0; i < 120; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const polled = await apiJson(
          `/api/harness/runs/${encodeURIComponent(started.runId)}`
        );
        const st = polled.record?.status;
        if (st && st !== "running") return polled;
      }
      return started;
    }
    case "dramaflow_get_harness_run": {
      if (args.compareWithRunId) {
        return apiJson(
          `/api/harness/runs?compareA=${encodeURIComponent(String(args.runId))}&compareB=${encodeURIComponent(String(args.compareWithRunId))}`
        );
      }
      return apiJson(
        `/api/harness/runs/${encodeURIComponent(String(args.runId))}`
      );
    }
    case "dramaflow_resolve_gate": {
      return apiJson(
        `/api/harness/runs/${encodeURIComponent(String(args.runId))}`,
        {
          method: "POST",
          body: JSON.stringify({
            action: args.action,
            note: args.note,
            extraBudgetCny: args.extraBudgetCny,
          }),
        }
      );
    }
    case "dramaflow_eval_episode": {
      return apiJson("/api/harness/eval", {
        method: "POST",
        body: JSON.stringify({
          projectId: args.projectId,
          episodeId: args.episodeId,
          passScore: args.passScore ?? 82,
        }),
      });
    }
    case "dramaflow_manage_checkpoints": {
      if (args.action === "list") {
        return apiJson(
          `/api/harness/checkpoints?projectId=${encodeURIComponent(String(args.projectId))}`
        );
      }
      if (args.action === "diff") {
        return apiJson(
          `/api/harness/checkpoints?projectId=${encodeURIComponent(String(args.projectId))}&diffA=${encodeURIComponent(String(args.diffA))}&diffB=${encodeURIComponent(String(args.diffB))}`
        );
      }
      return apiJson("/api/harness/checkpoints", {
        method: "POST",
        body: JSON.stringify({
          action: args.action,
          projectId: args.projectId,
          checkpointId: args.checkpointId,
          tag: args.tag,
          note: args.note,
        }),
      });
    }
    case "dramaflow_export_master": {
      const projRes = await apiJson(
        `/api/projects?id=${encodeURIComponent(String(args.projectId))}`
      );
      const proj = projRes.project;
      const clips = (proj.nodes || [])
        .filter((n) => n.data?.output?.videoUrl && !(n.data?.branchGroupId && n.data?.isWinner === false))
        .filter((n) => n.type === "i2v" || n.type === "qc" || n.type === "lipsync" || n.type === "upscale")
        .map((n, i) => ({
          id: `clip_${n.id}`,
          nodeId: n.id,
          shotIndex: i + 1,
          title: n.data.label,
          videoUrl: n.data.output.videoUrl,
          posterUrl: n.data.output.posterUrl,
          durationSec: n.data.output.durationSec ?? 4.0,
          isWinner: true,
        }));
      return apiJson("/api/export/mp4", {
        method: "POST",
        body: JSON.stringify({
          projectTitle: proj.name,
          clips,
          burnSubtitles: args.burnSubtitles ?? true,
          mixBgm: args.mixBgm ?? true,
        }),
      });
    }
    case "dramaflow_library": {
      if (args.action === "list") {
        const q = args.query ? `?q=${encodeURIComponent(String(args.query))}` : "";
        return apiJson(`/api/library${q}`);
      }
      return apiJson("/api/library", {
        method: "POST",
        body: JSON.stringify(args),
      });
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function sendResponse(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }

  const { id, method, params } = req;

  if (method === "notifications/initialized") {
    return;
  }

  if (method === "initialize") {
    sendResponse({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    });
    return;
  }

  if (method === "tools/list") {
    sendResponse({
      jsonrpc: "2.0",
      id,
      result: { tools: TOOLS },
    });
    return;
  }

  if (method === "tools/call") {
    try {
      const result = await handleToolCall(params?.name, params?.arguments || {});
      sendResponse({
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: JSON.stringify(result, null, 2),
            },
          ],
        },
      });
    } catch (err) {
      sendResponse({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [
            {
              type: "text",
              text: err instanceof Error ? err.message : String(err),
            },
          ],
        },
      });
    }
    return;
  }

  if (id !== undefined) {
    sendResponse({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  }
});
