import { NextRequest, NextResponse } from "next/server";
import {
  deleteGlobalLibraryItem,
  incrementGlobalLibraryUsage,
  loadGlobalLibrary,
  upsertGlobalCameraPreset,
  upsertGlobalCharacter,
  upsertGlobalLora,
} from "@/lib/storage/library";
import type {
  GlobalCameraPreset,
  GlobalCharacterCard,
  GlobalLibraryKind,
  GlobalLoraAsset,
} from "@/types/library";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const library = await loadGlobalLibrary();
    const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();
    if (!q) {
      return NextResponse.json({ library });
    }
    const matches = (fields: Array<string | undefined>) =>
      fields.some((f) => (f || "").toLowerCase().includes(q));

    return NextResponse.json({
      library: {
        ...library,
        characters: library.characters.filter((c) =>
          matches([c.name, c.alias, c.role, c.appearance, c.loraName, ...c.tags])
        ),
        loras: library.loras.filter((l) =>
          matches([l.name, l.fileName, l.baseModel, l.triggerWords, l.description, ...l.tags])
        ),
        cameraPresets: library.cameraPresets.filter((p) =>
          matches([p.name, p.category, p.shotSize, p.cameraMove, p.promptTemplate, ...p.tags])
        ),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "读取全局资产库失败" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action:
        | "upsert_character"
        | "upsert_lora"
        | "upsert_camera"
        | "delete_item"
        | "increment_usage";
      character?: Omit<
        GlobalCharacterCard,
        "id" | "createdAt" | "updatedAt" | "usageCount" | "syntheticOnly"
      > & { id?: string };
      lora?: Omit<GlobalLoraAsset, "id" | "createdAt" | "updatedAt" | "usageCount"> & {
        id?: string;
      };
      cameraPreset?: Omit<
        GlobalCameraPreset,
        "id" | "createdAt" | "updatedAt" | "usageCount"
      > & { id?: string };
      kind?: GlobalLibraryKind;
      id?: string;
    };

    if (body.action === "upsert_character" && body.character) {
      const res = await upsertGlobalCharacter(body.character);
      return NextResponse.json(res);
    }

    if (body.action === "upsert_lora" && body.lora) {
      const res = await upsertGlobalLora(body.lora);
      return NextResponse.json(res);
    }

    if (body.action === "upsert_camera" && body.cameraPreset) {
      const res = await upsertGlobalCameraPreset(body.cameraPreset);
      return NextResponse.json(res);
    }

    if (body.action === "delete_item" && body.kind && body.id) {
      const library = await deleteGlobalLibraryItem(body.kind, body.id);
      return NextResponse.json({ library });
    }

    if (body.action === "increment_usage" && body.kind && body.id) {
      const library = await incrementGlobalLibraryUsage(body.kind, body.id);
      return NextResponse.json({ library });
    }

    return NextResponse.json({ error: "无效的全局资产库操作" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "操作全局资产库失败" },
      { status: 400 }
    );
  }
}
