import { describe, expect, it } from "vitest";
import {
  adaptNovelToProject,
  extractCharactersFromNovel,
} from "@/lib/agent/novelAdapter";

describe("v0.24 Full Cast Multi-Character Extraction (No 3-Character Cap)", () => {
  const SIX_CHAR_NOVEL = `
第一章：暗夜群像
暴雨夜的心怡酒店大堂里，周东飞站在柜台后笑着擦拭玻璃杯。
梅姐倚在前台冷笑道：“周东飞，今晚张达道肯定还会带人来找茬，你可得盯紧了。”
话音未落，李清芳推门走进大堂，眉头微蹙说道：“梅姐，刚才街口出事了，张达道正带着王虎往这边赶！”
门外脚步声杂乱，张达道大步迈进门喝道：“周东飞，把刚才藏在楼上的陈默交出来！”
王虎在一旁冷笑挥手：“别跟他们废话，直接搜！”
此时楼梯拐角传来沉稳脚步声，陈默缓缓走下台阶开口道：“张达道，不用搜了，你要的账本就在我手里。”
周东飞挡在陈默与梅姐身前，李清芳立刻亮出证件拦住王虎。
`;

  it("extracts all 6 distinct speaking characters instead of truncating at 3", () => {
    const chars = extractCharactersFromNovel(SIX_CHAR_NOVEL, "都市动作悬疑微短剧");
    const aliases = chars.map((c) => c.alias);

    expect(chars.length).toBeGreaterThanOrEqual(6);
    for (const expected of ["周东飞", "梅姐", "李清芳", "张达道", "王虎", "陈默"]) {
      expect(aliases).toContain(expected);
    }
  });

  it("preserves all 6 characters in project assets and episode canvas graph during adaptNovelToProject", async () => {
    const adapted = await adaptNovelToProject({
      title: "群像暗夜测试",
      novelText: SIX_CHAR_NOVEL,
      genre: "都市动作悬疑微短剧",
      targetEpisodeDurationSec: 40,
      episodeCount: 1,
      shotsPerEpisode: 4,
      aspectRatio: "9:16",
      enableLipSync: true,
      enableUpscale: false,
    });

    expect(adapted.project.assets.length).toBeGreaterThanOrEqual(6);
    expect(adapted.summary.characterCount).toBeGreaterThanOrEqual(6);
    const charNodes = adapted.project.episodes![0].nodes.filter(
      (n) => n.data.nodeType === "character"
    );
    expect(charNodes.length).toBeGreaterThanOrEqual(6);
  });
});
