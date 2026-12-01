import { describe, expect, it } from "vitest";
import fs from "fs/promises";
import {
  buildEmotionActingInstruct,
  detectExplicitCharacterAccent,
  inferVoiceProfile,
  resolveQwen3Speaker,
  runLocalSpeechTTS,
} from "@/lib/engine/adapters/tts";
import { resolveLocalMediaPath } from "@/lib/engine/cache";
import { QWEN3_TTS_COMFY_TEMPLATE, injectComfyTemplate } from "@/lib/engine/adapters/comfyui-templates";
import type { CharacterAsset, TTSNodeData } from "@/types/workflow";

describe("v0.16 Real Human Speech TTS & Multi-Role Voice Shaping", () => {
  it("infers distinct voice profiles and Qwen3-TTS speakers for male bodyguard, female heiress, antagonist, and narrator", () => {
    const bodyguard: CharacterAsset = {
      id: "c1",
      name: "周东飞",
      alias: "周东飞",
      role: "前特战保镖男主",
      appearance: "28岁硬朗男性，冷峻目光",
      outfit: "黑色防风夹克",
      styleTags: "cinematic",
      loraName: "none",
      voiceId: "male-deep",
      accentColor: "#38BDF8",
      referenceImages: [],
      syntheticOnly: true,
    };
    const heiress: CharacterAsset = {
      id: "c2",
      name: "李清芳",
      alias: "李清芳",
      role: "高冷女总裁大小姐",
      appearance: "25岁清冷女性",
      outfit: "米白真丝风衣",
      styleTags: "cinematic",
      loraName: "none",
      voiceId: "female-cold",
      accentColor: "#F472B6",
      referenceImages: [],
      syntheticOnly: true,
    };
    const villain: CharacterAsset = {
      id: "c3",
      name: "张达",
      alias: "张达",
      role: "嚣张纨绔反派少爷",
      appearance: "26岁青年男子",
      outfit: "酒红丝绒西装",
      styleTags: "cinematic",
      loraName: "none",
      voiceId: "male-sharp",
      accentColor: "#EF4444",
      referenceImages: [],
      syntheticOnly: true,
    };

    const p1 = inferVoiceProfile({ speakerAlias: "周东飞", character: bodyguard });
    const p2 = inferVoiceProfile({ speakerAlias: "李清芳", character: heiress });
    const p3 = inferVoiceProfile({ speakerAlias: "张达", character: villain });
    const p4 = inferVoiceProfile({ speakerAlias: "旁白" });

    expect(p1).toBe("male_deep");
    expect(p2).toBe("female_crisp");
    expect(p3).toBe("male_young");
    expect(p4).toBe("narrator");

    // Default Mandarin-first speakers: NO accidental Sichuan (Eric) or Beijing (Dylan) dialect!
    expect(resolveQwen3Speaker(p1)).toBe("Uncle_fu");
    expect(resolveQwen3Speaker(p2)).toBe("Vivian");
    expect(resolveQwen3Speaker(p3)).toBe("Uncle_fu");
    expect(resolveQwen3Speaker(p4)).toBe("Uncle_fu");
    expect(resolveQwen3Speaker(p1, "Ryan")).toBe("Ryan");

    // Dialect speakers ONLY activate when the character/script explicitly specifies a spoken accent
    expect(resolveQwen3Speaker(p3, undefined, "sichuan")).toBe("Eric");
    expect(resolveQwen3Speaker(p4, undefined, "beijing")).toBe("Dylan");

    // Mere birthplace without spoken-accent cue MUST remain pure standard Mandarin
    expect(
      detectExplicitCharacterAccent({
        character: { name: "老王", alias: "老王", role: "成都来的保安" },
        scriptText: "老王是四川成都人，站在门口警戒。",
      })
    ).toBe("mandarin");

    // Explicit regional origin + speaking accent cue activates Sichuan accent
    expect(
      detectExplicitCharacterAccent({
        character: { name: "老王", alias: "老王", role: "成都保安" },
        scriptText: "老王来自成都，一开口说话带着浓重四川口音：‘莫慌，我来处理！’",
      })
    ).toBe("sichuan");

    // Explicit Beijing speaking accent activates Beijing accent
    expect(
      detectExplicitCharacterAccent({
        character: { name: "赵大爷", alias: "赵大爷", role: "胡同大爷" },
        scriptText: "赵大爷操着一口地道京片子笑道：‘您今儿个来早了！’",
      })
    ).toBe("beijing");
  });

  it("injects Qwen3-TTS ComfyUI template cleanly with vivid standard Mandarin emotion acting instructions", () => {
    const instruct = buildEmotionActingInstruct("愤怒", "male_deep");
    expect(instruct).toContain("标准普通话");
    expect(instruct).toContain("男声");
    expect(instruct).toContain("压迫感");

    const sichuanInstruct = buildEmotionActingInstruct(
      "愤怒",
      "male_young",
      "莫跑！",
      undefined,
      "sichuan"
    );
    expect(sichuanInstruct).toContain("四川口音");

    const wf = injectComfyTemplate(QWEN3_TTS_COMFY_TEMPLATE, {
      TEXT: "大小姐，退后一步，这里交给我。",
      SPEAKER: "Uncle_fu",
      LANGUAGE: "Chinese",
      SEED: 42,
      INSTRUCT: instruct,
    }) as Record<string, { class_type: string; inputs: Record<string, unknown> }>;

    expect(wf["40"].class_type).toBe("FB_Qwen3TTSCustomVoice");
    expect(wf["40"].inputs.speaker).toBe("Uncle_fu");
    expect(wf["40"].inputs.language).toBe("Chinese");
    expect(wf["41"].class_type).toBe("SaveAudioMP3");
  });

  it("synthesizes real spoken Chinese WAV audio locally via Windows SAPI + FFmpeg (not demo sine tones)", async () => {
    const ttsNode: TTSNodeData = {
      label: "配音测试",
      nodeType: "tts",
      status: "idle",
      progress: 0,
      shotIndex: 1,
      dialogue: "大小姐，退后一步，这里交给我。",
      speakerAlias: "周东飞",
      emotion: "冷静",
      speed: 1.0,
      voiceProfile: "male_deep",
      provider: "local-speech",
    };

    const res = await runLocalSpeechTTS({
      data: ttsNode,
      contentHash: "v016testrealspeech01",
    });

    expect(res.provider).toBe("local-speech:male_deep");
    expect(res.audioUrl).toMatch(/^\/api\/media\/tts_voice_.*\.wav$/);
    expect(res.durationSec).toBeGreaterThan(1.5);
    expect(res.summary).toContain("真实人声配音");

    const diskPath = resolveLocalMediaPath(res.audioUrl);
    expect(diskPath).toBeTruthy();
    const stat = await fs.stat(diskPath!);
    expect(stat.size).toBeGreaterThan(40_000);
  });
});
