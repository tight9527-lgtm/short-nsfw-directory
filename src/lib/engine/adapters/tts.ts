import fs from "fs/promises";
import path from "path";
import os from "os";
import { execFile } from "child_process";
import { promisify } from "util";
import type {
  CharacterAsset,
  NodeOutputPayload,
  RuntimeSettings,
  ShotSpec,
  TTSNodeData,
  VoiceProfileType,
} from "@/types/workflow";
import { resolveLocalMediaPath } from "@/lib/engine/cache";
import { getDirectorPreset } from "@/lib/directors/presets";
import {
  executeComfyWorkflow,
  getComfyInventory,
  injectComfyTemplate,
  QWEN3_TTS_COMFY_TEMPLATE,
  QWEN3_TTS_VOICE_DESIGN_COMFY_TEMPLATE,
} from "./comfyui";
import {
  detectExplicitCharacterAccent,
  getAccentInstructPrefix,
  type ResolvedAccentId,
} from "@/lib/audio/voices";
export {
  CHARACTER_ACCENT_OPTIONS,
  CHARACTER_VOICE_OPTIONS,
  detectExplicitCharacterAccent,
  type CharacterAccentId,
  type CharacterAccentOption,
  type CharacterVoiceOption,
  type ResolvedAccentId,
} from "@/lib/audio/voices";

const execFileAsync = promisify(execFile);
const GENERATED_DIR = path.join(process.cwd(), "public", "generated");

export type ResolvedVoiceProfile = Exclude<VoiceProfileType, "auto">;

export async function probeAudioDuration(
  filePath: string,
  fallbackSec: number
): Promise<number> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { timeout: 8000, windowsHide: true }
    );
    const parsed = parseFloat(stdout.trim());
    if (Number.isFinite(parsed) && parsed > 0.2) {
      return Number(parsed.toFixed(1));
    }
  } catch {
    // ffprobe optional fallback
  }
  return fallbackSec;
}

/**
 * Probes the real frame rate (fps) of a video file so RIFE VFI interpolation
 * sets an exact integer-multiple output FPS without causing 1.2x speedup / lip-sync drift.
 */
export async function probeVideoFps(
  filePath: string,
  fallbackFps = 24
): Promise<number> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=avg_frame_rate,r_frame_rate",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { timeout: 8000, windowsHide: true }
    );
    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      const parts = line.split("/");
      const fps =
        parts.length === 2
          ? Number(parts[0]) / Math.max(1, Number(parts[1]))
          : Number(line);
      if (Number.isFinite(fps) && fps >= 8 && fps <= 120) {
        return Number(fps.toFixed(2));
      }
    }
  } catch {
    // fallback
  }
  return fallbackFps;
}

/**
 * Checks if a video already contains an audio stream; if not (e.g. after ComfyUI Upscale/RIFE),
 * losslessly remuxes `audioUrl` back in (`-c:v copy`) so dialogue is never dropped.
 */
export async function ensureVideoHasAudioTrack(params: {
  videoUrl: string;
  audioUrl?: string;
  contentHash: string;
}): Promise<string> {
  if (!params.audioUrl) return params.videoUrl;
  const videoPath = resolveLocalMediaPath(params.videoUrl);
  const audioPath = resolveLocalMediaPath(params.audioUrl);
  if (!videoPath || !audioPath) return params.videoUrl;

  try {
    await Promise.all([fs.access(videoPath), fs.access(audioPath)]);
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "a",
        "-show_entries",
        "stream=index",
        "-of",
        "csv=p=0",
        videoPath,
      ],
      { timeout: 6000, windowsHide: true }
    );
    if (stdout.trim().length > 0) {
      return params.videoUrl;
    }

    const outName = `upscaled_aud_${params.contentHash.slice(0, 12)}.mp4`;
    const outPath = path.join(GENERATED_DIR, outName);
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-i",
        videoPath,
        "-i",
        audioPath,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-shortest",
        "-movflags",
        "+faststart",
        outPath,
      ],
      { timeout: 20_000, windowsHide: true }
    );
    return `/api/media/${outName}`;
  } catch {
    return params.videoUrl;
  }
}

/**
 * Slices an audio track into a clean 16kHz/24kHz WAV segment (`startSec` .. `startSec + durationSec`)
 * so multi-segment Wan 2.2 S2V chains drive every single second of long 5–15s dialogues accurately.
 */
export async function sliceAudioSegment(params: {
  audioUrl: string;
  startSec: number;
  durationSec: number;
  contentHash: string;
  segmentIndex: number;
}): Promise<string> {
  const audioPath = resolveLocalMediaPath(params.audioUrl);
  if (!audioPath) return params.audioUrl;
  try {
    await fs.access(audioPath);
  } catch {
    return params.audioUrl;
  }

  await fs.mkdir(GENERATED_DIR, { recursive: true });
  const outName = `s2v_aud_${params.contentHash.slice(0, 10)}_p${params.segmentIndex}.wav`;
  const outPath = path.join(GENERATED_DIR, outName);
  await execFileAsync(
    "ffmpeg",
    [
      "-y",
      "-ss",
      Math.max(0, params.startSec).toFixed(3),
      "-t",
      Math.max(0.5, params.durationSec).toFixed(3),
      "-i",
      audioPath,
      "-ar",
      "24000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      outPath,
    ],
    { timeout: 15_000, windowsHide: true }
  );
  return `/api/media/${outName}`;
}

