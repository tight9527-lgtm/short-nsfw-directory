import { NextRequest } from "next/server";
import {
  startBackgroundWorkflowJob,
  subscribeToJob,
} from "@/lib/engine/jobManager";
import type {
  CharacterAsset,
  ExecutionSSEEvent,
  ExecutionScope,
  PropAsset,
  RuntimeSettings,
  SceneAsset,
  WorkflowEdge,
  WorkflowNode,
  WorldContextBible,
} from "@/types/workflow";

export const runtime = "nodejs";

interface RunRequestBody {
  projectId?: string;
  episodeId?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  assets: CharacterAsset[];
  scenes?: SceneAsset[];
  props?: PropAsset[];
  worldContext?: WorldContextBible | null;
  scope?: ExecutionScope;
  targetNodeId?: string;
  forceRefresh?: boolean;
  settings?: RuntimeSettings;
}

const DEFAULT_SETTINGS: RuntimeSettings = {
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

export async function POST(req: NextRequest) {
  const body = (await req.json()) as RunRequestBody;
  const encoder = new TextEncoder();

  const jobId = startBackgroundWorkflowJob({
    projectId: body.projectId || "proj_neon_contract",
    episodeId: body.episodeId || "ep_01",
    nodes: body.nodes ?? [],
    edges: body.edges ?? [],
    assets: body.assets ?? [],
    scenes: body.scenes ?? [],
    props: body.props ?? [],
    worldContext: body.worldContext ?? null,
    scope: body.scope ?? "all",
    targetNodeId: body.targetNodeId,
    forceRefresh: Boolean(body.forceRefresh),
    settings: body.settings ?? DEFAULT_SETTINGS,
  });

  let unsubscribe: (() => void) | null = null;

  const stream = new ReadableStream({
    async start(controller) {
      const closeSafe = () => {
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      const send = (ev: ExecutionSSEEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
        } catch {
          closeSafe();
          return;
        }
        if (ev.type === "run:complete" || ev.type === "run:error") {
          closeSafe();
        }
      };

      unsubscribe = await subscribeToJob(jobId, send);
    },
    cancel() {
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-DramaFlow-Job-Id": jobId,
    },
  });
}
