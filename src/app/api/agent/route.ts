import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { AgentAction, RuntimeSettings, ShotSpec } from "@/types/workflow";
import { evaluateSafetyGuardrail } from "@/lib/engine/guardrail";
import { callOpenAICompatibleJSON } from "@/lib/engine/adapters/llm";
import { buildDeterministicCharacterProfile } from "@/lib/agent/characterProfiler";

export const runtime = "nodejs";

interface SemanticCanvasSummary {
  projectName: string;
  characters: Array<{ alias: string; role: string }>;
  nodes: Array<{ id: string; type: string; label: string; status: string }>;
  selectedNodeId?: string | null;
}

const AgentResponseSchema = z.object({
  reply: z.string().min(1),
  actions: z.array(z.any()).default([]),
});

function buildSandboxAgentPlan(
  instruction: string,
  summary: SemanticCanvasSummary
): { reply: string; actions: AgentAction[] } {
  const lower = instruction.toLowerCase();

  // Intent 1: Fork / Branch comparison on a selected or existing I2V/T2I node
  if (/(分支|对比|fork|重抽|暗黑|另一个版本)/i.test(instruction)) {
    const targetNode =
      summary.nodes.find((n) => n.id === summary.selectedNodeId) ??
      summary.nodes.find((n) => n.type === "i2v") ??
      summary.nodes.find((n) => n.type === "t2i");

    if (targetNode) {
      return {
        reply: `已为节点「${targetNode.label}」创建非破坏性对比分支，追加冷峻暗黑光影与慢速推镜风格，并已自动重新排版画布。运行后你可以直接对比并点击「设为胜出」切换下游连线。`,
        actions: [
          {
            type: "fork_shot_branch",
            payload: {
              targetNodeId: targetNode.id,
              branchLabel: "Agent 分支 · 暗黑电影感",
              promptSuffix: "深沉高对比明暗光影，暗调电影质感，丝滑慢推运镜",
              cameraMove: "推镜",
            },
          },
          { type: "auto_layout" },
        ],
      };
    }
  }

  // Intent 2: Add a new virtual character asset
  if (/(新增角色|加个角色|创建角色|添加人物)/i.test(instruction)) {
    const nameMatch = instruction.match(/(?:叫|名为|角色)([\u4e00-\u9fa5A-Za-z0-9]{2,5})/);
    const alias = nameMatch?.[1] ?? "夜岚";
    const profile = buildDeterministicCharacterProfile({
      name: alias,
      alias,
      role: "关键反派 · 财团执剑人",
      genre: "都市暗黑悬疑微短剧",
      novelContext: instruction,
      slotIndex: summary.characters.length,
    });
    return {
      reply: `已在项目圣经与画布中注册纯虚拟角色 @${alias}，自动生成 7 维差异化外貌与服装锁定词，并绑定专属 LoRA 与声线。你可以在任意分镜 Prompt 中键入 @${alias} 自动注入其锁脸特征。`,
      actions: [
        {
          type: "create_character",
          payload: {
            name: alias,
            alias,
            role: profile.role,
            appearance: profile.appearance,
            outfit: profile.outfit,
            styleTags: profile.styleTags,
            loraName: `${alias.toLowerCase()}_lock_v1.safetensors`,
            voiceId: profile.voiceId,
            accentColor: "#A855F7",
          },
        },
        { type: "auto_layout" },
      ],
    };
  }

  // Intent 3: Generate a brand new short drama pipeline from the prompt
  const isXianxia = /(修仙|古风|仙侠|剑修|宗门|重生)/.test(instruction);
  const isUrban = /(都市|霸总|复仇|豪门|逆袭|商战)/.test(instruction);
  const shotMatch = instruction.match(/([2-6])\s*(?:个)?分镜/);
  const shotCount = shotMatch ? Number(shotMatch[1]) : 3;

  if (isXianxia) {
    const xianxiaShots: ShotSpec[] = [
      {
        id: "shot_1",
        shotIndex: 1,
        title: "断崖雷劫·宿命重逢",
        shotSize: "全景",
        cameraMove: "推镜",
        visualPrompt: "九重云海断崖之上，紫金天雷翻涌，@沈墨 白衣染霜御剑悬空，衣袂翻飞，东方奇幻电影质感",
        dialogue: "三百年前的债，今日便在这断魂崖一并清算。",
        emotion: "冷静",
        characterAliases: ["沈墨"],
        estimatedDurationSec: 4.2,
      },
      {
        id: "shot_2",
        shotIndex: 2,
        title: "青莲剑意·红衣现身",
        shotSize: "近景",
        cameraMove: "环绕",
        visualPrompt: "漫天赤色灵火中，@青瑶 缓步踏莲而来，眼神凌厉中藏着深情与挑衅，近景环绕光影",
        dialogue: "你若敢拔剑，便再无回头之路——可你舍得吗？",
        emotion: "暧昧张力",
        characterAliases: ["青瑶"],
        estimatedDurationSec: 4.4,
      },
      {
        id: "shot_3",
        shotIndex: 3,
        title: "剑鸣破阵·高燃定格",
        shotSize: "特写",
        cameraMove: "拉镜",
        visualPrompt: "@沈墨 与 @青瑶 双剑交锋爆出青红灵气涟漪，云海震荡，极速拉镜电影宽银幕定格",
        dialogue: "破阵之刻，苍生与你，我皆要护下！",
        emotion: "愤怒",
        characterAliases: ["沈墨", "青瑶"],
        estimatedDurationSec: 3.9,
      },
    ];
    const shots: ShotSpec[] = xianxiaShots.slice(0, shotCount);

    return {
      reply: `已按你的创意为你重建古风仙侠短剧工作流《九霄剑劫》：注册 2 名纯虚拟角色（@沈墨、@青瑶），自动拆解 ${shots.length} 条含 Audio-First 配音与关键帧的完整分镜链并完成 Dagre 自动排版。点击顶部「运行全图」即可直接生成可播放成片！`,
      actions: [
        {
          type: "replace_story_pipeline",
          payload: {
            projectName: "九霄剑劫 · 古风仙侠短剧",
            genre: "东方玄幻修仙",
            storyInput: instruction,
            characters: [
              {
                name: "沈墨",
                alias: "沈墨",
                role: "男主 · 归来剑尊",
                appearance: "剑眉星目东方虚拟青年，墨发高束，冷白肤色",
                outfit: "月白暗纹广袖剑袍，腰佩青玉残剑",
                styleTags: "eastern xianxia epic cinema, volumetric mist, 8k",
                loraName: "shenmo_xianxia_v2.safetensors",
                voiceId: "cosy_male_deep_02",
                accentColor: "#38BDF8",
              },
              {
                name: "青瑶",
                alias: "青瑶",
                role: "女主 · 赤焰圣女",
                appearance: "明艳绝尘东方虚拟女子，长发垂腰，眉心一点朱砂",
                outfit: "绯红流金刺绣纱裙，赤莲玉钗",
                styleTags: "golden hour ethereal rim light, xianxia film look",
                loraName: "qingyao_lotus_v1.safetensors",
                voiceId: "fish_female_velvet_04",
                accentColor: "#F43F5E",
              },
            ],
            shots,
          },
        },
        { type: "auto_layout" },
      ],
    };
  }

  const projectTitle = isUrban ? "午夜筹码 · 都市复仇短剧" : "定制短剧工作流 · AI 导演编排";
  const urbanShots: ShotSpec[] = [
    {
      id: "shot_1",
      shotIndex: 1,
      title: "冷场入局·眼神压迫",
      shotSize: "近景",
      cameraMove: "推镜",
      visualPrompt: `奢华落地窗夜景宴会厅，@陆沉 手握香槟冷眼扫视全场，暖金与冷蓝碰撞，剧情主题：${instruction.slice(0, 45)}`,
      dialogue: "三年前你们拿走的每一分筹码，今晚连本带利还回来。",
      emotion: "冷静",
      characterAliases: ["陆沉"],
      estimatedDurationSec: 4.1,
    },
    {
      id: "shot_2",
      shotIndex: 2,
      title: "暗流交锋·身份揭晓",
      shotSize: "中景",
      cameraMove: "环绕",
      visualPrompt: "红丝绒走廊光影交错，@白薇 轻抬下巴逼近 @陆沉，暗藏锋芒的高级电影构图",
      dialogue: "董事会主席的位置已经空出来了，你确定只想要钱？",
      emotion: "暧昧张力",
      characterAliases: ["白薇", "陆沉"],
      estimatedDurationSec: 4.3,
    },
    {
      id: "shot_3",
      shotIndex: 3,
      title: "底牌翻开·全场震动",
      shotSize: "特写",
      cameraMove: "拉镜",
      visualPrompt: "@陆沉 将加密股权协议推至桌面中央，镜头急速拉远展现大屏股价翻红，都市爽剧高燃收尾",
      dialogue: "从现在起，规则由我来定。",
      emotion: "低语",
      characterAliases: ["陆沉"],
      estimatedDurationSec: 3.6,
    },
  ];
  const shots: ShotSpec[] = urbanShots.slice(0, shotCount);

  return {
    reply: `已根据指令「${instruction.slice(0, 36)}」在画布自动构建《${projectTitle}》：创建 @陆沉、@白薇 角色资产与 ${shots.length} 组并行分镜流水线（关键帧 + 配音定拍 + 视频生成 + 质检 + 时间线），并完成自动布局。`,
    actions: [
      {
        type: "replace_story_pipeline",
        payload: {
          projectName: projectTitle,
          genre: lower.includes("sci") ? "科幻悬疑" : "都市高张力短剧",
          storyInput: instruction,
          characters: [
            {
              name: "陆沉",
              alias: "陆沉",
              role: "男主 · 归来掌局者",
              appearance: "轮廓分明东方虚拟男性，背头造型，金丝半框眼镜",
              outfit: "定制炭黑三件套西装，深红真丝领带",
              styleTags: "luxury neo-noir urban cinema, moody bokeh, 8k",
              loraName: "luchen_urban_v1.safetensors",
              voiceId: "cosy_male_low_05",
              accentColor: "#38BDF8",
            },
            {
              name: "白薇",
              alias: "白薇",
              role: "女主 · 顶级投行操盘手",
              appearance: "气场强大东方虚拟女性，波浪黑发，精致冷艳妆容",
              outfit: "酒红丝缎晚礼服，钻石耳坠",
              styleTags: "cinematic warm key light, shallow depth of field, filmic",
              loraName: "baiwei_glam_v1.safetensors",
              voiceId: "fish_female_charm_02",
              accentColor: "#F43F5E",
            },
          ],
          shots,
        },
      },
      { type: "auto_layout" },
    ],
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      instruction?: string;
      summary?: SemanticCanvasSummary;
      settings?: RuntimeSettings;
    };

    const instruction = body.instruction?.trim() ?? "";
    if (!instruction) {
      return NextResponse.json({ error: "请输入导演指令" }, { status: 400 });
    }

    const guard = evaluateSafetyGuardrail([instruction]);
    if (!guard.allowed) {
      return NextResponse.json(
        { error: guard.reason ?? "指令触发合规安全护栏" },
        { status: 400 }
      );
    }

    const summary: SemanticCanvasSummary = body.summary ?? {
      projectName: "未命名短剧",
      characters: [],
      nodes: [],
    };

    if (
      body.settings?.mode === "live" &&
      body.settings.llm.baseUrl &&
      body.settings.llm.apiKey
    ) {
      try {
        const liveRes = await callOpenAICompatibleJSON({
          settings: body.settings.llm,
          systemPrompt: `你是 DramaFlow Studio 的 AI 短剧画布导演 Agent。根据当前画布语义摘要与用户需求，输出严格 JSON：
{
  "reply": "给导演的简洁中文说明",
  "actions": [
    // 支持以下确定性画布原语之一或多个：
    // 1. {"type":"fork_shot_branch","payload":{"targetNodeId":"...","branchLabel":"...","promptSuffix":"...","cameraMove":"推镜"}}
    // 2. {"type":"create_character","payload":{"name":"...","alias":"...","role":"...","appearance":"...","outfit":"...","styleTags":"...","loraName":"...","voiceId":"...","accentColor":"#A855F7"}}
    // 3. {"type":"replace_story_pipeline","payload":{"projectName":"...","genre":"...","storyInput":"...","characters":[...],"shots":[{"id":"shot_1","shotIndex":1,"title":"...","shotSize":"特写","cameraMove":"推镜","visualPrompt":"包含@角色别名","dialogue":"...","emotion":"冷静","characterAliases":["..."],"estimatedDurationSec":4.0}]}}
    // 4. {"type":"auto_layout"}
  ]
}`,
          userPrompt: `当前画布摘要：${JSON.stringify(summary)}\n导演指令：${instruction}`,
          schema: AgentResponseSchema,
        });
        return NextResponse.json({
          reply: liveRes.reply,
          actions: liveRes.actions,
          mode: "live",
        });
      } catch {
        // Graceful fallback to sandbox planner if user's external LLM rejects schema
      }
    }

    const sandboxPlan = buildSandboxAgentPlan(instruction, summary);
    return NextResponse.json({
      ...sandboxPlan,
      mode: "sandbox",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Agent 编排失败" },
      { status: 500 }
    );
  }
}