/**
 * Seamlessly concatenates sequential Chain-I2V video segments forward in time
 * (avoiding jarring reverse ping-pong loops on 6–15s dialogue shots).
 */
export async function concatVideosSequentially(params: {
  videoUrls: string[];
  contentHash: string;
}): Promise<string> {
  if (params.videoUrls.length <= 1) {
    return params.videoUrls[0] ?? "";
  }
  const paths: string[] = [];
  for (const u of params.videoUrls) {
    const p = resolveLocalMediaPath(u);
    if (p) {
      try {
        await fs.access(p);
        paths.push(p);
      } catch {
        // skip missing segment
      }
    }
  }
  if (paths.length <= 1) {
    return params.videoUrls[0] ?? "";
  }

  await fs.mkdir(GENERATED_DIR, { recursive: true });
  const outName = `chain_i2v_${params.contentHash.slice(0, 12)}.mp4`;
  const outPath = path.join(GENERATED_DIR, outName);
  const inputs: string[] = ["-y"];
  const filterParts: string[] = [];
  paths.forEach((p, idx) => {
    inputs.push("-i", p);
    // Drop the very first duplicated bridge frame on continuation segments (idx > 0) for zero stutter
    const trimPrefix = idx > 0 ? "trim=start_frame=1," : "";
    filterParts.push(
      `[${idx}:v]${trimPrefix}fps=24,setpts=PTS-STARTPTS,format=yuv420p[v${idx}]`
    );
  });
  const concatInputs = paths.map((_, idx) => `[v${idx}]`).join("");
  const filterComplex = `${filterParts.join(";")};${concatInputs}concat=n=${paths.length}:v=1:a=0[vout]`;

  try {
    await execFileAsync(
      "ffmpeg",
      [
        ...inputs,
        "-filter_complex",
        filterComplex,
        "-map",
        "[vout]",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        outPath,
      ],
      { timeout: 30_000, windowsHide: true }
    );
    return `/api/media/${outName}`;
  } catch {
    return params.videoUrls[0];
  }
}

/**
 * Infers a realistic vocal timbre profile from explicit node setting, character Bible
 * (`voiceId`, `role`, `appearance`), and speaker alias so male bodyguards, female leads,
 * antagonists, and narrators sound genuinely distinct.
 */
export function inferVoiceProfile(params: {
  explicitProfile?: VoiceProfileType;
  speakerAlias?: string;
  character?: CharacterAsset | null;
}): ResolvedVoiceProfile {
  if (params.explicitProfile && params.explicitProfile !== "auto") {
    return params.explicitProfile;
  }
  const c = params.character;
  const hay = [
    params.speakerAlias ?? "",
    c?.name ?? "",
    c?.alias ?? "",
    c?.role ?? "",
    c?.voiceId ?? "",
    c?.appearance ?? "",
  ]
    .join(" ")
    .toLowerCase();

  if (/旁白|解说|画外音|narrator/.test(hay)) {
    return "narrator";
  }

  const isFemale =
    /女|小姐|千金|御姐|女总裁|公主|皇后|夫人|姐姐|妹妹|清芳|苏晚|林婉|白若|顾雪|xiaoxiao|vivian|serena|sohee|\bfemale\b|\bwoman\b|\bheiress\b|\blady\b/.test(
      hay
    );
  const isMale =
    /男|保镖|特战|战神|硬汉|大叔|男总裁|霸总|少爷|公子|反派|打手|东飞|林风|顾沉|张达|沈墨|陈峰|yunjian|yunxi|uncle_fu|dylan|eric|ryan|\bmale\b|\bman\b|\bbodyguard\b/.test(
      hay
    );

  if (isFemale && !isMale) {
    if (/高冷|清冷|御姐|千金|大小姐|女总裁|冷艳|清芳|苏晚/.test(hay)) {
      return "female_crisp";
    }
    return "female_warm";
  }

  if (isMale) {
    if (/反派|少爷|纨绔|青年|嚣张|张达|打手|年轻/.test(hay)) {
      return "male_young";
    }
    return "male_deep";
  }

  // Deterministic split by speaker name hash when metadata is minimal
  const seed = (params.speakerAlias ?? "旁白")
    .split("")
    .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return seed % 2 === 0 ? "male_deep" : "female_crisp";
}

// Standard Mandarin speakers ONLY by default!
// In Qwen3-TTS official CustomVoice:
// - Uncle_fu / Vivian / Serena = Pure Standard Mandarin (普通话)
// - Eric = Chengdu / Sichuan dialect (四川话) -> ONLY used when character explicitly has Sichuan accent
// - Dylan = Beijing dialect (京片子) -> ONLY used when character explicitly has Beijing accent
const QWEN3_MANDARIN_SPEAKER_BY_PROFILE: Record<ResolvedVoiceProfile, string> = {
  male_deep: "Uncle_fu",
  male_young: "Uncle_fu",
  female_crisp: "Vivian",
  female_warm: "Serena",
  narrator: "Uncle_fu",
};

