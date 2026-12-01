import fs from "fs/promises";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  decodeNovelBuffer,
  indexFullBook,
  isStrictVolumeHeading,
  readBookChapterRange,
} from "@/lib/agent/bookIndexer";
import { planDramaStructure } from "@/lib/agent/seasonPlanner";
import {
  adaptNovelToProject,
  materializeEpisodeWithBookContext,
} from "@/lib/agent/novelAdapter";

const REAL_NOVEL_PATH = path.join(process.cwd(), "妖孽保镖.txt");

describe("v0.11 Full-Book GB18030 Indexing & Multi-Season Battle Test", () => {
  it("rejects prose false positives like '第一部分资料...' as volume headings", () => {
    expect(isStrictVolumeHeading("第一卷：霓虹暗影")).toBe(true);
    expect(isStrictVolumeHeading("第2季 风暴再起")).toBe(true);
    expect(isStrictVolumeHeading("第一部分资料是四个家伙的照片和简要说明")).toBe(false);
    expect(isStrictVolumeHeading("第三部门正在紧急排查。")).toBe(false);
  });

  it("auto-decodes GB18030, strips watermarks, indexes all 1,309 chapters of 妖孽保镖.txt, and plans dynamic seasons by duration", async () => {
    const exists = await fs
      .access(REAL_NOVEL_PATH)
      .then(() => true)
      .catch(() => false);
    if (!exists) return;

    const rawBuf = await fs.readFile(REAL_NOVEL_PATH);
    const decoded = decodeNovelBuffer(rawBuf);
    expect(decoded.encoding).toBe("gb18030");
    expect(decoded.text).not.toContain("书荒部落(noveless.com)");
    expect(decoded.text).toContain("第1章");
    expect(decoded.text).toContain("周东飞");

    const indexed = await indexFullBook({
      buffer: rawBuf,
      title: "妖孽保镖",
      filename: "妖孽保镖.txt",
      persist: true,
    });

    expect(indexed.encoding).toBe("gb18030");
    expect(indexed.totalChapters).toBeGreaterThanOrEqual(1300);
    expect(indexed.totalChars).toBeGreaterThan(4_000_000);
    // Real book contains 2 genuine volume markers ("第三卷 大风起兮", "第四卷 地下一统") while rejecting prose false positives
    expect(indexed.detectedVolumes).toBe(2);

    // Dynamic episode/season scaling by targetEpisodeDurationSec
    const plan60 = await planDramaStructure({
      novelText: indexed.openingSample,
      genre: "都市动作悬疑微短剧",
      targetEpisodeDurationSec: 60,
      bookIndex: indexed,
    });
    const plan90 = await planDramaStructure({
      novelText: indexed.openingSample,
      genre: "都市动作悬疑微短剧",
      targetEpisodeDurationSec: 90,
      bookIndex: indexed,
    });
    const plan180 = await planDramaStructure({
      novelText: indexed.openingSample,
      genre: "都市动作悬疑微短剧",
      targetEpisodeDurationSec: 180,
      bookIndex: indexed,
    });

    expect(plan60.totalEpisodes).toBeGreaterThan(plan90.totalEpisodes);
    expect(plan90.totalEpisodes).toBeGreaterThan(plan180.totalEpisodes);
    expect(plan90.totalSeasons).toBeGreaterThanOrEqual(8);
    expect(plan90.bookId).toBe(indexed.bookId);

    // Full adaptation extracts real protagonists & scenes while keeping initial materialization fast
    const adapted = await adaptNovelToProject({
      title: "妖孽保镖",
      novelText: indexed.openingSample,
      bookIndex: indexed,
      genre: "都市动作悬疑微短剧",
      targetEpisodeDurationSec: 90,
      aspectRatio: "9:16",
      enableLipSync: true,
      enableUpscale: false,
    });

    const aliases = adapted.project.assets.map((a) => a.alias);
    expect(aliases).toContain("周东飞");
    expect(adapted.project.episodes?.length).toBe(3);
    expect(adapted.project.bookId).toBe(indexed.bookId);

    // Lazy materialize a far-away episode (e.g. Season 2 Episode 1) directly from local indexed book!
    const s2ep1 = adapted.seasonPlan.outlines.find((o) => o.code === "S02E01");
    expect(s2ep1).toBeDefined();
    expect(s2ep1?.chapterRange).toBeDefined();

    const rawSlice = await readBookChapterRange(
      indexed.bookId,
      s2ep1!.chapterRange![0],
      s2ep1!.chapterRange![1]
    );
    expect(rawSlice.length).toBeGreaterThan(200);

    const materializedS2E1 = await materializeEpisodeWithBookContext({
      outline: s2ep1!,
      bookId: indexed.bookId,
      genre: "都市动作悬疑微短剧",
      aspectRatio: "9:16",
      characters: adapted.project.assets,
      scenes: adapted.project.scenes ?? [],
      enableLipSync: true,
      enableUpscale: false,
    });
    expect(materializedS2E1.code).toBe("S02E01");
    expect(materializedS2E1.nodes.length).toBeGreaterThanOrEqual(8);

    // Clean up temporary book index created by unit test
    await fs
      .rm(path.join(process.cwd(), "data", "books", indexed.bookId), {
        recursive: true,
        force: true,
      })
      .catch(() => {});
  });
});
