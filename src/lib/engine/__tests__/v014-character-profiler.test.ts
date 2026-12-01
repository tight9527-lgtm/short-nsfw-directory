import fs from "fs/promises";
import path from "path";
import { describe, expect, it } from "vitest";
import { buildDeterministicCharacterProfile } from "@/lib/agent/characterProfiler";
import { adaptNovelToProject } from "@/lib/agent/novelAdapter";

const SAMPLE_NOVEL = `第1章 情侣酒店
酒店老板是个叫“梅姐”的年轻单身女人，二十八岁，姿色很不错。一身黑色旗袍的梅姐在吧台算账。
在她旁边，是一个年轻的男服务生叫周东飞。这小子看似浮滑，但身材魁梧，吃苦认干，观察力极其敏锐。
第2章 警花查房
周东飞看着办公桌上的工作牌，知道这个有点暴力的漂亮警花，名叫李清芳。李清芳是我们派出所的指导员。
李清芳冷笑道：“楼上那个死胖子叫张达道，是我们派出所的所长，和大学城周围的黑恶势力有勾结。”`;

describe("v0.14 7-Dimension Differentiated Character Visual Lock Profiler", () => {
  it("extracts distinct novel-grounded 7-dimension appearances and outfits with zero template collision", async () => {
    const adapted = await adaptNovelToProject({
      title: "人物外貌差异化测试",
      novelText: SAMPLE_NOVEL,
      genre: "都市动作悬疑微短剧",
      targetEpisodeDurationSec: 60,
      aspectRatio: "9:16",
      enableLipSync: false,
      enableUpscale: false,
    });

    const chars = adapted.project.assets;
    expect(chars.length).toBeGreaterThanOrEqual(3);

    // Every character must have a rich (>= 50 chars), non-boilerplate, unique appearance lock!
    const appearances = chars.map((c) => c.appearance);
    const outfits = chars.map((c) => c.outfit);

    expect(new Set(appearances).size).toBe(chars.length);
    expect(new Set(outfits).size).toBe(chars.length);

    for (const c of chars) {
      expect(c.appearance.length).toBeGreaterThanOrEqual(50);
      expect(c.outfit.length).toBeGreaterThanOrEqual(16);
      expect(c.appearance).not.toContain("电影级东方虚拟角色，轮廓立体，眼神富有戏剧张力");
      // Strictly realistic & grounded: no anime/paper-doll/virtual boilerplate
      expect(c.appearance).not.toMatch(/虚拟男性|虚拟女性|纸片人|动漫/);
      expect(c.styleTags).toContain("photorealistic");
    }

    // Verify authentic plot-grounded cues were mined properly (top-3 recurring chars: 周东飞, 李清芳, 梅姐)
    const zhou = chars.find((c) => c.alias === "周东飞");
    const li = chars.find((c) => c.alias === "李清芳");
    const mei = chars.find((c) => c.alias === "梅姐");

    expect(zhou).toBeDefined();
    expect(zhou?.appearance).toMatch(/23~25岁|181cm|毛孔/);
    expect(zhou?.outfit).toMatch(/服务生|衬衫|牛仔裤/);
    expect(li).toBeDefined();
    expect(li?.role).toContain("派出所指导员");
    expect(li?.outfit).toMatch(/执勤衬衣|工作牌/);
    expect(mei).toBeDefined();
    expect(mei?.outfit).toContain("旗袍");
    expect(mei?.appearance).not.toBe(li?.appearance);
  });

  it("supports variationIndex for plot-consistent wardrobe shifts without breaking age/identity", () => {
    const p1 = buildDeterministicCharacterProfile({
      name: "张达道",
      novelContext: "他叫张达道，是我们派出所的所长，是个死胖子，和黑恶势力有勾结。",
      genre: "都市动作悬疑微短剧",
      slotIndex: 2,
      variationIndex: 0,
    });
    const p2 = buildDeterministicCharacterProfile({
      name: "张达道",
      novelContext: "他叫张达道，是我们派出所的所长，是个死胖子，和黑恶势力有勾结。",
      genre: "都市动作悬疑微短剧",
      slotIndex: 2,
      variationIndex: 1,
    });
    // Both variations MUST stay a 42~46yo overweight middle-aged chief (never morphing into a youth!)
    expect(p1.appearance).toContain("42~46岁");
    expect(p2.appearance).toContain("42~46岁");
    expect(p1.appearance).toContain("啤酒肚");
    expect(p2.appearance).toContain("啤酒肚");
    // Yet wardrobe & mood variant cleanly switch
    expect(p1.outfit).not.toBe(p2.outfit);
    expect(p1.appearance).not.toBe(p2.appearance);
  });

  it("mines real 《妖孽保镖》 full-book context to give 周东飞 / 李清芳 / 梅姐 / 张达道 plot-grounded realistic profiles", async () => {
    const bookPath = path.join(
      process.cwd(),
      "data",
      "books",
      "book_mwxcyaq6_vgx6",
      "full.txt"
    );
    const exists = await fs
      .access(bookPath)
      .then(() => true)
      .catch(() => false);
    if (!exists) return;

    const sample = (await fs.readFile(bookPath, "utf-8")).slice(0, 30000);
    const profiles = ["周东飞", "李清芳", "梅姐", "张达道"].map((name, idx) =>
      buildDeterministicCharacterProfile({
        name,
        genre: "都市动作悬疑微短剧",
        novelContext: sample,
        slotIndex: idx,
      })
    );

    expect(new Set(profiles.map((p) => p.appearance)).size).toBe(4);
    expect(new Set(profiles.map((p) => p.outfit)).size).toBe(4);
    expect(profiles[0].outfit).toContain("服务生"); // 周东飞：小酒店打工服务生
    expect(profiles[1].role).toContain("派出所指导员"); // 李清芳：基层女警
    expect(profiles[2].outfit).toContain("旗袍"); // 梅姐：黑色旗袍女老板
    expect(profiles[3].appearance).toContain("啤酒肚"); // 张达道：中年微胖所长
  });
});