const VALID_QWEN3_SPEAKERS = new Set([
  "Aiden",
  "Dylan",
  "Eric",
  "Ono_anna",
  "Ryan",
  "Serena",
  "Sohee",
  "Uncle_fu",
  "Vivian",
]);

export function resolveQwen3Speaker(
  profile: ResolvedVoiceProfile,
  overrideVoice?: string,
  accent: ResolvedAccentId = "mandarin"
): string {
  const clean = (overrideVoice ?? "").trim();
  if (clean && VALID_QWEN3_SPEAKERS.has(clean)) {
    return clean;
  }
  const isMale =
    profile === "male_deep" ||
    profile === "male_young" ||
    profile === "narrator";
  if (isMale && accent === "sichuan") {
    return "Eric";
  }
  if (isMale && accent === "beijing") {
    return "Dylan";
  }
  return QWEN3_MANDARIN_SPEAKER_BY_PROFILE[profile];
}

export function buildEmotionActingInstruct(
  emotion: ShotSpec["emotion"],
  profile: ResolvedVoiceProfile,
  dialogue = "",
  directorStyleId?: string,
  accent: ResolvedAccentId = "mandarin"
): string {
  // Keep Qwen3-TTS instruct compact, vivid, and acoustically concrete so 1.7B genuinely acts
  // instead of reverting to flat newsreader cadence.
  const accentTag = getAccentInstructPrefix(accent);
  const voiceTag: Record<ResolvedVoiceProfile, string> = {
    male_deep: "低沉有磁性男声",
    male_young: "干脆利落青年男声",
    female_crisp: "清冷果断女声",
    female_warm: "温柔细腻女声",
    narrator: "深沉电影感旁白男声",
  };
  const vividEmotionCue: Record<ShotSpec["emotion"], string> = {
    冷静: "语气冷峻带压迫感，字字咬清、关键处微微冷笑停顿，绝不平淡念稿",
    愤怒: "极其愤怒爆发，咬牙切齿、重音狠砸、语速急促带强烈压迫感与真实怒吼张力",
    低语: "贴近耳畔的气声低语，音量明显压轻、语速放慢、带清晰呼吸气口与神秘感",
    惊愕: "猛然倒吸气的惊恐错愕，音调陡然上扬颤动，充满突发震撼与不敢置信",
    悲伤: "声音发颤哽咽、带明显哭腔与压抑鼻音，语速缓慢，句尾落气叹息",
    暧昧张力: "声线慵懒磁性、语速放缓，带欲言又止的轻笑气口与强烈拉扯张力",
  };

  const punctCues: string[] = [];
  if (/[！!]/.test(dialogue)) {
    punctCues.push("感叹处加强重音爆发");
  }
  if (/[？?]/.test(dialogue)) {
    punctCues.push("疑问句尾自然上扬质问");
  }
  if (/……|\.\.\.|——/.test(dialogue)) {
    punctCues.push("省略处半拍真实停顿换气");
  }

  const director = getDirectorPreset(directorStyleId);
  // Only pass pure pacing/breath direction from director style — never bleed dialect cues unless accent !== "mandarin"
  const directorRhythm = director
    ? `，${director.name}式节奏与气口`
    : "";

  return `${accentTag}。${voiceTag[profile]}，${vividEmotionCue[emotion]}${
    punctCues.length > 0 ? `，${punctCues.join("、")}` : ""
  }${directorRhythm}。`;
}

function buildFfmpegVoiceFilter(
  profile: ResolvedVoiceProfile,
  emotion: ShotSpec["emotion"],
  speed: number
): string {
  // Windows SAPI outputs 22050 Hz PCM. Pitch-shift cleanly with asetrate + aresample + atempo
  // so male characters sound genuinely deep/masculine while female characters stay crisp/natural.
  const pitchRatioByProfile: Record<ResolvedVoiceProfile, number> = {
    male_deep: 0.78,
    male_young: 0.87,
    female_crisp: 1.03,
    female_warm: 0.99,
    narrator: 0.91,
  };
  const emotionTempoDelta: Record<ShotSpec["emotion"], number> = {
    冷静: 1.0,
    愤怒: 1.08,
    低语: 0.92,
    惊愕: 1.1,
    悲伤: 0.9,
    暧昧张力: 0.93,
  };
  const pitchRatio = pitchRatioByProfile[profile];
  const desiredTempo = Math.max(
    0.72,
    Math.min(1.45, (speed || 1.0) * (emotionTempoDelta[emotion] ?? 1.0))
  );
  // Compensate duration shift caused by asetrate so total cadence matches desiredTempo
  const compensateTempo = Math.max(0.55, Math.min(1.85, desiredTempo / pitchRatio));

  const eqFilters: string[] = [];
  if (profile === "male_deep") {
    eqFilters.push("equalizer=f=160:width_type=o:width=1.2:g=4.5");
    eqFilters.push("equalizer=f=3200:width_type=o:width=1.0:g=-2");
  } else if (profile === "male_young") {
    eqFilters.push("equalizer=f=220:width_type=o:width=1.1:g=2.5");
  } else if (profile === "female_crisp") {
    eqFilters.push("highshelf=f=3200:g=2.5");
  }
  if (emotion === "低语") {
    eqFilters.push("lowpass=f=4200");
    eqFilters.push("volume=0.88");
  } else if (emotion === "愤怒") {
    eqFilters.push("equalizer=f=2400:width_type=o:width=1.0:g=3");
  }

  return [
    `asetrate=22050*${pitchRatio.toFixed(3)}`,
    "aresample=24000",
    `atempo=${compensateTempo.toFixed(3)}`,
    ...eqFilters,
    "dynaudnorm=f=150:g=11",
  ].join(",");
}

