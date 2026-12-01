import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import type {
  CharacterAsset,
  RuntimeSettings,
  ShotSpec,
  TTSNodeData,
} from "@/types/workflow";
import {
  runComfyQwen3TTS,
  runLiveTTS,
  runLocalSpeechTTS,
} from "@/lib/engine/adapters/tts";
import { runSandboxTTS } from "@/lib/engine/adapters/sandbox";

export const runtime = "nodejs";

/**
 * Character Voice Audition API:
 * Synthesizes a short 2–4s sample line using the character's selected voiceId, emotion,
 * and active Master Director acoustic guidance so directors can audition cast voices directly in the Vault.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      character: CharacterAsset;
      sampleText?: string;
      emotion?: ShotSpec["emotion"];
      directorStyleId?: string;
      settings?: RuntimeSettings;
    };

    if (!body.character || !body.character.alias) {
      return NextResponse.json({ error: "缺少角色信息" }, { status: 400 });
    }

    const c = body.character;
    const emotion: ShotSpec["emotion"] = body.emotion ?? "冷静";
    const sampleLine =
      body.sampleText?.trim() ||
      `我是${c.name}。这场局才刚刚开始，你确定能接住我下一招吗？`;

    const ttsData: TTSNodeData = {
      label: `声线试听 · @${c.alias}`,
      nodeType: "tts",
      status: "idle",
      progress: 0,
      shotIndex: 0,
      dialogue: sampleLine,
      speakerAlias: c.alias,
      emotion,
      speed: 1.0,
      provider: "local-speech",
    };

    const contentHash = createHash("sha256")
      .update(
        `audition|v4|${c.id}|${c.voiceId}|${c.speechAccent ?? "auto"}|${emotion}|${body.directorStyleId ?? ""}|${sampleLine}`
      )
      .digest("hex");

    const settings = body.settings;
    const wantComfyQwen3 =
      settings?.mode === "live" &&
      Boolean(settings.comfyui.serverUrl) &&
      (settings.comfyui.enabled || settings.tts.provider === "comfy-qwen3-tts");

    if (wantComfyQwen3 && settings) {
      try {
        const res = await runComfyQwen3TTS({
          data: ttsData,
          character: c,
          serverUrl: settings.comfyui.serverUrl,
          voiceOverride: c.voiceId,
          directorStyleId: body.directorStyleId,
          contentHash,
        });
        return NextResponse.json({
          audioUrl: res.audioUrl,
          durationSec: res.durationSec,
          provider: res.provider,
          sampleLine,
        });
      } catch {
        // graceful fallback to local real speech
      }
    }

    if (
      settings?.mode === "live" &&
      settings.tts.enabled &&
      settings.tts.provider !== "local-speech" &&
      settings.tts.provider !== "comfy-qwen3-tts" &&
      settings.tts.baseUrl
    ) {
      try {
        const res = await runLiveTTS({
          data: ttsData,
          settings: { ...settings.tts, voice: c.voiceId || settings.tts.voice },
          contentHash,
        });
        return NextResponse.json({
          audioUrl: res.audioUrl,
          durationSec: res.durationSec,
          provider: res.provider,
          sampleLine,
        });
      } catch {
        // graceful fallback
      }
    }

    const res = await runLocalSpeechTTS({
      data: ttsData,
      character: c,
      contentHash,
    }).catch(() => runSandboxTTS(ttsData, contentHash, c));

    return NextResponse.json({
      audioUrl: res.audioUrl,
      durationSec: res.durationSec,
      provider: res.provider,
      sampleLine,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "角色声线试听生成失败" },
      { status: 400 }
    );
  }
}
