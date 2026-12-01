import { describe, expect, it } from "vitest";
import { resolveAssetContext } from "../resolver";
import type { CharacterAsset } from "@/types/workflow";

const sampleAssets: CharacterAsset[] = [
  {
    id: "a1",
    name: "林风",
    alias: "林风",
    role: "男主",
    appearance: "黑发冷峻东方男性",
    outfit: "暗灰机能风衣",
    styleTags: "neo-noir, 8k",
    loraName: "linfeng_v2.safetensors",
    voiceId: "v1",
    accentColor: "#38BDF8",
    referenceImages: ["/generated/c1.svg"],
    syntheticOnly: true,
  },
  {
    id: "a2",
    name: "苏璃",
    alias: "苏璃",
    role: "女主",
    appearance: "银白短发琥珀瞳",
    outfit: "哑光黑战术皮衣",
    styleTags: "neon rim light",
    loraName: "suli_v1.safetensors",
    voiceId: "v2",
    accentColor: "#F43F5E",
    referenceImages: ["/generated/c2.svg"],
    syntheticOnly: true,
  },
];

describe("@Asset context resolver", () => {
  it("expands multiple @mentions and collects deduplicated LoRAs and references", () => {
    const res = resolveAssetContext({
      prompt: "雨夜天台上，@林风 与 @苏璃 面对面站立",
      vaultAssets: sampleAssets,
    });

    expect(res.matchedAliases).toEqual(["@林风", "@苏璃"]);
    expect(res.compiledPrompt).toContain("林风(黑发冷峻东方男性, 暗灰机能风衣)");
    expect(res.compiledPrompt).toContain("苏璃(银白短发琥珀瞳, 哑光黑战术皮衣)");
    expect(res.compiledPrompt).toContain("Style Lock:");
    expect(res.loraList).toEqual(["linfeng_v2.safetensors", "suli_v1.safetensors"]);
    expect(res.referenceImages).toEqual(["/generated/c1.svg", "/generated/c2.svg"]);
  });

  it("changes assetDigest whenever locked character traits change", () => {
    const r1 = resolveAssetContext({
      prompt: "@林风 拔剑",
      vaultAssets: sampleAssets,
    });
    const modified = [{ ...sampleAssets[0], outfit: "白色长袍" }, sampleAssets[1]];
    const r2 = resolveAssetContext({
      prompt: "@林风 拔剑",
      vaultAssets: modified,
    });

    expect(r1.assetDigest).not.toBe(r2.assetDigest);
  });
});
