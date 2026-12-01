import type {
  CharacterAsset,
  SceneAsset,
  ShotSpec,
  TimelineClip,
  WorldContextBible,
} from "@/types/workflow";

function escapeCsvCell(value: string | number | boolean | undefined): string {
  const str = value === undefined || value === null ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports a 5–15s detailed production storyboard sheet to UTF-8 BOM CSV
 * so Excel / WPS / Numbers open Chinese shooting sheets without garbled text.
 */
export function exportStoryboardToCsv(shots: ShotSpec[]): string {
  const headers = [
    "镜号",
    "分镜标题",
    "时长(s)",
    "景别",
    "运镜",
    "情绪",
    "出场角色",
    "口型同步",
    "场景别名",
    "场景与陈设",
    "机位构图",
    "物理焦段与景深",
    "物理光影与色调",
    "五官微表情与性格表演",
    "分时动作调度",
    "台词对白",
    "环境音/拟音SFX/配乐",
    "Flux关键帧Prompt",
    "Wan2.2动态运镜Prompt",
    "下镜转场",
  ];

  const rows = shots.map((s) =>
    [
      `S${s.shotIndex}`,
      s.title,
      s.estimatedDurationSec,
      s.shotSize,
      s.cameraMove,
      s.emotion,
      s.characterAliases.map((a) => `@${a}`).join(" / "),
      s.needsLipSync !== false && Boolean(s.dialogue?.trim()) ? "是 (LatentSync)" : "否",
      s.sceneAlias ? `#${s.sceneAlias}` : "",
      s.sceneSetting ?? "",
      s.cameraAngle ?? "",
      s.lensSpec ?? "",
      s.lightingSpec ?? "",
      s.microExpression ?? "",
      s.characterAction ?? "",
      s.dialogue ?? "",
      s.soundDesign ?? "",
      s.visualPrompt ?? "",
      s.motionPrompt ?? "",
      s.transitionToNext ?? "fade",
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  return `\uFEFF${[headers.map(escapeCsvCell).join(","), ...rows].join("\r\n")}`;
}

/**
 * Exports a studio-grade Markdown shooting script / storyboard table
 * including active Master Director style direction & full 5-section prompt breakdown.
 */
export function exportStoryboardToMarkdown(params: {
  title: string;
  genre?: string;
  shots: ShotSpec[];
  worldContext?: WorldContextBible | null;
}): string {
  const { title, genre, shots, worldContext } = params;
  const totalSec = shots
    .reduce((acc, s) => acc + (Number(s.estimatedDurationSec) || 8), 0)
    .toFixed(1);
  const lipCount = shots.filter(
    (s) => s.needsLipSync !== false && Boolean(s.dialogue?.trim())
  ).length;

  const lines: string[] = [
    `# ${title} · 剧组 5–15s 工业级分镜拍摄单`,
    "",
    `- **题材风格**：${genre || worldContext?.era || "影视微短剧"}`,
    `- **大师导演风格定向**：${worldContext?.directorStyleName || "自由写实电影风格"}`,
    `- **分镜总计**：${shots.length} 镜 · 预估总时长 **${totalSec}s** · 口型同步镜头 **${lipCount}** 个`,
  ];

  if (worldContext?.colorPalette) {
    lines.push(`- **全剧色板**：${worldContext.colorPalette}`);
  }
  if (worldContext?.visualStyle) {
    lines.push(`- **视觉基调**：${worldContext.visualStyle}`);
  }

  lines.push(
    "",
    "## 分镜总览表",
    "",
    "| 镜号 | 标题 | 时长 | 景别/运镜 | 情绪 | 角色 | 口型 | 台词摘要 | 转场 |",
    "| :--- | :--- | :---: | :---: | :---: | :--- | :---: | :--- | :---: |"
  );

  for (const s of shots) {
    const cleanLine = (s.dialogue || "（无对白）").replace(/\|/g, "｜").replace(/\r?\n/g, " ");
    const lip = s.needsLipSync !== false && Boolean(s.dialogue?.trim()) ? "✓" : "—";
    lines.push(
      `| S${s.shotIndex} | ${s.title.replace(/\|/g, "｜")} | ${s.estimatedDurationSec}s | ${s.shotSize} / ${s.cameraMove} | ${s.emotion} | ${s.characterAliases.map((a) => `@${a}`).join("、") || "—"} | ${lip} | ${cleanLine.slice(0, 42)}${cleanLine.length > 42 ? "…" : ""} | ${s.transitionToNext ?? "fade"} |`
    );
  }

  lines.push("", "## 逐镜工业级拍摄与 AI 提示词明细", "");

  for (const s of shots) {
    lines.push(
      `### S${s.shotIndex} · ${s.title}（${s.estimatedDurationSec}s · ${s.shotSize} · ${s.cameraMove} · ${s.emotion}）`,
      `- **出场角色**：${s.characterAliases.map((a) => `@${a}`).join("、") || "—"} ${s.needsLipSync !== false && Boolean(s.dialogue?.trim()) ? "（启用 LatentSync 口型同步）" : ""}`,
      `- **场景与陈设**：${s.sceneAlias ? `#${s.sceneAlias} · ` : ""}${s.sceneSetting || "—"}`,
      `- **机位与焦段**：${[s.cameraAngle, s.lensSpec].filter(Boolean).join(" | ") || s.cameraNotes || "—"}`,
      `- **物理光影与色调**：${s.lightingSpec || "—"}`,
      `- **五官微表情与性格表演**：${s.microExpression || "—"}`,
      `- **分时动作调度**：${s.characterAction || "—"}`,
      `- **完整台词**：${s.dialogue ? `“${s.dialogue}”` : "（无台词）"}`,
      `- **声音设计 (Ambient / SFX / BGM)**：${s.soundDesign || "—"}`,
      `- **Flux 关键帧 Prompt**：\`${s.visualPrompt}\``,
      `- **Wan 2.2 动态运镜 Prompt**：\`${s.motionPrompt || s.cameraNotes || "—"}\``,
      ""
    );
  }

  return lines.join("\n");
}

function formatSrtTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000) % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

/**
 * Exports timeline dialogue clips to standard SubRip (.srt) subtitle file
 * compatible with DaVinci Resolve, Premiere Pro, CapCut/Jianying, Bilibili & Douyin.
 */
export function exportTimelineToSrt(
  clips: TimelineClip[],
  opts?: { transitionOverlapSec?: number }
): string {
  const overlap = Math.max(0, opts?.transitionOverlapSec ?? 0);
  let cursor = 0;
  let seq = 1;
  const blocks: string[] = [];

  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const dur = Math.max(0.8, Number(c.durationSec) || 6);
    const start = cursor;
    const end = start + dur;
    const text = (c.dialogue ?? "").trim();
    if (text) {
      blocks.push(
        `${seq}\r\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\r\n${text}`
      );
      seq++;
    }
    cursor = Math.max(0, end - (i < clips.length - 1 ? overlap : 0));
  }

  return blocks.join("\r\n\r\n") + (blocks.length > 0 ? "\r\n" : "");
}

/**
 * Exports the complete 3-in-1 Production Bible (WorldContext + Director Aesthetics +
 * Full Cast 10-Dim Character Sheets + Scene Lighting Bible + Storyboard Breakdown)
 * as a single portable Markdown dossier for directors & production teams.
 */
export function exportProjectBibleToMarkdown(params: {
  projectName: string;
  description?: string;
  worldContext?: WorldContextBible | null;
  characters: CharacterAsset[];
  scenes: SceneAsset[];
  shots?: ShotSpec[];
}): string {
  const { projectName, description, worldContext, characters, scenes, shots = [] } = params;
  const lines: string[] = [
    `# 《${projectName}》· 全剧三合一制片圣经与拍摄手册`,
    "",
    description ? `> ${description}` : "",
    "",
    "## 一、 大师导演美学定向与全局世界观语境",
    "",
    `- **大师导演风格定向**：${worldContext?.directorStyleName || "自由写实电影风格"}`,
    `- **时代与世界观**：${worldContext?.era || "—"}`,
    `- **情绪与氛围**：${worldContext?.atmosphere || "—"}`,
    `- **视觉画风**：${worldContext?.visualStyle || "—"}`,
    `- **全剧色彩基调**：${worldContext?.colorPalette || "—"}`,
    `- **叙事与剪辑节奏**：${worldContext?.narrativeTone || "—"}`,
    `- **台词语境风格**：${worldContext?.dialogueStyle || "—"}`,
    `- **环境声景与配乐**：${worldContext?.soundscape || "—"}`,
    "",
    `## 二、 @角色圣经档案（共 ${characters.length} 位）`,
    "",
  ];

  for (const c of characters) {
    lines.push(
      `### @${c.alias} · ${c.name}（${c.role}）`,
      `- **10 维真人锁脸外貌**：${c.appearance}`,
      c.personality ? `- **核心性格底色**：${c.personality}` : "",
      c.personalityAnchors ? `- **性格视觉化锚点**：${c.personalityAnchors}` : "",
      `- **多层次实拍穿搭**：${c.outfit}`,
      c.signatureProps ? `- **随身标志道具/印记**：${c.signatureProps}` : "",
      `- **专属声线 / LoRA**：\`${c.voiceId}\` / \`${c.loraName}\``,
      ""
    );
  }

  lines.push(`## 三、 #场景光影与空间陈设圣经（共 ${scenes.length} 组）`, "");
  for (const sc of scenes) {
    lines.push(
      `### #${sc.alias} · ${sc.name}`,
      `- **空间建筑与陈设**：${sc.environment}`,
      `- **物理光源与色温**：${sc.lighting}`,
      `- **镜头焦段调度建议**：${sc.cameraNotes}`,
      ""
    );
  }

  if (shots.length > 0) {
    lines.push(
      "---",
      "",
      exportStoryboardToMarkdown({
        title: projectName,
        shots,
        worldContext,
      })
    );
  }

  return lines.filter((l, i, arr) => !(l === "" && arr[i - 1] === "")).join("\n");
}
