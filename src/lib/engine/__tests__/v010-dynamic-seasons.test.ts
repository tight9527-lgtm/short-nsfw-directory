import { describe, expect, it } from "vitest";
import { planDramaStructure } from "@/lib/agent/seasonPlanner";
import { adaptNovelToProject } from "@/lib/agent/novelAdapter";
import { saveProject } from "@/lib/storage/projects";
import { getHarnessRunRecord, startHarnessRun } from "@/lib/harness/runner";

const MULTI_VOLUME_NOVEL = `第一卷：暗潮初现

第一章：雨夜天台
深秋暴雨夜，霓虹雨水拍打着金融塔顶层的湿滑玻璃幕墙。沈青鸢撑着黑伞站在风口，举起加密芯片冷冷道：“三年前地下拍卖厅那份失踪的协议，今晚必须有个结果。”
顾沉舟解开黑色羊绒大衣，低声回道：“那份协议是我亲手藏起来保护你的，白薇已经带人封锁顶层。”

第二章：走廊突围
暗红警示灯在地下金属走廊闪烁，白薇带着安保小队堵住电梯口，厉声喝道：“把芯片交出来！”
沈青鸢引爆全息干扰装置，全场骤暗，两人破窗潜入暴雨街道，密钥倒计时悄然亮起。

第二卷：风暴升级

第三章：秘密实验室
凌晨三点的全息暗室，沈青鸢破译三年前原始录音，震惊地发现真正出卖父亲的是代号“夜枭”的神秘幕后人。
顾沉舟握紧她的手腕：“明晚的慈善晚宴，是我们唯一能掀翻董事会的机会。”

第四章：宴会厅反杀
水晶吊灯下，白薇宣布强行收购沈氏残余股权。巨幕突然被黑客接管，当年违规证据当众曝光！
沈青鸢缓步登台：“白总监，这份贺礼你还满意吗？”

第三卷：终局清算

第五章：港口对峙
海风呼啸的集装箱码头，白薇按下引爆倒计时：“真正操盘的是境外夜枭，你们根本赢不了！”
顾沉舟纵身跃上吊臂截断信号源，沈青鸢锁定夜枭最后一次卫星跳板地址。

第六章：暗影再临
黎明破晓，董事会在资本雪崩中瓦解，而沈青鸢手机收到匿名短信：“第一局算你们赢，下一季的棋盘在海外。”`;

describe("v0.10 Dynamic Agent Season & Episode Pacing Planner", () => {
  it("dynamically varies episode count based on targetEpisodeDurationSec for the same novel", async () => {
    const plan30 = await planDramaStructure({
      novelText: MULTI_VOLUME_NOVEL,
      genre: "都市悬疑情感微短剧",
      targetEpisodeDurationSec: 30,
    });
    const plan120 = await planDramaStructure({
      novelText: MULTI_VOLUME_NOVEL,
      genre: "都市悬疑情感微短剧",
      targetEpisodeDurationSec: 120,
    });

    expect(plan30.totalEpisodes).toBeGreaterThan(plan120.totalEpisodes);
    expect(plan30.planningMode).toBe("auto-agent");
    expect(plan30.rationale).toContain("30s");
    expect(plan120.rationale).toContain("120s");
  });

  it("autonomously splits a 3-volume novel into 3 Seasons with S01E01..S03Exx codes", async () => {
    const res = await adaptNovelToProject({
      title: "夜枭迷局",
      novelText: MULTI_VOLUME_NOVEL,
      genre: "都市悬疑情感微短剧",
      targetEpisodeDurationSec: 45,
      aspectRatio: "9:16",
      enableLipSync: false,
      enableUpscale: false,
    });

    expect(res.seasonPlan.totalSeasons).toBe(3);
    expect(res.seasonPlan.seasons.map((s) => s.code)).toEqual(["S01", "S02", "S03"]);
    expect(res.seasonPlan.totalEpisodes).toBeGreaterThanOrEqual(6);
    expect(res.project.seasonPlan?.totalSeasons).toBe(3);
    expect(res.project.episodes?.[0].code).toBe("S01E01");
    expect(res.summary.seasonCount).toBe(3);
    expect(res.summary.targetEpisodeDurationSec).toBe(45);
  });

  it("lazy-materializes and executes a specific Season (season_02) in Harness Runner", async () => {
    const res = await adaptNovelToProject({
      title: "按需物化多季测试",
      novelText: MULTI_VOLUME_NOVEL,
      genre: "都市悬疑情感微短剧",
      targetEpisodeDurationSec: 60,
      maxMaterializedEpisodes: 2, // Only materialize first 2 eps up front; Season 2 stays lazy!
      aspectRatio: "9:16",
      enableLipSync: false,
      enableUpscale: false,
    });

    expect(res.project.episodes?.length).toBe(2);
    expect(res.seasonPlan.totalSeasons).toBe(3);
    await saveProject(res.project);

    const started = await startHarnessRun({
      projectId: res.project.id,
      seasonId: "season_02",
      recipe: {
        tier: "draft",
        passScore: 75,
        gates: [],
        autoExportMp4: false,
        budget: {
          maxCostCny: 5.0,
          maxCostUsd: 2.0,
          maxIterations: 1,
          maxRetriesPerShot: 1,
        },
      },
    });

    let rec = await getHarnessRunRecord(started.runId);
    const t0 = Date.now();
    while (rec && rec.status === "running" && Date.now() - t0 < 20_000) {
      await new Promise((r) => setTimeout(r, 150));
      rec = await getHarnessRunRecord(started.runId);
    }

    expect(rec?.status).toBe("completed");
    expect(rec?.deliverables.length).toBeGreaterThanOrEqual(1);
    expect(rec?.deliverables[0].episodeCode.startsWith("S02")).toBe(true);
  }, 25_000);
});
