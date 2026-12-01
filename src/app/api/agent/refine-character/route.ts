import fs from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { refineCharacterProfile } from "@/lib/agent/characterProfiler";
import { evaluateSafetyGuardrail } from "@/lib/engine/guardrail";
import { loadProject } from "@/lib/storage/projects";
import type { RuntimeSettings, WorldContextBible } from "@/types/workflow";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      projectId?: string;
      bookId?: string;
      name: string;
      alias?: string;
      role?: string;
      genre?: string;
      novelContext?: string;
      worldContext?: WorldContextBible | null;
      slotIndex?: number;
      variationIndex?: number;
      settings?: RuntimeSettings;
    };

    const name = (body.name || body.alias || "").replace(/^@/, "").trim();
    if (!name) {
      return NextResponse.json({ error: "缺少角色名称或别名" }, { status: 400 });
    }

    const guard = evaluateSafetyGuardrail([name, body.role ?? "", body.novelContext ?? ""]);
    if (!guard.allowed) {
      return NextResponse.json(
        { error: guard.reason ?? "角色设定触发合规安全拦截" },
        { status: 400 }
      );
    }

    let novelContext = body.novelContext || "";
    let effectiveBookId = body.bookId;

    // Pull original indexed novel opening sample when refining a character from a full-book project
    if (!novelContext && body.projectId) {
      try {
        const proj = await loadProject(body.projectId);
        effectiveBookId = effectiveBookId || proj.bookId || proj.seasonPlan?.bookId;
        if (!effectiveBookId) {
          const scriptNode = proj.nodes.find((n) => n.data.nodeType === "script");
          if (scriptNode && scriptNode.data.nodeType === "script") {
            novelContext = scriptNode.data.storyInput || "";
          }
        }
      } catch {
        // ignore if project not saved yet
      }
    }

    if (!novelContext && effectiveBookId) {
      const safeBookId = effectiveBookId.replace(/[^a-zA-Z0-9_-]/g, "");
      if (safeBookId) {
        try {
          const fullText = await fs.readFile(
            path.join(process.cwd(), "data", "books", safeBookId, "full.txt"),
            "utf-8"
          );
          novelContext = fullText.slice(0, 35000);
        } catch {
          // ignore if book file missing
        }
      }
    }

    const refined = await refineCharacterProfile({
      name,
      alias: body.alias || name,
      role: body.role,
      genre: body.genre || body.worldContext?.era || "都市动作悬疑微短剧",
      novelContext,
      worldContext: body.worldContext,
      slotIndex: body.slotIndex ?? 0,
      variationIndex: body.variationIndex ?? 0,
      settings: body.settings,
    });

    return NextResponse.json({ profile: refined });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "角色外貌细化失败" },
      { status: 400 }
    );
  }
}
