import { describe, expect, it } from "vitest";
import fs from "fs/promises";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { resolveAssetContext } from "@/lib/assets/resolver";
import {
  compileMultiCharacterEditPrompt,
  compilePropStudioTurnaroundPrompt,
} from "@/lib/engine/fluxPromptCompiler";
import {
  buildQwenMultiangleReshootWorkflow,
  buildWan22FunCameraDualExpertWorkflow,
  buildWan22S2VChainedExtendWorkflow,
} from "@/lib/engine/adapters/comfyui-templates";
import {
  canUseQwenMultiangle,
  canUseWan22FunCamera,
  canUseWan22S2VExtend,
  type ComfyInstalledInventory,
} from "@/lib/engine/adapters/comfyui";
import {
  createInitialWorldStateLedger,
  formatLedgerForDirectorPrompt,
} from "@/lib/agent/worldStateLedger";
import { generateNextSceneBlock } from "@/lib/agent/infiniteStoryEngine";
import {
  buildAudioBridgeFilterGraph,
  computeAudioBridgeTimings,
  groupClipsIntoSceneBlocks,
  renderHierarchicalInfiniteMp4,
} from "@/lib/export/sceneBlockRenderer";
import { buildAssSubtitles } from "@/lib/export/ffmpeg";
import type {
  CharacterAsset,
  PropAsset,
  SceneAsset,
  TimelineClip,
  WorkflowNode,
} from "@/types/workflow";

const execFileAsync = promisify(execFile);

const TEST_CHARS: CharacterAsset[] = [
  {
    id: "char_lin",
    name: "林风",
    alias: "林风",
    role: "冷峻谈判顾问男主角",
    appearance: "29岁男性，硬朗眉骨，短黑碎发，左眉尾细疤",
    outfit: "深炭灰羊绒大衣配黑高领毛衣",
    outfits: [
      {
        id: "o_coat",
        name: "风衣造型",
        sceneContext: "都市夜景",
        description: "深炭灰羊绒大衣配黑高领毛衣",
        referenceImageUrl: "/api/media/lin_coat.png",
      },
      {
        id: "o_suit",
        name: "高定西装",
        sceneContext: "晚宴会所",
        description: "黑色双排扣高定西装配丝质领带",
        referenceImageUrl: "/api/media/lin_suit.png",
      },
    ],
    styleTags: "cinematic photorealistic",
    loraName: "none",
    voiceId: "male_deep",
    accentColor: "#38BDF8",
    referenceImages: ["/api/media/lin_master.png"],
    syntheticOnly: true,
  },
  {
    id: "char_su",
    name: "苏晚",
    alias: "苏晚",
    role: "冷静强气场女主角",
    appearance: "26岁女性，清冷杏眼，利落低盘发，左耳垂珍珠耳钉",
    outfit: "酒红真丝衬衫配黑色高腰西裤",
    styleTags: "cinematic photorealistic",
    loraName: "none",
    voiceId: "female_crisp",
    accentColor: "#EC4899",
    referenceImages: ["/api/media/su_master.png"],
    syntheticOnly: true,
  },
];

const TEST_SCENES: SceneAsset[] = [
  {
    id: "sc_lounge",
    name: "顶层私人雪茄吧",
    alias: "顶层雪茄吧",
    environment: "深色胡桃木墙面配落地玻璃夜景，真皮卡座与大理石低桌",
    lighting: "右侧2700K暖琥珀台灯勾勒轮廓，左侧落地窗城市冷青夜景逆光",
    cameraNotes: "35mm T1.8 浅景深电影镜头",
    styleTags: "noir cinematic lighting",
    accentColor: "#06B6D4",
    referenceImageUrl: "/api/media/lounge_master.png",
  },
];