function cleanDialogueForSpeech(raw: string): string {
  return raw
    .replace(/@[\p{L}\p{N}_-]+/gu, "")
    .replace(/#[\p{L}\p{N}_-]+/gu, "")
    .replace(/【[^】]*】/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Built-in offline real human speech TTS engine:
 * Uses Windows System.Speech (Microsoft Huihui zh-CN / David en-US) + FFmpeg multi-role
 * acoustic pitch/formant/emotion shaping to produce real spoken Chinese/English WAV audio
 * with zero API keys and exact ffprobe duration.
 */
export async function runLocalSpeechTTS(params: {
  data: TTSNodeData;
  character?: CharacterAsset | null;
  contentHash: string;
}): Promise<NodeOutputPayload> {
  const { data, character, contentHash } = params;
  await fs.mkdir(GENERATED_DIR, { recursive: true });

  const spokenText =
    cleanDialogueForSpeech(data.dialogue) || "画面静默，气氛紧张。";
  const profile = inferVoiceProfile({
    explicitProfile: data.voiceProfile,
    speakerAlias: data.speakerAlias,
    character,
  });
  const isMostlyEnglish =
    !/[\u4e00-\u9fff]/.test(spokenText) && /[a-zA-Z]{3,}/.test(spokenText);

  const fileName = `tts_voice_${contentHash.slice(0, 12)}.wav`;
  const finalPath = path.join(GENERATED_DIR, fileName);
  const rawTmpPath = path.join(
    os.tmpdir(),
    `dramaflow_sapi_${contentHash.slice(0, 10)}_${Date.now()}.wav`
  );

  const sapiRateByEmotion: Record<ShotSpec["emotion"], number> = {
    冷静: 0,
    愤怒: 2,
    低语: -2,
    惊愕: 2,
    悲伤: -2,
    暧昧张力: -1,
  };
  const sapiRate = sapiRateByEmotion[data.emotion] ?? 0;

  try {
    if (process.platform === "win32") {
      // Pass text & output path via Base64 to avoid any PowerShell quoting/encoding issues with CJK punctuation
      const textB64 = Buffer.from(spokenText, "utf-8").toString("base64");
      const outB64 = Buffer.from(rawTmpPath, "utf-8").toString("base64");
      const preferredCulture = isMostlyEnglish ? "en-" : "zh-";
      const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voices = $synth.GetInstalledVoices() | Where-Object { $_.Enabled }
$target = $voices | Where-Object { $_.VoiceInfo.Culture.Name -like '${preferredCulture}*' } | Select-Object -First 1
if (-not $target) { $target = $voices | Select-Object -First 1 }
if ($target) { $synth.SelectVoice($target.VoiceInfo.Name) }
$synth.Rate = ${sapiRate}
$synth.Volume = 100
$outPath = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${outB64}'))
$text = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${textB64}'))
$synth.SetOutputToWaveFile($outPath)
$synth.Speak($text)
$synth.Dispose()
`;
      const encodedCmd = Buffer.from(psScript, "utf16le").toString("base64");
      await execFileAsync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-EncodedCommand", encodedCmd],
        { timeout: 15_000, windowsHide: true }
      );
    } else if (process.platform === "darwin") {
      const aiffTmp = rawTmpPath.replace(/\.wav$/i, ".aiff");
      await execFileAsync(
        "say",
        ["-v", isMostlyEnglish ? "Samantha" : "Ting-Ting", "-o", aiffTmp, spokenText],
        { timeout: 15_000 }
      );
      await execFileAsync("ffmpeg", ["-y", "-i", aiffTmp, rawTmpPath], {
        timeout: 10_000,
      });
      await fs.unlink(aiffTmp).catch(() => {});
    } else {
      await execFileAsync(
        "espeak-ng",
        ["-v", isMostlyEnglish ? "en" : "zh", "-w", rawTmpPath, spokenText],
        { timeout: 15_000 }
      );
    }

    // Apply character voice timbre & emotion shaping via FFmpeg
    const af = buildFfmpegVoiceFilter(profile, data.emotion, data.speed || 1.0);
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-i",
        rawTmpPath,
        "-af",
        af,
        "-ar",
        "24000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        finalPath,
      ],
      { timeout: 15_000, windowsHide: true }
    );
  } finally {
    await fs.unlink(rawTmpPath).catch(() => {});
  }

  const fallbackSec = Number(
    Math.max(1.8, (spokenText.length * 0.22) / (data.speed || 1)).toFixed(1)
  );
  const durationSec = await probeAudioDuration(finalPath, fallbackSec);

  const profileLabel: Record<ResolvedVoiceProfile, string> = {
    male_deep: "沉稳男声",
    male_young: "青年男声",
    female_crisp: "清冷女声",
    female_warm: "自然女声",
    narrator: "旁白声线",
  };

  return {
    summary: `真实人声配音 · ${data.speakerAlias || "旁白"} [${profileLabel[profile]}/${data.emotion}] · ${durationSec}s`,
    audioUrl: `/api/media/${fileName}`,
    durationSec,
    text: data.dialogue,
    provider: `local-speech:${profile}`,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Builds a subtle, natural, non-robotic FFmpeg acoustic differentiation filter for Qwen3-TTS
 * CustomVoice outputs so multiple pure-Mandarin male roles sharing `Uncle_fu` (hero, villain,
 * young sidekick, narrator) sound unmistakably distinct without losing natural human warmth.
 */
export function buildDistinctQwen3VoiceFilter(params: {
  character?: CharacterAsset | null;
  speaker: string;
  profile: ResolvedVoiceProfile;
  speed: number;
  usedVoiceDesign?: boolean;
}): string {
  const speedVal = Math.max(0.75, Math.min(1.4, params.speed || 1.0));
  const chain: string[] = [];

  // VoiceDesign already synthesizes unique per-character vocal cords; only apply subtle shift for shared CustomVoice speakers
  if (!params.usedVoiceDesign && params.speaker === "Uncle_fu") {
    const hay = `${params.character?.role ?? ""} ${params.character?.appearance ?? ""} ${params.character?.personality ?? ""}`;
    let pitchRatio = 1.0;
    let eq = "";

    if (params.profile === "narrator") {
      pitchRatio = 0.965;
      eq = "equalizer=f=130:width_type=o:width=1.1:g=2.5";
    } else if (/(反派|阴险|阴鸷|中年|所长|老辣|大叔|董事长|老大)/.test(hay)) {
      pitchRatio = 0.955;
      eq = "equalizer=f=180:width_type=o:width=1.0:g=2.0,equalizer=f=3000:width_type=o:width=1.2:g=-1.5";
    } else if (
      params.profile === "male_young" ||
      /(青年|少年|2[0-6]岁|保镖|小伙|男主)/.test(hay)
    ) {
      pitchRatio = 1.045;
      eq = "equalizer=f=2400:width_type=o:width=1.2:g=1.8";
    } else if (params.character?.alias) {
      // Deterministic tiny ±3% separation between additional male supporting characters
      let h = 0;
      for (let i = 0; i < params.character.alias.length; i++) {
        h = (h * 31 + params.character.alias.charCodeAt(i)) >>> 0;
      }
      const offsets = [0.97, 1.0, 1.035, 0.955];
      pitchRatio = offsets[h % offsets.length];
    }

    if (Math.abs(pitchRatio - 1.0) > 0.005) {
      const compTempo = Math.max(0.65, Math.min(1.5, speedVal / pitchRatio));
      chain.push("aresample=24000");
      chain.push(`asetrate=24000*${pitchRatio.toFixed(3)}`);
      chain.push("aresample=24000");
      chain.push(`atempo=${compTempo.toFixed(3)}`);
    } else if (Math.abs(speedVal - 1.0) > 0.03) {
      chain.push(`atempo=${speedVal.toFixed(2)}`);
    }
    if (eq) chain.push(eq);
  } else if (Math.abs(speedVal - 1.0) > 0.03) {
    chain.push(`atempo=${speedVal.toFixed(2)}`);
  }

  // Gentle peak limiter preserves whisper-vs-shout emotional dynamics (no dynaudnorm flattening!)
  chain.push("alimiter=limit=0.95:attack=5:release=50");
  return chain.join(",");
}

/**
 * Builds a rich Mandarin voice-design prompt for `FB_Qwen3TTSVoiceDesign` so each character
 * gets a genuinely unique vocal identity (age, timbre, resonance, emotion) in pure Mandarin.
 */
export function buildVoiceDesignInstruct(params: {
  character?: CharacterAsset | null;
  profile: ResolvedVoiceProfile;
  emotion: ShotSpec["emotion"];
  dialogue: string;
  directorStyleId?: string;
  accent: ResolvedAccentId;
}): string {
  const baseActing = buildEmotionActingInstruct(
    params.emotion,
    params.profile,
    params.dialogue,
    params.directorStyleId,
    params.accent
  );
  const hay = `${params.character?.role ?? ""} ${params.character?.appearance ?? ""} ${params.character?.personality ?? ""}`;
  const ageMatch = hay.match(/(\d{2})\s*岁/);
  const agePhrase = ageMatch ? `${ageMatch[1]}岁左右` : "";
  const timbreHint =
    params.profile === "narrator"
      ? "沉厚电影旁白男声，中低频共鸣浑厚"
      : params.profile === "male_young"
        ? `${agePhrase || "24岁"}清朗干练青年男声，吐字利落带磁性`
        : params.profile === "male_deep"
          ? /(反派|中年|所长|阴鸷|大叔)/.test(hay)
            ? `${agePhrase || "45岁"}略带沙哑压迫感的中年沧桑男声`
            : `${agePhrase || "28岁"}沉稳低沉有磁性的成熟男声`
          : params.profile === "female_crisp"
            ? `${agePhrase || "25岁"}清冷利落知性女声，音色通透果断`
            : `${agePhrase || "24岁"}自然温润有层次感的年轻女声`;

  return `${timbreHint}；${baseActing}`;
}

/**
 * Computes a deterministic character voice seed from the character ID/alias alone
 * (NEVER from per-shot dialogue/contentHash) so every shot spoken by the same role keeps identical vocal timbre.
 */
export function computeCharacterVoiceSeed(
  character?: CharacterAsset | null,
  speakerAlias?: string
): number {
  const key = (
    character?.id ||
    character?.alias ||
    speakerAlias ||
    "default_voice"
  )
    .trim()
    .toLowerCase();
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 90_000) + 10_000;
}

/**
 * Live ComfyUI Qwen3-TTS 1.7B neural multi-speaker Chinese voice acting on GPU.
 * Uses `FB_Qwen3TTSCustomVoice` (locked speaker embedding + deterministic per-character seed +
 * acoustic separation filter) by default so characters maintain identical voice timbre across all shots!
 */
export async function runComfyQwen3TTS(params: {
  data: TTSNodeData;
  character?: CharacterAsset | null;
  serverUrl: string;
  voiceOverride?: string;
  directorStyleId?: string;
  scriptText?: string;
  contentHash: string;
  onProgress?: (pct: number, step?: { current: number; max: number }) => void;
  onLog?: (
    level: "debug" | "info" | "warn" | "error",
    message: string,
    detail?: Record<string, unknown>
  ) => void;
}): Promise<NodeOutputPayload> {
  const { data, character, serverUrl, voiceOverride, directorStyleId, scriptText, contentHash } = params;
  const spokenText =
    cleanDialogueForSpeech(data.dialogue) || "画面静默，气氛紧张。";
  const profile = inferVoiceProfile({
    explicitProfile: data.voiceProfile,
    speakerAlias: data.speakerAlias,
    character,
  });
  const resolvedAccent = detectExplicitCharacterAccent({
    character,
    dialogue: spokenText,
    scriptText,
  });
  const explicitSpeakerOverride =
    character?.voiceId && VALID_QWEN3_SPEAKERS.has(character.voiceId)
      ? character.voiceId
      : voiceOverride && VALID_QWEN3_SPEAKERS.has(voiceOverride.trim())
        ? voiceOverride.trim()
        : undefined;
  const speaker = resolveQwen3Speaker(
    profile,
    explicitSpeakerOverride,
    resolvedAccent
  );
  const instruct = buildEmotionActingInstruct(
    data.emotion,
    profile,
    spokenText,
    directorStyleId,
    resolvedAccent
  );
  const hasChinese = /[\u4e00-\u9fff]/.test(spokenText);

  // Use CustomVoice by default for rock-solid cross-shot speaker embedding consistency!
  // Only activate VoiceDesign if explicitly requested via character.voiceId === "voice_design",
  // and even then lock the seed per character instead of per shot.
  let useVoiceDesign = false;
  if (
    !explicitSpeakerOverride &&
    resolvedAccent === "mandarin" &&
    character?.voiceId === "voice_design"
  ) {
    try {
      const inv = await getComfyInventory(serverUrl);
      if (inv?.nodesPresent?.["FB_Qwen3TTSVoiceDesign"]) {
        useVoiceDesign = true;
      }
    } catch {
      useVoiceDesign = false;
    }
  }

  const finalInstruct = useVoiceDesign
    ? buildVoiceDesignInstruct({
        character,
        profile,
        emotion: data.emotion,
        dialogue: spokenText,
        directorStyleId,
        accent: resolvedAccent,
      })
    : instruct;

  const characterSeed = computeCharacterVoiceSeed(character, data.speakerAlias);

  const wf = injectComfyTemplate(
    useVoiceDesign
      ? QWEN3_TTS_VOICE_DESIGN_COMFY_TEMPLATE
      : QWEN3_TTS_COMFY_TEMPLATE,
    {
      TEXT: spokenText,
      SPEAKER: speaker,
      LANGUAGE: hasChinese ? "Chinese" : "Auto",
      SEED: characterSeed,
      INSTRUCT: finalInstruct,
    }
  );

  params.onLog?.(
    "info",
    `调用 ComfyUI Qwen3-TTS 1.7B${useVoiceDesign ? " (VoiceDesign 独立捏声线)" : ""}：音色 ${useVoiceDesign ? profile : speaker} (${profile}) · 口音「${resolvedAccent}」· 情绪「${data.emotion}」`,
    { speaker, profile, accent: resolvedAccent, useVoiceDesign, instruct: finalInstruct }
  );

  const comfyRes = await executeComfyWorkflow({
    serverUrl,
    workflow: wf,
    contentHash,
    mediaKind: "audio",
    onProgress: params.onProgress,
    onLog: params.onLog,
  });

  // Transcode downloaded MP3/FLAC into clean 24kHz PCM WAV with subtle multi-male timbre differentiation
  const srcPath = resolveLocalMediaPath(comfyRes.fileUrl);
  let finalUrl = comfyRes.fileUrl;
  let probePath = srcPath ?? "";

  if (srcPath) {
    const wavName = `tts_qwen3_${contentHash.slice(0, 12)}.wav`;
    const wavPath = path.join(GENERATED_DIR, wavName);
    try {
      const af = buildDistinctQwen3VoiceFilter({
        character,
        speaker,
        profile,
        speed: data.speed || 1.0,
        usedVoiceDesign: useVoiceDesign,
      });
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-i",
          srcPath,
          "-ar",
          "24000",
          "-af",
          af,
          "-ar",
          "24000",
          "-ac",
          "1",
          "-c:a",
          "pcm_s16le",
          wavPath,
        ],
        { timeout: 15_000, windowsHide: true }
      );
      finalUrl = `/api/media/${wavName}`;
      probePath = wavPath;
    } catch {
      // keep original mp3 if ffmpeg transcode fails
    }
  }

  const fallbackSec = Number(
    Math.max(1.8, (spokenText.length * 0.22) / (data.speed || 1)).toFixed(1)
  );
  const durationSec = probePath
    ? await probeAudioDuration(probePath, fallbackSec)
    : fallbackSec;

  return {
    summary: `Qwen3-TTS 神经配音 · ${data.speakerAlias || "旁白"} [${speaker}/${data.emotion}] · ${durationSec}s`,
    audioUrl: finalUrl,
    durationSec,
    text: data.dialogue,
    comfyPromptId: comfyRes.promptId,
    provider: `live:comfyui-qwen3-tts:${speaker}`,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Live TTS adapter supporting OpenAI-compatible /audio/speech, self-hosted CosyVoice,
 * and Fish Speech servers. Downloads audio locally and probes exact duration for Audio-First pacing.
 */
export async function runLiveTTS(params: {
  data: TTSNodeData;
  settings: RuntimeSettings["tts"];
  contentHash: string;
}): Promise<NodeOutputPayload> {
  const { data, settings, contentHash } = params;
  const base = settings.baseUrl.replace(/\/$/, "");
  if (!base) {
    throw new Error("未配置 Live TTS 服务地址");
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(settings.apiKey ? { Authorization: `Bearer ${settings.apiKey}` } : {}),
  };

  let endpoint = `${base}/audio/speech`;
  let body: Record<string, unknown>;
  let ext = ".mp3";

  if (settings.provider === "cosyvoice") {
    endpoint = `${base}/api/v1/tts`;
    ext = ".wav";
    body = {
      text: data.dialogue,
      speaker: settings.voice || data.speakerAlias || "中文女",
      emotion: data.emotion,
      speed: data.speed || 1.0,
    };
  } else if (settings.provider === "fish-speech") {
    endpoint = `${base}/v1/tts`;
    ext = ".wav";
    body = {
      text: `(${data.emotion}) ${data.dialogue}`,
      reference_id: settings.voice || undefined,
      format: "wav",
    };
  } else {
    // openai-tts compatible
    body = {
      model: "tts-1",
      voice: settings.voice || "alloy",
      input: data.dialogue,
      speed: data.speed || 1.0,
    };
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Live TTS HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }

  await fs.mkdir(GENERATED_DIR, { recursive: true });
  const fileName = `tts_live_${contentHash.slice(0, 12)}${ext}`;
  const fullPath = path.join(GENERATED_DIR, fileName);
  const bytes = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(fullPath, bytes);

  const fallbackSec = Number(
    Math.max(2.0, (data.dialogue.length * 0.21) / (data.speed || 1)).toFixed(1)
  );
  const durationSec = await probeAudioDuration(fullPath, fallbackSec);

  return {
    summary: `Live ${settings.provider} (${data.emotion}) · 精准时长 ${durationSec}s`,
    audioUrl: `/api/media/${fileName}`,
    durationSec,
    text: data.dialogue,
    provider: `live:${settings.provider}`,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Aligns a video clip's duration and frame rate (e.g. 25fps for LatentSync) to the exact
 * spoken duration of its paired TTS audio track (supporting full 5–15s shots).
 * If the raw GPU video (e.g. Wan2.2 5s pass) is shorter than a 8–15s speech track, it
 * seamlessly extends the video via reverse ping-pong looping so motion stays fluid with zero
 * frozen frames and zero mid-sentence audio cutoffs before Lip-Sync or playback.
 */
export async function alignVideoToAudioDuration(params: {
  videoUrl: string;
  audioUrl?: string;
  targetDurationSec?: number;
  targetFps?: number;
  contentHash: string;
}): Promise<{ videoUrl: string; durationSec: number }> {
  const videoPath = resolveLocalMediaPath(params.videoUrl);
  if (!videoPath) {
    return { videoUrl: params.videoUrl, durationSec: params.targetDurationSec ?? 5 };
  }
  try {
    await fs.access(videoPath);
  } catch {
    return { videoUrl: params.videoUrl, durationSec: params.targetDurationSec ?? 5 };
  }

  const audioPath = params.audioUrl ? resolveLocalMediaPath(params.audioUrl) : null;
  let hasAudio = false;
  if (audioPath) {
    try {
      await fs.access(audioPath);
      hasAudio = true;
    } catch {
      hasAudio = false;
    }
  }

  const [vidDur, audDur] = await Promise.all([
    probeAudioDuration(videoPath, params.targetDurationSec ?? 5),
    hasAudio && audioPath ? probeAudioDuration(audioPath, 0) : Promise.resolve(0),
  ]);

  const desiredDur = Number(
    Math.min(
      15,
      Math.max(
        vidDur,
        audDur > 0 ? audDur + 0.15 : 0,
        params.targetDurationSec ?? 0
      )
    ).toFixed(2)
  );
  const fps = params.targetFps ?? 25;

  // Skip re-encoding if duration already matches closely and no fps/audio sync is needed
  if (!hasAudio && Math.abs(vidDur - desiredDur) < 0.25 && !params.targetFps) {
    return { videoUrl: params.videoUrl, durationSec: vidDur };
  }

  const alignedName = `synced_${fps}fps_${params.contentHash.slice(0, 12)}.mp4`;
  const alignedPath = path.join(GENERATED_DIR, alignedName);

  try {
    const needsExtend = desiredDur > vidDur + 0.15;
    const args: string[] = ["-y"];

    if (needsExtend) {
      // Seamless forward + reverse ping-pong loop so 5s GPU motion smoothly covers 6–15s speech!
      args.push("-i", videoPath);
      if (hasAudio && audioPath) {
        args.push("-i", audioPath);
      }
      const videoFilter = `[0:v]fps=${fps},setpts=PTS-STARTPTS,split[fwd][rev_in];[rev_in]reverse,setpts=PTS-STARTPTS[rev];[fwd][rev]concat=n=2:v=1:a=0,loop=loop=4:size=32767:start=0,trim=0:${desiredDur.toFixed(2)},setpts=PTS-STARTPTS,format=yuv420p[vout]`;
      if (hasAudio && audioPath) {
        const filterComplex = `${videoFilter};[1:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=${desiredDur.toFixed(2)},atrim=0:${desiredDur.toFixed(2)},asetpts=PTS-STARTPTS[aout]`;
        args.push(
          "-filter_complex",
          filterComplex,
          "-map",
          "[vout]",
          "-map",
          "[aout]"
        );
      } else {
        args.push("-filter_complex", videoFilter, "-map", "[vout]");
      }
    } else {
      args.push("-i", videoPath);
      if (hasAudio && audioPath) {
        args.push("-i", audioPath);
        args.push(
          "-filter_complex",
          `[0:v]fps=${fps},trim=0:${desiredDur.toFixed(2)},setpts=PTS-STARTPTS,format=yuv420p[vout];[1:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=${desiredDur.toFixed(2)},atrim=0:${desiredDur.toFixed(2)},asetpts=PTS-STARTPTS[aout]`,
          "-map",
          "[vout]",
          "-map",
          "[aout]"
        );
      } else {
        args.push(
          "-vf",
          `fps=${fps},trim=0:${desiredDur.toFixed(2)},setpts=PTS-STARTPTS,format=yuv420p`
        );
      }
    }

    args.push(
      "-t",
      desiredDur.toFixed(2),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-pix_fmt",
      "yuv420p",
      ...(hasAudio ? ["-c:a", "aac", "-b:a", "128k"] : ["-an"]),
      "-movflags",
      "+faststart",
      alignedPath
    );

    await execFileAsync("ffmpeg", args, { timeout: 35_000, windowsHide: true });
    return { videoUrl: `/api/media/${alignedName}`, durationSec: desiredDur };
  } catch {
    return { videoUrl: params.videoUrl, durationSec: desiredDur };
  }
}

/**
 * Muxes a real TTS speech track into a silent I2V MP4 (e.g. from ComfyUI Wan2.2 / LTX-2)
 * so the clip immediately plays with synchronized spoken dialogue on the canvas and in exports.
 */
export async function muxAudioIntoVideo(params: {
  videoUrl: string;
  audioUrl?: string;
  contentHash: string;
}): Promise<string> {
  if (!params.audioUrl) return params.videoUrl;
  const aligned = await alignVideoToAudioDuration({
    videoUrl: params.videoUrl,
    audioUrl: params.audioUrl,
    targetFps: 24,
    contentHash: params.contentHash,
  });
  return aligned.videoUrl;
}
