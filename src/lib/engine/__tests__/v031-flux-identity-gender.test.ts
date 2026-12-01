import { describe, expect, it } from "vitest";
import {
  buildGenderAwareNegativePrompt,
  compileCharacterPortraitPromptForFlux,
  compileShotT2IPromptForFlux,
  inferVisualGender,
} from "@/lib/engine/fluxPromptCompiler";
import { resolveAssetContext } from "@/lib/assets/resolver";
import type { CharacterAsset } from "@/types/workflow";

const MALE_LEAD: CharacterAsset = {
  id: "char_male_lead",
  name: "周东飞",
  alias: "周东飞",
  role: "男主 · 酒店打工青年 / 隐锋退伍保镖",
  appearance:
    "24岁真实中国青年男性，身高181cm，宽肩窄腰，硬朗方正下颌，短碎发，健康微麦色肤质，淡胡茬",
  outfit: "微皱白色纯棉短袖衬衫外搭藏青马甲，深蓝牛仔裤",
  styleTags: "35mm cinema still",
  loraName: "none",
  voiceId: "Uncle_fu",
  accentColor: "#38BDF8",
  referenceImages: [],
  syntheticOnly: true,
};

const MALE_VILLAIN: CharacterAsset = {
  id: "char_male_villain",
  name: "赵所长",
  alias: "赵所长",
  role: "反派 · 基层中年派出所所长",
  appearance:
    "46岁中年男性，微胖发福，花白短背头，戴金丝眼镜，眉尾旧疤，世故阴沉",
  outfit: "深藏青执勤制服外套配黑西裤",
  styleTags: "35mm cinema still",
  loraName: "none",
  voiceId: "Uncle_fu",
  accentColor: "#EF4444",
  referenceImages: [],
  syntheticOnly: true,
};

const FEMALE_LEAD: CharacterAsset = {
  id: "char_female_lead",
  name: "李清芳",
  alias: "李清芳",
  role: "女主 · 基层派出所指导员",
  appearance:
    "25岁真实中国年轻女性，鹅蛋脸，乌黑长发高束马尾，清亮杏眼，素颜白皙肤质",
  outfit: "浅蓝纯棉长袖衬衣配深藏青高腰西裤",
  styleTags: "35mm cinema still",
  loraName: "none",
  voiceId: "Vivian",
  accentColor: "#F472B6",
  referenceImages: [],
  syntheticOnly: true,
};

describe("v0.31 Flux English visual compiler, strict gender locking & anti-same-face cast differentiation", () => {
  it("accurately infers male vs female and emits pure English Flux prompts with zero Chinese <unk> collapse", () => {
    expect(inferVisualGender(MALE_LEAD)).toBe("male");
    expect(inferVisualGender(MALE_VILLAIN)).toBe("male");
    expect(inferVisualGender(FEMALE_LEAD)).toBe("female");

    const malePortrait = compileCharacterPortraitPromptForFlux({
      character: MALE_LEAD,
    });
    const villainPortrait = compileCharacterPortraitPromptForFlux({
      character: MALE_VILLAIN,
    });
    const femalePortrait = compileCharacterPortraitPromptForFlux({
      character: FEMALE_LEAD,
    });

    // Pure English (zero CJK characters that Flux CLIP-L/T5-XXL turns into <unk>!)
    expect(malePortrait.prompt).not.toMatch(/[\u4e00-\u9fff]/);
    expect(villainPortrait.prompt).not.toMatch(/[\u4e00-\u9fff]/);
    expect(femalePortrait.prompt).not.toMatch(/[\u4e00-\u9fff]/);

    // Explicit male gender lock at front of prompt & female suppressed in negativePrompt
    expect(malePortrait.gender).toBe("male");
    expect(malePortrait.prompt).toContain("ONE CHINESE MAN");
    expect(malePortrait.prompt).toContain("1man, adult male");
    expect(malePortrait.prompt).not.toContain("1woman");
    expect(malePortrait.negativePrompt).toContain("woman, female, girl");

    // Distinct characters get genuinely distinct age/features/wardrobe & distinct seeds!
    expect(malePortrait.distinctSeed).not.toBe(villainPortrait.distinctSeed);
    expect(malePortrait.distinctSeed).not.toBe(femalePortrait.distinctSeed);
    expect(malePortrait.prompt).not.toBe(villainPortrait.prompt);
    expect(villainPortrait.prompt).toContain("46-year-old");
    expect(villainPortrait.prompt).toContain("eyeglasses");

    // Female lead gets explicit woman lock
    expect(femalePortrait.gender).toBe("female");
    expect(femalePortrait.prompt).toContain("ONE CHINESE WOMAN");
    expect(femalePortrait.prompt).toContain("high ponytail");
    expect(femalePortrait.negativePrompt).toContain("man, male, boy, beard");
  });

  it("prevents off-screen wired female character from polluting a solo male shot in resolveAssetContext", async () => {
    // Even if FEMALE_LEAD is wired first via connectedAssets, a shot mentioning ONLY @周东飞
    // must strictly lock to @周东飞 alone!
    const resolved = resolveAssetContext({
      prompt: "暴雨霓虹天台特写，@周东飞 眼神冷峻转身逼视镜头",
      vaultAssets: [FEMALE_LEAD, MALE_LEAD, MALE_VILLAIN],
      connectedAssets: [FEMALE_LEAD, MALE_LEAD],
    });

    expect(resolved.matchedAliases).toEqual(["@周东飞"]);
    expect(resolved.matchedAssets).toHaveLength(1);
    expect(resolved.matchedAssets[0].id).toBe(MALE_LEAD.id);

    const shotCompiled = await compileShotT2IPromptForFlux({
      rawChinesePrompt: "暴雨霓虹天台特写，@周东飞 眼神冷峻转身逼视镜头",
      compiledPrompt: resolved.compiledPrompt,
      matchedAssets: resolved.matchedAssets,
      matchedScenes: [],
    });

    expect(shotCompiled.gendersPresent).toEqual(["male"]);
    expect(shotCompiled.prompt).toContain("ONE CHINESE MAN");
    expect(shotCompiled.prompt).not.toMatch(/[\u4e00-\u9fff]/);
    expect(shotCompiled.negativePrompt).toContain("woman, female");

    // Two-shot keeps both distinct characters without mixing single-gender negative blocks
    const twoShotNeg = buildGenderAwareNegativePrompt(["male", "female"]);
    expect(twoShotNeg).not.toContain("woman, female");
    expect(twoShotNeg).not.toContain("man, male");
  });
});
