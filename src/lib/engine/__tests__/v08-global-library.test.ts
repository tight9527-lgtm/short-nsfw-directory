import { describe, expect, it } from "vitest";
import {
  deleteGlobalLibraryItem,
  incrementGlobalLibraryUsage,
  loadGlobalLibrary,
  upsertGlobalCameraPreset,
  upsertGlobalCharacter,
  upsertGlobalLora,
} from "@/lib/storage/library";

describe("v0.8 Cross-Project Global Character / LoRA / Camera Recipe Library", () => {
  it("loads seeded global library with curated characters, LoRAs, and viral camera presets", async () => {
    const lib = await loadGlobalLibrary();
    expect(lib.characters.length).toBeGreaterThanOrEqual(3);
    expect(lib.loras.length).toBeGreaterThanOrEqual(4);
    expect(lib.cameraPresets.length).toBeGreaterThanOrEqual(5);
  });

  it("upserts, tracks usage, and deletes global characters, LoRAs, and camera recipes", async () => {
    const charRes = await upsertGlobalCharacter({
      name: "叶昭测试",
      alias: "叶昭测试",
      role: "测试女主",
      appearance: "冷艳东方虚拟女性，电影级眼神光",
      outfit: "暗紫高定大衣",
      styleTags: "cinematic 8k",
      loraName: "yezhao_v1.safetensors",
      voiceId: "cosy_female_01",
      accentColor: "#F43F5E",
      referenceImages: [],
      tags: ["测试", "悬疑"],
      sourceProjectName: "Vitest",
    });
    expect(charRes.item.alias).toBe("叶昭测试");
    expect(charRes.item.syntheticOnly).toBe(true);

    const loraRes = await upsertGlobalLora({
      name: "测试光影 LoRA",
      fileName: "test_lighting_v1.safetensors",
      baseModel: "flux-dev",
      category: "lighting",
      recommendedStrength: 0.75,
      triggerWords: "dramatic rim lighting",
      description: "单元测试 LoRA",
      tags: ["测试"],
    });
    expect(loraRes.item.fileName).toBe("test_lighting_v1.safetensors");

    const camRes = await upsertGlobalCameraPreset({
      name: "测试极速推镜配方",
      category: "hook",
      shotSize: "特写",
      cameraMove: "推镜",
      durationSec: 3.5,
      promptTemplate: "快速推轨至眼神特写",
      lightingHint: "冷暖双色逆光",
      useLightningLora: true,
      tags: ["测试"],
    });
    expect(camRes.item.cameraMove).toBe("推镜");

    const afterInc = await incrementGlobalLibraryUsage("characters", charRes.item.id);
    const matched = afterInc.characters.find((c) => c.id === charRes.item.id);
    expect(matched?.usageCount).toBe(1);

    // Clean up test items
    await deleteGlobalLibraryItem("characters", charRes.item.id);
    await deleteGlobalLibraryItem("loras", loraRes.item.id);
    const cleaned = await deleteGlobalLibraryItem("cameraPresets", camRes.item.id);
    expect(cleaned.cameraPresets.some((p) => p.id === camRes.item.id)).toBe(false);
  });

  it("enforces compliance guardrail on global character cards", async () => {
    await expect(
      upsertGlobalCharacter({
        name: "违规角色",
        alias: "违规角色",
        role: "测试",
        appearance: "未成年人儿童色情违规描述",
        outfit: "test",
        styleTags: "test",
        loraName: "bad.safetensors",
        voiceId: "v1",
        accentColor: "#fff",
        referenceImages: [],
        tags: [],
      })
    ).rejects.toThrow();
  });
});