const TEST_PROPS: PropAsset[] = [
  {
    id: "prop_perfume",
    alias: "琥珀香水瓶",
    name: "曜石金盖琥珀香水瓶",
    category: "product",
    materialSpec: "八角形墨绿水晶厚底瓶身、拉丝香槟金八面金属瓶盖、正面黑色极简烫金标签、高约12cm掌心比例",
    description: "核心商业产品道具，全剧从谈判桌到特写展示必须严格保持八角瓶身与金盖光泽不变",
    referenceImages: ["/api/media/props/amber_bottle.png"],
    isRealProductPhoto: true,
    states: [
      {
        id: "pst_closed",
        name: "未开盖",
        description: "金色八角瓶盖严丝合缝盖紧",
        referenceImageUrl: "/api/media/props/amber_closed.png",
      },
      {
        id: "pst_open",
        name: "已开盖",
        description: "金色瓶盖置于桌面，玻璃喷头露出",
        referenceImageUrl: "/api/media/props/amber_open.png",
      },
    ],
    defaultStateId: "pst_closed",
    accentColor: "#10B981",
  },
];

describe("v0.37 Plot-Driven Infinite-Duration Video Engine", () => {
  it("1) resolves @char[outfit] + #scene + $prop[state] cleanly and compiles pixel-locked slots", () => {
    const res = resolveAssetContext({
      prompt: "特写，#顶层雪茄吧，@林风[高定西装] 右手稳稳托起 $琥珀香水瓶[已开盖]",
      vaultAssets: TEST_CHARS,
      vaultScenes: TEST_SCENES,
      vaultProps: TEST_PROPS,
    });

    expect(res.matchedAliases).toEqual(["@林风"]);
    expect(res.matchedSceneAliases).toEqual(["#顶层雪茄吧"]);
    expect(res.matchedPropAliases).toEqual(["$琥珀香水瓶"]);
    expect(res.resolvedOutfits["林风"]?.name).toBe("高定西装");
    expect(res.resolvedPropStates["琥珀香水瓶"]?.name).toBe("已开盖");
    expect(res.referenceImages).toContain("/api/media/props/amber_open.png");
    expect(res.compiledPrompt).toContain("核心道具:曜石金盖琥珀香水瓶");
    expect(res.compiledPrompt).toContain("已开盖");

    const editPrompt = compileMultiCharacterEditPrompt({
      rawChinesePrompt: "单人中景手持商品特写",
      characters: [
        {
          asset: TEST_CHARS[0],
          outfit: res.resolvedOutfits["林风"],
          imageSlot: 1,
        },
      ],
      props: [
        {
          asset: TEST_PROPS[0],
          state: res.resolvedPropStates["琥珀香水瓶"],
          imageSlot: 2,
        },
      ],
      scene: TEST_SCENES[0],
      sceneImageSlot: 3,
    });
    expect(editPrompt.prompt).toContain("严格保持图1");
    expect(editPrompt.prompt).toContain("严格以图2中的真实造型轮廓");
    expect(editPrompt.prompt).toContain("参考图3");

    const turnaround = compilePropStudioTurnaroundPrompt({ prop: TEST_PROPS[0] });
    expect(turnaround.prompt).toContain("多角度定妆资产参考图");
    expect(turnaround.prompt).toContain("八角形墨绿水晶厚底瓶身");

    const multiAngleWf = buildQwenMultiangleReshootWorkflow({
      sourceImage: "lounge.png",
      prompt: "过肩反打视角",
      horizontalAngle: 145,
      verticalAngle: 5,
      zoom: 6.5,
      width: 1024,
      height: 576,
      seed: 42,
      use8StepLora: true,
    });
    expect((multiAngleWf["20"] as { class_type: string }).class_type).toBe(
      "QwenMultiangleCameraNode"
    );
    expect((multiAngleWf["21"] as { class_type: string }).class_type).toBe(
      "StringConcatenate"
    );
  });

  it("2) builds unbounded Wan22 S2V chained extend & Fun Camera 3D push-in workflows", () => {
    const mockInv: ComfyInstalledInventory = {
      fetchedAt: Date.now(),
      ckpts: [],
      loras: [
        "wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors",
        "wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors",
        "Qwen-Image-Edit-2511-Lightning-8steps-V1.0-bf16.safetensors",
      ],
      unets: [
        "wan2.2_s2v_14B_fp8_scaled.safetensors",
        "wan2.2_fun_camera_high_noise_14B_fp8_scaled.safetensors",
        "wan2.2_fun_camera_low_noise_14B_fp8_scaled.safetensors",
        "qwen_image_edit_2511_fp8_fix_by_FeiHou.safetensors",
      ],
      clips: ["qwen_2.5_vl_7b_fp8_scaled.safetensors"],
      vaes: ["qwen_image_vae.safetensors"],
      upscaleModels: [],
      rifeModels: [],
      vhsFormats: [],
      ltxTextEncoders: [],
      pulidModels: [],
      audioEncoders: ["wav2vec2_large_english_fp16.safetensors"],
      nodesPresent: {
        WanSoundImageToVideo: true,
        WanSoundImageToVideoExtend: true,
        AudioEncoderLoader: true,
        AudioEncoderEncode: true,
        ImageBatch: true,
        VAEEncode: true,
        WanCameraEmbedding: true,
        WanCameraImageToVideo: true,
        ModelSamplingSD3: true,
        KSamplerAdvanced: true,
        TextEncodeQwenImageEditPlus: true,
        EmptySD3LatentImage: true,
        QwenMultiangleCameraNode: true,
        StringConcatenate: true,
      },
    };

    expect(canUseWan22S2VExtend(mockInv)).toBe(true);
    expect(canUseWan22FunCamera(mockInv)).toBe(true);
    expect(canUseQwenMultiangle(mockInv)).toBe(true);

    const chainedWf = buildWan22S2VChainedExtendWorkflow({
      refImage: "keyframe.png",
      segments: [
        { audio: "a0.wav", prompt: "steady opening", frames: 77, seed: 100 },
        { audio: "a1.wav", prompt: "slow dolly push-in", frames: 77, seed: 201 },
        { audio: "a2.wav", prompt: "close-up hold", frames: 77, seed: 302 },
      ],
      width: 544,
      height: 960,
    });
    expect((chainedWf["seg0_s2v"] as { class_type: string }).class_type).toBe(
      "WanSoundImageToVideo"
    );
    expect((chainedWf["seg1_s2v"] as { class_type: string }).class_type).toBe(
      "WanSoundImageToVideoExtend"
    );
    expect((chainedWf["seg2_s2v"] as { class_type: string }).class_type).toBe(
      "WanSoundImageToVideoExtend"
    );
    // Permanent ref_image locked across every extended segment + VRAM latent chaining
    expect(
      (chainedWf["seg2_s2v"] as { inputs: Record<string, unknown> }).inputs.ref_image
    ).toEqual(["12", 0]);
    expect(
      (chainedWf["seg2_s2v"] as { inputs: Record<string, unknown> }).inputs.video_latent
    ).toEqual(["seg1_samp", 0]);

    // Super-chunk mode (> 15s continuation with initTailImage VAEEncode + immutable ref_image)
    const superChunkWf = buildWan22S2VChainedExtendWorkflow({
      refImage: "keyframe.png",
      initTailImage: "chunk1_tail.png",
      segments: [{ audio: "a3.wav", prompt: "continue seamlessly", frames: 77, seed: 403 }],
      width: 544,
      height: 960,
    });
    expect((superChunkWf["12tv"] as { class_type: string }).class_type).toBe("VAEEncode");
    expect((superChunkWf["seg0_s2v"] as { class_type: string }).class_type).toBe(
      "WanSoundImageToVideoExtend"
    );

    const funCamWf = buildWan22FunCameraDualExpertWorkflow({
      prompt: "3D slow push-in toward bottle",
      inputImage: "hero.png",
      cameraMove: "推镜",
      cameraSpeed: 1.4,
      width: 544,
      height: 960,
      frames: 81,
      seed: 99,
    });
    expect(
      (funCamWf["15c"] as { inputs: { camera_pose: string; speed: number } }).inputs
        .camera_pose
    ).toBe("Zoom In");
    expect(
      (funCamWf["15c"] as { inputs: { camera_pose: string; speed: number } }).inputs
        .speed
    ).toBe(1.4);
    expect((funCamWf["16l"] as { class_type: string }).class_type).toBe(
      "KSamplerAdvanced"
    );
  });

  it("3) advances WorldStateLedger & extends plot indefinitely across 3 consecutive scene blocks", async () => {
    let ledger = createInitialWorldStateLedger({
      characters: TEST_CHARS,
      scenes: TEST_SCENES,
      props: TEST_PROPS,
    });
    let allNodes: WorkflowNode[] = [
      {
        id: "char_1",
        type: "character" as const,
        position: { x: 0, y: 0 },
        data: {
          label: "@林风",
          nodeType: "character" as const,
          status: "idle" as const,
          progress: 0,
          assetId: "char_lin",
          alias: "林风",
          name: "林风",
          role: "主角",
          appearance: TEST_CHARS[0].appearance,
          outfit: TEST_CHARS[0].outfit,
          styleTags: "",
          loraName: "none",
          voiceId: "male_deep",
          accentColor: "#38BDF8",
        },
      },
      {
        id: "tl_1",
        type: "timeline" as const,
        position: { x: 1600, y: 0 },
        data: {
          label: "成片时间线",
          nodeType: "timeline" as const,
          status: "idle" as const,
          progress: 0,
          projectTitle: "无限剧情测试",
          resolution: "1080x1920" as const,
          fps: 24,
          includeSubtitles: true,
        },
      },
    ];
    let totalShots = 0;
    let curProps = [...TEST_PROPS];

    const blocks = [
      "林风在#顶层雪茄吧里缓缓开口道：“这瓶$琥珀香水瓶里的配方，就是你要找的答案。”苏晚冷静抬头盯着他。",
      "林风推门而出步入长廊，低声警告道：“既然你已经拿到了$琥珀香水瓶，从今晚起没人能再威胁你，记住每一条底线与暗号，否则一切前功尽弃！”",
      "苏晚独自在车内拿起$琥珀香水瓶端详金盖反光，微微一笑。",
    ];

    for (let i = 0; i < blocks.length; i++) {
      const res = await generateNextSceneBlock({
        storyText: blocks[i],
        worldStateLedger: ledger,
        characters: TEST_CHARS,
        scenes: TEST_SCENES,
        props: curProps,
        existingNodes: allNodes,
        existingShotCount: totalShots,
        sceneBlockIndex: i + 1,
      });
      expect(res.newShots.length).toBeGreaterThanOrEqual(3);
      // Verify step-cut anti-monotony: no two adjacent shots have identical shotSize
      for (let j = 1; j < res.newShots.length; j++) {
        expect(res.newShots[j].shotSize).not.toBe(res.newShots[j - 1].shotSize);
      }
      ledger = res.updatedLedger;
      totalShots += res.newShots.length;
      curProps = [...curProps, ...res.newProps];
      allNodes = [...allNodes, ...res.newNodes];
    }

    expect(ledger.sceneBlockCount).toBe(3);
    expect(ledger.totalAccumulatedSec).toBeGreaterThan(60);
    expect(ledger.plotSummaryRolling.length).toBe(3);
    expect(formatLedgerForDirectorPrompt(ledger)).toContain("$琥珀香水瓶");
  });

  it("4) exports multi-block timeline hierarchically with J/L-Cut audio bridges and disk cache reuse", async () => {
    const tmpDir = path.join(process.cwd(), "public", "generated", "v037_test_tmp");
    await fs.mkdir(tmpDir, { recursive: true });
    const clipVid = path.join(tmpDir, "clip.mp4");
    const clipWav = path.join(tmpDir, "line.wav");

    try {
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-f",
          "lavfi",
          "-i",
          "color=c=0x1e293b:s=540x960:r=24:d=1.6",
          "-f",
          "lavfi",
          "-i",
          "sine=frequency=440:duration=1.6",
          "-c:v",
          "libx264",
          "-preset",
          "ultrafast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-shortest",
          clipVid,
        ],
        { timeout: 15_000, windowsHide: true }
      );
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-f",
          "lavfi",
          "-i",
          "sine=frequency=520:duration=1.5",
          "-ar",
          "44100",
          "-ac",
          "2",
          clipWav,
        ],
        { timeout: 10_000, windowsHide: true }
      );

      const clips: TimelineClip[] = Array.from({ length: 12 }, (_, idx) => ({
        id: `tc_${idx + 1}`,
        nodeId: `n_${idx + 1}`,
        shotIndex: idx + 1,
        title: `S${idx + 1}`,
        videoUrl: "/api/media/v037_test_tmp/clip.mp4",
        audioUrl: "/api/media/v037_test_tmp/line.wav",
        dialogue: `第${idx + 1}句连贯台词测试`,
        durationSec: 1.6,
        isWinner: true,
        sceneBlockId: idx < 6 ? "block_1" : "block_2",
        audioBridge:
          idx % 3 === 0 ? "l_cut" : idx % 3 === 2 ? "j_cut" : "none",
        audioBridgeSec: 0.35,
      }));

      const groups = groupClipsIntoSceneBlocks(clips, 10);
      expect(groups).toHaveLength(2);

      const timings = computeAudioBridgeTimings({
        clips: clips.slice(0, 3),
        segmentDurations: [1.6, 1.6, 1.6],
        enableAudioBridge: true,
      });
      // Clip 0 is l_cut -> clip 1 enters slightly later; Clip 2 is j_cut -> enters earlier (< 3200ms)
      expect(timings[1].audioDelayMs).toBeGreaterThan(1600);
      expect(timings[2].audioDelayMs).toBeLessThan(3200);
      const bridgeGraph = buildAudioBridgeFilterGraph({
        audioLabels: ["[a0]", "[a1]", "[a2]"],
        timings,
        totalDurationSec: 4.8,
        segmentDurations: [1.6, 1.6, 1.6],
      });
      expect(bridgeGraph.filter).toContain("adelay=");
      expect(bridgeGraph.filter).toContain("amix=");

      const res1 = await renderHierarchicalInfiniteMp4({
        projectTitle: "v037_hier_test",
        clips,
        aspectRatio: "9:16",
        burnSubtitles: true,
        subtitleStyle: "douyin_safe",
        transition: "cut",
        enableAudioBridge: true,
        buildAssSubtitlesFn: buildAssSubtitles,
      });
      expect(res1.blockCount).toBe(2);
      expect(res1.renderedBlocks).toBe(2);
      expect(res1.audioBridgeApplied).toBe(true);
      expect(res1.totalDurationSec).toBeGreaterThan(15);

      // 2nd run with identical inputs should hit cached block masters with zero FFmpeg block re-encode!
      const res2 = await renderHierarchicalInfiniteMp4({
        projectTitle: "v037_hier_test",
        clips,
        aspectRatio: "9:16",
        burnSubtitles: true,
        subtitleStyle: "douyin_safe",
        transition: "cut",
        enableAudioBridge: true,
        buildAssSubtitlesFn: buildAssSubtitles,
      });
      expect(res2.cachedBlocks).toBe(2);
      expect(res2.renderedBlocks).toBe(0);

      // Cleanup exported test files
      for (const res of [res1, res2]) {
        const expName = decodeURIComponent(res.fileUrl.split("/").pop() || "");
        if (expName) {
          await fs
            .unlink(path.join(process.cwd(), "public", "generated", "exports", expName))
            .catch(() => {});
        }
      }
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }, 45_000);
});
