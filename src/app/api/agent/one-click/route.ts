import { NextRequest, NextResponse } from "next/server";
import {
  listOneClickProductions,
  startOneClickProduction,
} from "@/lib/engine/productionManager";
import {
  incrementGlobalLibraryUsage,
  loadGlobalLibrary,
} from "@/lib/storage/library";
import type {
  CharacterAsset,
  MultiAgentPipelineConfig,
  RuntimeSettings,
} from "@/types/workflow";

export const runtime = "nodejs";

const FALLBACK_SETTINGS: RuntimeSettings = {
  mode: "sandbox",
  llm: { baseUrl: "", apiKey: "", model: "gpt-4o-mini" },
  comfyui: { serverUrl: "http://127.0.0.1:8188", enabled: false },
  tts: {
    provider: "local-speech",
    baseUrl: "",
    apiKey: "",
    voice: "",
    enabled: false,
  },
  cloudVideo: {
    provider: "ark-seedance",
    baseUrl: "",
    apiKey: "",
    model: "",
    enabled: false,
  },
  resilience: {
    comfyMaxConcurrency: 1,
    enableFallbackChain: true,
    webhookUrl: "",
  },
};

export async function GET(req: NextRequest) {
  const projectId = req.nextUrl.searchParams.get("projectId") || undefined;
  const productions = await listOneClickProductions(projectId);
  return NextResponse.json({ productions });
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";
    let fileBuffer: Buffer | undefined;
    let filename: string | undefined;
    let novelText = "";
    let title: string | undefined;
    let genre = "都市动作悬疑微短剧";
    let directorStyleId: string | undefined;
    let targetEpisodeDurationSec = 60;
    let episodeCount: number | undefined;
    let shotsPerEpisode: number | undefined;
    let maxMaterializedEpisodes: number | undefined;
    let aspectRatio: "9:16" | "16:9" = "9:16";
    let enableLipSync = true;
    let enableUpscale = false;
    let autoProduceMp4 = true;
    let globalCharacterIds: string[] = [];
    let pipelineConfig: Partial<MultiAgentPipelineConfig> | undefined;
    let settings: RuntimeSettings = FALLBACK_SETTINGS;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (file instanceof File) {
        const arrBuf = await file.arrayBuffer();
        fileBuffer = Buffer.from(arrBuf);
        filename = file.name;
      }
      novelText = ((form.get("novelText") as string | null) ?? "").trim();
      title = (form.get("title") as string | null)?.trim() || undefined;
      genre = (form.get("genre") as string | null)?.trim() || genre;
      directorStyleId =
        (form.get("directorStyleId") as string | null)?.trim() || undefined;
      targetEpisodeDurationSec =
        Number(form.get("targetEpisodeDurationSec")) || 60;
      const epRaw = form.get("episodeCount");
      if (epRaw && Number(epRaw) > 0) episodeCount = Number(epRaw);
      const shotsRaw = form.get("shotsPerEpisode");
      if (shotsRaw && Number(shotsRaw) > 0) shotsPerEpisode = Number(shotsRaw);
      const maxMatRaw = form.get("maxMaterializedEpisodes");
      if (maxMatRaw && Number(maxMatRaw) > 0) {
        maxMaterializedEpisodes = Number(maxMatRaw);
      }
      aspectRatio = form.get("aspectRatio") === "16:9" ? "16:9" : "9:16";
      enableLipSync = form.get("enableLipSync") !== "false";
      enableUpscale = form.get("enableUpscale") === "true";
      autoProduceMp4 = form.get("autoProduceMp4") !== "false";
      const gcRaw = form.get("globalCharacterIds") as string | null;
      if (gcRaw) {
        try {
          const parsed = JSON.parse(gcRaw);
          if (Array.isArray(parsed)) globalCharacterIds = parsed.map(String);
        } catch {
          globalCharacterIds = gcRaw
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
        }
      }
      const pipeRaw = form.get("pipelineConfig") as string | null;
      if (pipeRaw) {
        try {
          pipelineConfig = JSON.parse(pipeRaw) as Partial<MultiAgentPipelineConfig>;
        } catch {
          // ignore malformed
        }
      }
      const settingsRaw = form.get("settings") as string | null;
      if (settingsRaw) {
        try {
          settings = JSON.parse(settingsRaw) as RuntimeSettings;
        } catch {
          // fallback
        }
      }
    } else {
      const body = (await req.json()) as {
        title?: string;
        novelText?: string;
        genre?: string;
        directorStyleId?: string;
        targetEpisodeDurationSec?: number;
        episodeCount?: number;
        shotsPerEpisode?: number;
        maxMaterializedEpisodes?: number;
        aspectRatio?: "9:16" | "16:9";
        enableLipSync?: boolean;
        enableUpscale?: boolean;
        autoProduceMp4?: boolean;
        globalCharacterIds?: string[];
        pipelineConfig?: Partial<MultiAgentPipelineConfig>;
        settings?: RuntimeSettings;
      };
      novelText = (body.novelText ?? "").trim();
      title = body.title?.trim() || undefined;
      genre = body.genre?.trim() || genre;
      directorStyleId = body.directorStyleId?.trim() || undefined;
      targetEpisodeDurationSec = Number(body.targetEpisodeDurationSec) || 60;
      episodeCount = body.episodeCount;
      shotsPerEpisode = body.shotsPerEpisode;
      maxMaterializedEpisodes = body.maxMaterializedEpisodes;
      aspectRatio = body.aspectRatio === "16:9" ? "16:9" : "9:16";
      enableLipSync = body.enableLipSync !== false;
      enableUpscale = Boolean(body.enableUpscale);
      autoProduceMp4 = body.autoProduceMp4 !== false;
      globalCharacterIds = Array.isArray(body.globalCharacterIds)
        ? body.globalCharacterIds
        : [];
      pipelineConfig = body.pipelineConfig;
      if (body.settings) settings = body.settings;
    }

    if (!fileBuffer && novelText.length < 10) {
      return NextResponse.json(
        { error: "请上传小说 .txt/.md 文件或输入至少 10 个字的小说正文" },
        { status: 400 }
      );
    }

    let preferredCharacters: CharacterAsset[] | undefined;
    if (globalCharacterIds.length > 0) {
      const lib = await loadGlobalLibrary();
      const selected = lib.characters.filter((c) =>
        globalCharacterIds.includes(c.id)
      );
      preferredCharacters = selected.map((c) => ({
        id: `asset_${c.id}`,
        name: c.name,
        alias: c.alias,
        role: c.role,
        appearance: c.appearance,
        outfit: c.outfit,
        styleTags: c.styleTags,
        loraName: c.loraName,
        voiceId: c.voiceId,
        accentColor: c.accentColor,
        referenceImages: c.referenceImages,
        syntheticOnly: true,
      }));
      for (const c of selected) {
        await incrementGlobalLibraryUsage("characters", c.id).catch(() => {});
      }
    }

    const production = startOneClickProduction({
      title,
      novelText,
      fileBuffer,
      filename,
      genre,
      directorStyleId,
      targetEpisodeDurationSec,
      episodeCount,
      shotsPerEpisode,
      maxMaterializedEpisodes,
      aspectRatio,
      enableLipSync,
      enableUpscale,
      autoProduceMp4,
      preferredCharacters,
      pipelineConfig,
      settings,
    });

    return NextResponse.json({
      productionId: production.productionId,
      production,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "启动一键成片后台任务失败" },
      { status: 400 }
    );
  }
}
