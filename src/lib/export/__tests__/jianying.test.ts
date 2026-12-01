import { describe, expect, it } from "vitest";
import { buildJianyingDraft } from "../jianying";

describe("Jianying draft_content.json builder", () => {
  it("accumulates microsecond timeranges across video, audio, and subtitle tracks", () => {
    const bundle = buildJianyingDraft({
      projectId: "proj_test",
      projectTitle: "TestDrama_EP01",
      resolution: "1080x1920",
      fps: 24,
      clips: [
        {
          id: "c2",
          nodeId: "i2v_2",
          shotIndex: 2,
          title: "Shot 2",
          videoUrl: "/generated/s2.mp4",
          audioUrl: "/generated/a2.wav",
          dialogue: "第二句台词",
          durationSec: 3.5,
          isWinner: true,
        },
        {
          id: "c1",
          nodeId: "i2v_1",
          shotIndex: 1,
          title: "Shot 1",
          videoUrl: "/generated/s1.mp4",
          audioUrl: "/generated/a1.wav",
          dialogue: "第一句台词",
          durationSec: 4.0,
          isWinner: true,
        },
      ],
    });

    expect(bundle.draft_content.duration).toBe(7_500_000);
    expect(bundle.draft_content.canvas_config.ratio).toBe("9:16");

    const videoTrack = bundle.draft_content.tracks.find((t) => t.type === "video")!;
    expect(videoTrack.segments).toHaveLength(2);
    expect(videoTrack.segments[0].target_timerange).toEqual({
      start: 0,
      duration: 4_000_000,
    });
    expect(videoTrack.segments[1].target_timerange).toEqual({
      start: 4_000_000,
      duration: 3_500_000,
    });
    expect(bundle.draft_content.materials.texts[0].content).toBe("第一句台词");
  });
});
