import { NextRequest, NextResponse } from "next/server";
import type {
  CharacterAsset,
  PropAsset,
  RuntimeSettings,
  SceneAsset,
  WorkflowNode,
  WorldContextBible,
  WorldStateLedger,
} from "@/types/workflow";
import { generateNextSceneBlock } from "@/lib/agent/infiniteStoryEngine";

export const runtime = "nodejs";

/**
 * Unbounded Plot-Driven Story Continuation API:
 * Appends a new Scene Block onto the active episode DAG while advancing WorldStateLedger
 * (character outfits, prop holders, 180-deg eyeline axis, and rolling plot memory).
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      storyText?: string;
      worldStateLedger?: WorldStateLedger;
      characters?: CharacterAsset[];
      scenes?: SceneAsset[];
      props?: PropAsset[];
      worldContext?: WorldContextBible | null;
      existingNodes?: WorkflowNode[];
      existingShotCount?: number;
      sceneBlockIndex?: number;
      aspectRatio?: "9:16" | "16:9";
      enableLipSync?: boolean;
      settings?: RuntimeSettings;
    };

    const storyText = (body.storyText ?? "").trim();
    if (storyText.length < 4) {
      return NextResponse.json(
        { error: "请输入至少 4 个字符的续演剧情描述或对白" },
        { status: 400 }
      );
    }

    const result = await generateNextSceneBlock({
      storyText,
      worldStateLedger: body.worldStateLedger,
      characters: body.characters ?? [],
      scenes: body.scenes ?? [],
      props: body.props ?? [],
      worldContext: body.worldContext,
      existingNodes: body.existingNodes ?? [],
      existingShotCount: body.existingShotCount ?? 0,
      sceneBlockIndex: body.sceneBlockIndex ?? 2,
      aspectRatio: body.aspectRatio,
      enableLipSync: body.enableLipSync,
      settings: body.settings,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "无限剧情续演失败" },
      { status: 400 }
    );
  }
}
