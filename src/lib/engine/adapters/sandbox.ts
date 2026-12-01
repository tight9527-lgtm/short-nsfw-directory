import fs from "fs/promises";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import type {
  CharacterAsset,
  CharacterNodeData,
  I2VNodeData,
  LipSyncNodeData,
  NodeOutputPayload,
  QCNodeData,
  ScriptNodeData,
  ShotSpec,
  T2INodeData,
  TTSNodeData,
  UpscaleNodeData,
  WorldContextBible,
} from "@/types/workflow";
import { sha256Hex } from "@/lib/dag/hash";
import { resolveLocalMediaPath } from "@/lib/engine/cache";
import { getDirectorPreset } from "@/lib/directors/presets";
import { alignVideoToAudioDuration, runLocalSpeechTTS } from "./tts";

const execFileAsync = promisify(execFile);
const GENERATED_DIR = path.join(process.cwd(), "public", "generated");

async function ensureGeneratedDir(): Promise<void> {
  await fs.mkdir(GENERATED_DIR, { recursive: true });
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  const lines: string[] = [];
  let cursor = 0;
  while (cursor < clean.length && lines.length < maxLines) {
    lines.push(clean.slice(cursor, cursor + maxCharsPerLine));
    cursor += maxCharsPerLine;
  }
  if (cursor < clean.length && lines.length > 0) {
    lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, -1)}…`;
  }
  return lines;
}

function hashHue(seedStr: string): number {
  const hex = sha256Hex(seedStr).slice(0, 6);
  return parseInt(hex, 16) % 360;
}

function hslToHex(h: number, s: number, l: number): string {
  const sat = s / 100;
  const lig = l / 100;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = lig - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color)
      .toString(16)
      .padStart(2, "0");
  };
  return `${f(0)}${f(8)}${f(4)}`;
}

export async function runSandboxScript(
  data: ScriptNodeData,
  vaultAssets: CharacterAsset[],
  worldContext?: WorldContextBible | null
): Promise<NodeOutputPayload> {
  const director = getDirectorPreset(worldContext?.directorStyleId);
  // If user already edited detailed 5–15s storyboard shots on the Script node, honor them!
  if (Array.isArray(data.storyboardShots) && data.storyboardShots.length > 0) {
    const totalSec = data.storyboardShots
      .reduce((acc, s) => acc + (s.estimatedDurationSec || 8), 0)
      .toFixed(1);
    return {
      summary: `已载入 ${data.storyboardShots.length} 个 5–15s 详细分镜（总时长 ${totalSec}s · 全对话含口型同步）`,
      text: data.storyboardShots
        .map(
          (s) =>
            `[S${s.shotIndex} ${s.estimatedDurationSec}s ${s.shotSize}/${s.cameraMove}] ${s.title}${s.needsLipSync ? " · 口型同步" : ""}`
        )
        .join("\n"),
      shots: data.storyboardShots,
      provider: "sandbox-director",
      updatedAt: new Date().toISOString(),
    };
  }

  const primaryAsset = vaultAssets[0];
  const secondaryAsset = vaultAssets[1] ?? vaultAssets[0];
  const primary = primaryAsset?.alias ?? "林风";
  const secondary = secondaryAsset?.alias ?? "苏璃";
  const primaryAnchor =
    primaryAsset?.personalityAnchors?.slice(0, 46) ||
    "肩背沉稳微倾、眼神克制锐利、呼吸平稳";
  const secondaryAnchor =
    secondaryAsset?.personalityAnchors?.slice(0, 46) ||
    "脊背挺直利落、直视对方不闪躲、薄唇轻抿";
  const count = Math.min(8, Math.max(2, data.shotCount || 4));
  const rawStory = data.storyInput.trim();
  const storySentences = rawStory
    .split(/(?<=[。！？!?\n])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  const templates: Array<Omit<ShotSpec, "id" | "shotIndex">> = [
    {
      title: "开场立景·悬念钩子",
      shotSize: "全景",
      cameraMove: "推镜",
      sceneAlias: "主场景夜色",
      sceneSetting:
        "雨夜都市潮湿街头，老式临街建筑与玻璃门窗反射冷暖灯火，前景有微虚化雨帘与积水倒影",
      cameraAngle: "平视略低机位三分法构图，人物居右三分线、左侧留出纵深雨夜街景",
      lensSpec: "ARRI Alexa 35mm T1.8 电影定焦，自然浅景深，焦点由雨夜环境平滑落定至主角眼瞳",
      lightingSpec:
        "顶后方5600K冷青雨夜天光勾勒发丝与肩线轮廓，左侧3200K暖金实用路灯形成伦勃朗侧光；深蓝灰+暗琥珀低饱和写实电影调色",
      microExpression: `眉头微敛不露声色，瞳孔在霓虹反光中保持冷静定焦，薄唇轻启吐字克制，体现角色性格锚点（${primaryAnchor}）`,
      characterAction: `0-2.5s：@${primary} 踏过反光湿地面稳步停驻，微侧肩背察觉周遭异动；2.5-6.5s：正面抬眸直视镜头方向沉稳开口讲台词，拇指轻摩衣领边沿；6.5-8.0s：话音落定眼神冷锁前方形成悬念定格`,
      visualPrompt: `全景平视略低机位，#主场景夜色，@${primary} 伫立雨夜霓虹与路灯交错的潮湿街头，冷青轮廓光与暖金侧光打亮面部立体骨相与真实皮肤毛孔、衣料水渍褶皱，35mm T1.8 ARRI 电影实拍写实静帧`,
      motionPrompt: `以初始雨夜站姿起幅，雨滴自然坠落并在肩部溅起微细水雾，@${primary} 仅执行单一主动作：缓慢停步并平稳转头面向镜头开口说话，嘴唇随台词自然清晰开合，眼睑微眨目光笃定；镜头以极稳慢速向前推镜（Slow dolly-in），发丝与衣角随微风轻摆，全程 24fps 电影级物理连续性`,
      dialogue: "契约已经生效，今晚过后，躲在暗处的人一个都别想全身而退。",
      soundDesign: "细密雨点打落柏油路环境音、远处闷沉车流底噪、悬疑低频大提琴长音铺底",
      cameraNotes: "35mm T1.8 慢推镜由全景过渡至中近景，锁定主体正面与清晰口型",
      transitionToNext: "fade",
      needsLipSync: true,
      emotion: "冷静",
      characterAliases: [primary],
      estimatedDurationSec: 8.0,
    },
    {
      title: "双人对峙·台词交锋",
      shotSize: "近景",
      cameraMove: "环绕",
      sceneAlias: "室内对峙厅",
      sceneSetting:
        "暗调室内长廊与玻璃窗前，深木护墙板与实用台灯构成纵深，窗外夜色车流虚化为柔和光斑",
      cameraAngle: "平视过肩近景（OTS）微偏45度双人关系机位，前景带虚化肩线强化压迫张力",
      lensSpec: "50mm T1.5 复古电影定焦，极浅景深虚化走廊纵深，锐利锁定说话者双眼与唇部",
      lightingSpec:
        "右侧3000K暖金实用壁灯做侧逆轮廓光，正面4500K柔和反射补光保面部暗部细节；暖金与炭灰强明暗对比写实影调",
      microExpression: `眼神锐利审视不闪躲，下颌微扬、嘴角噙着一抹带着锋芒的冷淡弧度，呼吸沉稳而富有压迫感，契合性格锚点（${secondaryAnchor}）`,
      characterAction: `0-2.5s：@${secondary} 向前缓移半步在两步安全线外骤然停驻，目光锁死 @${primary}；2.5-8.5s：保持主体正面朝向稳健吐出质问台词，手部克制微抬轻点关键筹码；8.5-10.0s：尾音停顿微挑眉峰等待对方反应`,
      visualPrompt: `近景过肩关系机位，#室内对峙厅，@${secondary} 与 @${primary} 正面近距对峙，3000K暖金壁灯侧逆光勾勒发丝与面部真实肌理，50mm T1.5 浅景深电影实拍画面，情绪张力拉满`,
      motionPrompt: `承接上镜室内暗调光影，@${secondary} 保持站定微仰下颌，伴随台词节奏嘴唇自然清晰开合、眼神始终紧锁对手，肩线随呼吸轻微起伏；摄影机沿平滑缓慢弧线微微侧移（Subtle arc orbit），背景暖金光斑缓慢流动，杜绝人脸漂移`,
      dialogue: "你以为销毁了原始记录就能抹平一切？真正决定今晚结局的筹码，一直都在我手里。",
      soundDesign: "鞋跟敲击地面的清脆脚步骤停声、紧张室内空气底噪、克制低频心跳脉冲渐强",
      cameraNotes: "50mm 浅景深过肩缓慢小幅弧线环绕，突出五官微表情与正面清晰口型",
      transitionToNext: "dissolve",
      needsLipSync: true,
      emotion: "暧昧张力",
      characterAliases: [secondary, primary],
      estimatedDurationSec: 10.0,
    },
    {
      title: "关键细节·情绪爆发",
      shotSize: "特写",
      cameraMove: "推镜",
      sceneAlias: "室内对峙厅",
      sceneSetting:
        "延续室内长廊同源光位，前景虚化环境门框压缩空间感，聚焦主角面部与抬手举起的关键物证",
      cameraAngle: "平视微仰特写机位，正面略偏15度强化人物压迫气场与眼神杀气",
      lensSpec: "85mm T1.4 人像特写定焦，眼瞳高光锐利如刀，背景彻底奶油化虚化",
      lightingSpec:
        "高反差伦勃朗侧光：主光自左前45度打亮眉骨鼻梁，右脸落入克制暗影形成戏剧立体感；冷钢灰与暗暖金写实色调",
      microExpression: `眉心骤然紧蹙竖起明显川字纹，咬肌收紧、眼瞳锐利逼视，开口发声时下颌线清晰用力、呼吸急促起伏，尽显性格锋芒（${primaryAnchor}）`,
      characterAction: `0-2.0s：@${primary} 眼神骤冷上前半步稳住重心；2.0-6.5s：正面高张力说出警告台词，单手稳稳亮出关键凭证压制全场；6.5-8.5s：手势定格、目光如铁直逼对手逼退半步`,
      visualPrompt: `人物面部特写微仰机位，#室内对峙厅，@${primary} 眉头紧锁眼神凌厉逼视前方，单手亮出关键物证，伦勃朗电影侧光凸显皮肤毛孔与衣领真实折痕，85mm T1.4 电影实拍特写`,
      motionPrompt: `85mm 特写稳步极缓向前推镜（Slow steady push-in），@${primary} 眉头逐渐压低、眼神凝实不眨，随台词节奏清晰有力地张合嘴唇，单手缓缓抬起出示物证后稳稳定格，光影与面部骨相保持 100% 锁定连贯`,
      dialogue: "退后一步！谁敢再往前跨半步，我保证你们今天走不出这道门。",
      soundDesign: "衣料急促摩擦声、金属/纸质物证清脆落响、低沉重鼓点精准卡位情绪转折",
      cameraNotes: "85mm 特写稳步慢推，正面无遮挡完整保留嘴部动态以便 LatentSync 口型同步",
      transitionToNext: "smoothleft",
      needsLipSync: true,
      emotion: "愤怒",
      characterAliases: [primary],
      estimatedDurationSec: 8.5,
    },
    {
      title: "局势反转·惊愕压轴",
      shotSize: "中景",
      cameraMove: "拉镜",
      sceneAlias: "室内对峙厅",
      sceneSetting:
        "长廊落地窗边，窗外驶过车灯在墙面与人物脸庞划出流动冷白光束，明暗交替暗示隐藏反转",
      cameraAngle: "平视双人中景对称构图，两位主角并肩而立形成短暂结盟张力",
      lensSpec: "35mm T2.0 电影变焦镜头，保持双人面部清晰在景深内，缓慢后拉揭示完整走廊纵深",
      lightingSpec:
        "室内暗暖顶灯打底，配合窗外移动冷白车灯横扫面颊形成流动光影层次；青灰、深黑与暖琥珀三色电影调色",
      microExpression: `瞳孔瞬间微缩带出克制惊愕，双唇微张吸气后迅速压低声线，眼神侧转透出警觉与深沉思虑（${secondaryAnchor}）`,
      characterAction: `0-3.0s：窗外车灯掠过，@${secondary} 瞳孔微缩身体微僵，转眸看向 @${primary}；3.0-9.0s：微倾肩背压低声音清晰道出幕后真相，表情由惊愕转为凝重；9.0-11.0s：双人同时望向走廊尽头暗影停顿留白`,
      visualPrompt: `双人中景平视构图，#室内对峙厅，@${secondary} 与 @${primary} 并肩立于落地窗畔，窗外移动车灯掠过写实面部纹理，35mm T2.0 电影实拍中景，暗流涌动的悬疑氛围`,
      motionPrompt: `中景由双人胸部以上起幅，窗外柔和冷白光束缓慢扫过墙面与人物侧脸，@${secondary} 轻微转头低语说出反转台词、口型自然清晰，@${primary} 眼神微动配合反应；镜头匀速平滑缓慢后拉（Smooth dolly pull-back），自然揭示走廊空旷暗影`,
      dialogue: "原来你早就查到了幕后主使……可你知不知道，天亮之前还有更危险的局在等着我们？",
      soundDesign: "窗外远雷低闷滚动声、贴耳清晰人声台词、悬疑弦乐长音缓缓铺开",
      cameraNotes: "35mm 中景匀速缓慢后拉交代空间纵深，为下一镜转场留出呼吸感",
      transitionToNext: "fade",
      needsLipSync: true,
      emotion: "惊愕",
      characterAliases: [secondary, primary],
      estimatedDurationSec: 11.0,
    },
    {
      title: "暗流突围·动作调度",
      shotSize: "中景",
      cameraMove: "右摇",
      sceneAlias: "夜色走廊",
      sceneSetting:
        "老旧楼宇安全通道与出口拐角，冷白应急荧光灯管略微闪烁，墙面斑驳与金属防火门极具纪实感",
      cameraAngle: "平视斯坦尼康跟拍中景，人物位于画框左中向右移动，右侧预留行动方向空间",
      lensSpec: "35mm T2.2 电影定焦，自然电影快门动态模糊，焦点紧跟主角面部",
      lightingSpec:
        "顶置5200K冷白应急灯管形成硬朗顶侧光，背景暗区保留深蓝灰阴影；冷青白与工业暗灰高纪实调色",
      microExpression: `眉峰压紧、目光如雷达般迅速扫过前方通道，说话短促有力、下颌线紧绷毫不慌乱（${primaryAnchor}）`,
      characterAction: `0-2.5s：@${primary} 侧身护在 @${secondary} 身前快步拐出通道；2.5-7.0s：行进间半侧脸朝向同伴兼顾镜头清晰喊出指令，步伐沉稳果断；7.0-9.0s：抬手推开金属防火门准备冲出`,
      visualPrompt: `斯坦尼康跟拍中景，#夜色走廊，@${primary} 护着 @${secondary} 沿冷白应急灯通道疾步突围，真实棉质外套摆动褶皱与电影写实动态模糊，35mm 纪实动作片镜头`,
      motionPrompt: `斯坦尼康平滑右摇跟随（Smooth Steadicam pan right），@${primary} 维持稳健快步前进并半侧面向镜头清晰说出短促指令，衣摆与发丝自然产生前行动量，应急灯光在墙面平滑掠过，杜绝画面果冻畸变`,
      dialogue: "别回头，车就在出口拐角，撑过这三分钟我们就彻底翻盘！",
      soundDesign: "楼道急促脚步回声、金属防火门锁扣撞击声、紧凑克制低音打击乐推进",
      cameraNotes: "35mm 斯坦尼康右摇平稳跟拍，保证人脸与口型在画框中心清晰可辨",
      transitionToNext: "smoothright",
      needsLipSync: true,
      emotion: "愤怒",
      characterAliases: [primary, secondary],
      estimatedDurationSec: 9.0,
    },
    {
      title: "终局留白·下集钩子",
      shotSize: "近景",
      cameraMove: "固定",
      sceneAlias: "主场景夜色",
      sceneSetting:
        "雨势渐歇的城市夜色边缘，远处街道灯火化作温暖散景，空气微湿飘散极淡夜雾",
      cameraAngle: "平视居中近景特写，人物立于光暗交界线，自带强烈电影终章仪式感",
      lensSpec: "50mm T1.4 大光圈电影定焦，背景霓虹呈现真实椭圆焦外散景，眼眸锐利通透",
      lightingSpec:
        "后侧冷青夜光勾勒肩发轮廓，正前微弱暖光映出眼瞳高光与面部质感；深午夜蓝、冷青与点缀暖金电影调色",
      microExpression: `神情归于彻底沉静，嘴角极其克制地浮起一丝冷冽弧度，眼神穿透镜头直视观众，压迫感拉满（${primaryAnchor}）`,
      characterAction: `0-2.5s：@${primary} 停在雨后光影边界缓缓转身正对镜头；2.5-6.0s：保持沉稳站姿清晰从容说出压轴金句；6.0-7.5s：嘴角极淡微扬、目光定格不动形成强烈下集钩子`,
      visualPrompt: `居中固定近景，#主场景夜色，@${primary} 立于雨后霓虹散景前缓缓转身直视镜头，冷青轮廓光与写实皮肤肌理清晰细腻，50mm T1.4 ARRI 电影终章实拍质感`,
      motionPrompt: `三脚架固定机位极微呼吸感（Locked cinema tripod），@${primary} 平缓完成转身定格，嘴唇随压轴台词自然清晰开合，尾音落后嘴角微勾极淡冷意，远处背景车灯散景柔和微动，人物面部零漂移`,
      dialogue: "记住今晚这一课——真正的较量，从现在才刚刚开始。",
      soundDesign: "雨停屋檐滴水声、低沉电影终章大提琴和弦渐起并留白收束",
      cameraNotes: "50mm 固定机位稳构图，确保口型同步最高清晰度与结尾情绪余韵",
      transitionToNext: "fadeblack",
      needsLipSync: true,
      emotion: "冷静",
      characterAliases: [primary],
      estimatedDurationSec: 7.5,
    },
  ];

  const shots: ShotSpec[] = templates.slice(0, count).map((tpl, idx) => {
    const storyBeat = storySentences[idx % Math.max(1, storySentences.length)];
    return {
      id: `shot_${idx + 1}`,
      shotIndex: idx + 1,
      ...tpl,
      cameraAngle: director ? `${director.cameraAngle}；${tpl.cameraAngle}` : tpl.cameraAngle,
      lensSpec: director ? director.lensSpec : tpl.lensSpec,
      lightingSpec: director ? `${director.lightingSpec}；${tpl.lightingSpec}` : tpl.lightingSpec,
      microExpression: director
        ? `${tpl.microExpression}；${director.name}表演调度：${director.actingGuidance}`
        : tpl.microExpression,
      transitionToNext: director ? director.preferredTransition : tpl.transitionToNext,
      characterAction:
        storyBeat && rawStory.length > 12
          ? `${tpl.characterAction}；紧扣原文情节：${storyBeat.slice(0, 56)}`
          : tpl.characterAction,
      visualPrompt:
        storyBeat && rawStory.length > 12
          ? `${director ? `【${director.name}风格】` : ""}${tpl.visualPrompt}；剧情细化：${storyBeat.slice(0, 72)}`
          : `${director ? `【${director.name}风格】` : ""}${tpl.visualPrompt}`,
      motionPrompt:
        storyBeat && rawStory.length > 12
          ? `${tpl.motionPrompt}${director ? `；${director.wanMotionPrompt}` : ""}；围绕本镜剧情动作演进：${storyBeat.slice(0, 48)}`
          : `${tpl.motionPrompt}${director ? `；${director.wanMotionPrompt}` : ""}`,
    };
  });

  const totalSec = shots
    .reduce((acc, s) => acc + s.estimatedDurationSec, 0)
    .toFixed(1);

  return {
    summary: `已拆解 ${shots.length} 个 5–15s 详细分镜（总时长 ${totalSec}s · ${data.genre} · 含场景/动作/台词/口型同步）`,
    text: shots
      .map(
        (s) =>
          `[S${s.shotIndex} ${s.estimatedDurationSec}s ${s.shotSize}/${s.cameraMove}] ${s.title}${s.needsLipSync ? " · 口型同步" : ""}`
      )
      .join("\n"),
    shots,
    provider: "sandbox-director",
    updatedAt: new Date().toISOString(),
  };
}

export async function runSandboxCharacter(
  data: CharacterNodeData,
  contentHash: string
): Promise<NodeOutputPayload> {
  await ensureGeneratedDir();
  const fileName = `char_${contentHash.slice(0, 12)}.svg`;
  const filePath = path.join(GENERATED_DIR, fileName);

  const accent = data.accentColor || "#F59E0B";
  const hue = hashHue(data.alias + data.appearance);
  const bg2 = `#${hslToHex(hue, 55, 16)}`;

  const traits = wrapText(`${data.appearance} · ${data.outfit}`, 26, 3);

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="420" viewBox="0 0 720 420">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0B0E17"/>
      <stop offset="100%" stop-color="${bg2}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="35%" r="55%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="720" height="420" fill="url(#bg)"/>
  <rect width="720" height="420" fill="url(#glow)"/>
  <rect x="18" y="18" width="684" height="384" rx="16" fill="none" stroke="${accent}" stroke-opacity="0.35" stroke-width="1.5"/>
  <text x="38" y="54" fill="${accent}" font-family="sans-serif" font-size="13" font-weight="700" letter-spacing="2">CHARACTER TURNAROUND SHEET · 100% SYNTHETIC</text>
  <text x="38" y="88" fill="#F8FAFC" font-family="sans-serif" font-size="26" font-weight="700">@${escapeXml(data.alias)} · ${escapeXml(data.name)}</text>
  <text x="540" y="54" fill="#94A3B8" font-family="monospace" font-size="12">LoRA: ${escapeXml(data.loraName || "base")}</text>

  <!-- Three-view panels: Front / Side / Back -->
  ${["FRONT 正面", "SIDE 侧面", "BACK 背面"]
    .map((view, idx) => {
      const x = 38 + idx * 218;
      return `
      <g transform="translate(${x}, 108)">
        <rect width="204" height="205" rx="12" fill="#0F1422" stroke="${accent}" stroke-opacity="0.3"/>
        <circle cx="102" cy="70" r="28" fill="${accent}" fill-opacity="0.22" stroke="${accent}" stroke-width="2"/>
        <path d="M56 176 C56 128 148 128 148 176" fill="${accent}" fill-opacity="0.16" stroke="${accent}" stroke-width="2"/>
        <line x1="18" y1="70" x2="186" y2="70" stroke="#334155" stroke-dasharray="4 4"/>
        <text x="102" y="194" text-anchor="middle" fill="#CBD5E1" font-family="sans-serif" font-size="11" font-weight="600">${view}</text>
      </g>`;
    })
    .join("")}

  ${traits
    .map(
      (line, idx) =>
        `<text x="38" y="${344 + idx * 20}" fill="#CBD5E1" font-family="sans-serif" font-size="13">${escapeXml(line)}</text>`
    )
    .join("")}
</svg>`;

  await fs.writeFile(filePath, svg, "utf-8");
  const imageUrl = `/api/media/${fileName}`;

  return {
    summary: `三视图资产已锁定 · LoRA: ${data.loraName || "无"}`,
    imageUrl,
    posterUrl: imageUrl,
    loras: data.loraName ? [data.loraName] : [],
    provider: "sandbox-character-sheet",
    updatedAt: new Date().toISOString(),
  };
}

export async function runSandboxT2I(
  data: T2INodeData,
  compiledPrompt: string,
  matchedAliases: string[],
  loras: string[],
  contentHash: string
): Promise<NodeOutputPayload> {
  await ensureGeneratedDir();
  const fileName = `frame_${contentHash.slice(0, 12)}.svg`;
  const filePath = path.join(GENERATED_DIR, fileName);

  const dims =
    data.aspectRatio === "16:9"
      ? { w: 800, h: 450 }
      : data.aspectRatio === "1:1"
        ? { w: 600, h: 600 }
        : { w: 480, h: 720 };

  const hue1 = hashHue(`${compiledPrompt}:${data.seed}`);
  const hue2 = (hue1 + 52) % 360;
  const c1 = `#${hslToHex(hue1, 65, 22)}`;
  const c2 = `#${hslToHex(hue2, 70, 14)}`;
  const accent = `#${hslToHex(hue1, 88, 62)}`;

  const promptLines = wrapText(compiledPrompt, dims.w > 600 ? 44 : 26, 4);

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${dims.w}" height="${dims.h}" viewBox="0 0 ${dims.w} ${dims.h}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="100%" stop-color="${c2}"/>
    </linearGradient>
    <radialGradient id="spot" cx="50%" cy="38%" r="48%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${dims.w}" height="${dims.h}" fill="url(#sky)"/>
  <rect width="${dims.w}" height="${dims.h}" fill="url(#spot)"/>

  <!-- Rule-of-thirds composition grid -->
  <line x1="${dims.w / 3}" y1="0" x2="${dims.w / 3}" y2="${dims.h}" stroke="#FFFFFF" stroke-opacity="0.08"/>
  <line x1="${(dims.w * 2) / 3}" y1="0" x2="${(dims.w * 2) / 3}" y2="${dims.h}" stroke="#FFFFFF" stroke-opacity="0.08"/>
  <line x1="0" y1="${dims.h / 3}" x2="${dims.w}" y2="${dims.h / 3}" stroke="#FFFFFF" stroke-opacity="0.08"/>
  <line x1="0" y1="${(dims.h * 2) / 3}" x2="${dims.w}" y2="${(dims.h * 2) / 3}" stroke="#FFFFFF" stroke-opacity="0.08"/>

  <!-- Stylized cinematic focal silhouette -->
  <circle cx="${dims.w / 2}" cy="${dims.h * 0.36}" r="${Math.min(dims.w, dims.h) * 0.12}" fill="#090A0F" fill-opacity="0.55" stroke="${accent}" stroke-width="2.5"/>
  <path d="M${dims.w * 0.28} ${dims.h * 0.68} Q${dims.w * 0.5} ${dims.h * 0.44} ${dims.w * 0.72} ${dims.h * 0.68} Z" fill="#090A0F" fill-opacity="0.55" stroke="${accent}" stroke-width="2"/>

  <!-- Top telemetry badge -->
  <rect x="20" y="20" width="${dims.w - 40}" height="38" rx="10" fill="#090A0F" fill-opacity="0.65" stroke="${accent}" stroke-opacity="0.4"/>
  <text x="34" y="44" fill="${accent}" font-family="monospace" font-size="13" font-weight="700">SHOT #${data.shotIndex} · ${escapeXml(data.model)} · SEED ${data.seed}</text>

  <!-- Bottom caption plate -->
  <rect x="20" y="${dims.h - 140}" width="${dims.w - 40}" height="120" rx="12" fill="#090A0F" fill-opacity="0.78" stroke="#FFFFFF" stroke-opacity="0.14"/>
  <text x="34" y="${dims.h - 114}" fill="#F59E0B" font-family="sans-serif" font-size="12" font-weight="700">ASSET LOCK: ${escapeXml(matchedAliases.join(" ") || "无绑定")}  |  LoRA: ${escapeXml(loras.join(", ") || "Base")}</text>
  ${promptLines
    .map(
      (line, idx) =>
        `<text x="34" y="${dims.h - 90 + idx * 20}" fill="#E2E8F0" font-family="sans-serif" font-size="12">${escapeXml(line)}</text>`
    )
    .join("")}
</svg>`;

  await fs.writeFile(filePath, svg, "utf-8");
  const imageUrl = `/api/media/${fileName}`;

  return {
    summary: `关键帧已生成 (${data.aspectRatio}, Seed ${data.seed})`,
    imageUrl,
    posterUrl: imageUrl,
    compiledPrompt,
    matchedAliases,
    loras,
    provider: `sandbox:${data.model}`,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Generates a real playable PCM 16-bit WAV file with pleasant multi-tone cadence
 * proportional to dialogue length so Audio-First pacing and timeline playback work end-to-end.
 */
function buildSyntheticWavBuffer(params: {
  durationSec: number;
  baseFreq: number;
  seed: number;
}): Buffer {
  const sampleRate = 22050;
  const numSamples = Math.floor(sampleRate * params.durationSec);
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  const pentatonic = [1, 1.125, 1.25, 1.5, 1.667];
  const syllableLen = Math.floor(sampleRate * 0.24);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const sylIndex = Math.floor(i / syllableLen);
    const localPos = (i % syllableLen) / syllableLen;
    const ratio = pentatonic[(sylIndex + params.seed) % pentatonic.length];
    const freq = params.baseFreq * ratio;

    // Smooth syllable envelope
    const attack = Math.min(1, localPos / 0.15);
    const release = Math.min(1, (1 - localPos) / 0.25);
    const env = attack * release * (localPos > 0.85 ? 0.15 : 1);

    // Subtle vocal-like harmonics
    const wave =
      0.62 * Math.sin(2 * Math.PI * freq * t) +
      0.24 * Math.sin(2 * Math.PI * freq * 2 * t) +
      0.1 * Math.sin(2 * Math.PI * freq * 3 * t);

    const fadeOut = Math.min(1, (numSamples - i) / (sampleRate * 0.15));
    const sample = Math.max(-1, Math.min(1, wave * env * fadeOut * 0.35));
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }

  return buffer;
}

export async function runSandboxTTS(
  data: TTSNodeData,
  contentHash: string,
  character?: CharacterAsset | null
): Promise<NodeOutputPayload> {
  // Always prefer real spoken human voice synthesis over synthetic demo tones!
  try {
    return await runLocalSpeechTTS({ data, character, contentHash });
  } catch {
    // Graceful fallback only if OS speech synthesis is unavailable (e.g. headless container)
  }

  await ensureGeneratedDir();
  const charCount = Math.max(4, data.dialogue.trim().length);
  const speed = Math.max(0.6, Math.min(1.6, data.speed || 1));
  const durationSec = Number(
    Math.min(10, Math.max(2.2, (charCount * 0.21) / speed)).toFixed(1)
  );

  const emotionFreq: Record<TTSNodeData["emotion"], number> = {
    冷静: 210,
    愤怒: 270,
    低语: 185,
    惊愕: 310,
    悲伤: 195,
    暧昧张力: 235,
  };

  const wav = buildSyntheticWavBuffer({
    durationSec,
    baseFreq: emotionFreq[data.emotion] ?? 220,
    seed: parseInt(contentHash.slice(0, 4), 16) % 10,
  });

  const fileName = `tts_${contentHash.slice(0, 12)}.wav`;
  await fs.writeFile(path.join(GENERATED_DIR, fileName), wav);

  return {
    summary: `${data.speakerAlias || "旁白"} (${data.emotion}) · 精准时长 ${durationSec}s`,
    audioUrl: `/api/media/${fileName}`,
    durationSec,
    text: data.dialogue,
    provider: `sandbox:${data.provider}`,
    updatedAt: new Date().toISOString(),
  };
}

export async function runSandboxI2V(params: {
  data: I2VNodeData;
  compiledPrompt: string;
  matchedAliases: string[];
  loras: string[];
  posterUrl?: string;
  audioUrl?: string;
  audioDurationSec?: number;
  contentHash: string;
}): Promise<NodeOutputPayload> {
  await ensureGeneratedDir();
  const { data, compiledPrompt, matchedAliases, loras, contentHash } = params;
  const durationSec = Number(
    Math.max(2, Math.min(15, params.audioDurationSec ?? data.durationSec ?? 6)).toFixed(1)
  );
  const fileName = `clip_${contentHash.slice(0, 12)}.mp4`;
  const posterFileName = `clip_poster_${contentHash.slice(0, 12)}.jpg`;
  const lastFrameFileName = `clip_last_${contentHash.slice(0, 12)}.jpg`;
  const outputPath = path.join(GENERATED_DIR, fileName);
  const posterPath = path.join(GENERATED_DIR, posterFileName);
  const lastFramePath = path.join(GENERATED_DIR, lastFrameFileName);

  const hue = hashHue(`${compiledPrompt}:${data.seed}:${data.cameraMove}`);
  const c1 = `0x${hslToHex(hue, 72, 22)}`;
  const c2 = `0x${hslToHex((hue + 58) % 360, 75, 16)}`;
  const c3 = `0x${hslToHex((hue + 140) % 360, 82, 34)}`;
  const fps = 24;
  const totalFrames = Math.max(48, Math.round(durationSec * fps));

  // If upstream T2I produced a real raster image (PNG/JPG/WebP), animate THAT keyframe with
  // smooth cinematic Ken Burns camera motion instead of abstract demo gradients!
  const posterFullPath = resolveLocalMediaPath(params.posterUrl);
  let useRasterKeyframe = false;
  if (posterFullPath) {
    const ext = path.extname(posterFullPath).toLowerCase();
    if ([".png", ".jpg", ".jpeg", ".webp"].includes(ext)) {
      try {
        await fs.access(posterFullPath);
        useRasterKeyframe = true;
      } catch {
        useRasterKeyframe = false;
      }
    }
  }

  const audioFullPath = params.audioUrl?.startsWith("/api/media/")
    ? path.join(GENERATED_DIR, decodeURIComponent(params.audioUrl.slice("/api/media/".length)))
    : params.audioUrl?.startsWith("/generated/")
      ? path.join(process.cwd(), "public", params.audioUrl.replace(/^\//, ""))
      : null;

  let hasAudioFile = false;
  if (audioFullPath) {
    try {
      await fs.access(audioFullPath);
      hasAudioFile = true;
    } catch {
      hasAudioFile = false;
    }
  }

  const args: string[] = ["-y"];
  if (useRasterKeyframe && posterFullPath) {
    let zpExpr = `z='1+0.12*on/${totalFrames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`;
    if (data.cameraMove === "拉镜") {
      zpExpr = `z='1.14-0.12*on/${totalFrames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`;
    } else if (data.cameraMove === "左摇") {
      zpExpr = `z='1.12':x='(iw-iw/zoom)*(1-on/${totalFrames})':y='ih/2-(ih/zoom/2)'`;
    } else if (data.cameraMove === "右摇") {
      zpExpr = `z='1.12':x='(iw-iw/zoom)*(on/${totalFrames})':y='ih/2-(ih/zoom/2)'`;
    } else if (data.cameraMove === "环绕") {
      zpExpr = `z='1.06+0.08*on/${totalFrames}':x='(iw-iw/zoom)*(0.2+0.6*on/${totalFrames})':y='ih/2-(ih/zoom/2)'`;
    } else if (data.cameraMove === "固定") {
      zpExpr = `z='1+0.03*on/${totalFrames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`;
    }
    args.push("-loop", "1", "-t", String(durationSec), "-i", posterFullPath);
    if (hasAudioFile && audioFullPath) {
      args.push("-i", audioFullPath);
    } else {
      args.push("-f", "lavfi", "-t", String(durationSec), "-i", "anullsrc=r=24000:cl=mono");
    }
    args.push(
      "-vf",
      `scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,zoompan=${zpExpr}:d=${totalFrames}:s=540x960:fps=${fps},format=yuv420p`,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-t",
      String(durationSec),
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      outputPath
    );
  } else {
    const speedFactor = data.cameraMove === "固定" ? 0.25 : 0.75;
    const filterGraph = `gradients=s=540x960:r=${fps}:d=${durationSec}:c0=${c1}:c1=${c2}:c2=${c3}:speed=${speedFactor},vignette=PI/4,drawbox=x='mod(t*180,540)-60':y=890:w=120:h=6:color=white@0.65:t=fill,drawbox=x=24:y=24:w=492:h=912:color=white@0.18:t=2,format=yuv420p`;
    args.push("-f", "lavfi", "-i", filterGraph);
    if (hasAudioFile && audioFullPath) {
      args.push("-i", audioFullPath);
      args.push(
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-shortest",
        "-movflags",
        "+faststart",
        outputPath
      );
    } else {
      args.push(
        "-f",
        "lavfi",
        "-i",
        `anullsrc=r=22050:cl=mono`,
        "-t",
        String(durationSec),
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-shortest",
        "-movflags",
        "+faststart",
        outputPath
      );
    }
  }

  let videoUrl = "";
  let finalPosterUrl = params.posterUrl;
  let lastFrameUrl: string | undefined;

  try {
    await execFileAsync("ffmpeg", args, { timeout: 30000 });
    videoUrl = `/api/media/${fileName}`;

    // Extract static JPEG poster for LRU OOM-safe fallback
    await execFileAsync(
      "ffmpeg",
      ["-y", "-i", outputPath, "-ss", "0.4", "-vframes", "1", "-q:v", "4", posterPath],
      { timeout: 10000 }
    );
    if (!finalPosterUrl) {
      finalPosterUrl = `/api/media/${posterFileName}`;
    }

    // Extract exact last frame for downstream First-Last Frame Chaining
    await execFileAsync(
      "ffmpeg",
      ["-y", "-sseof", "-0.12", "-i", outputPath, "-vframes", "1", "-q:v", "3", lastFramePath],
      { timeout: 10000 }
    );
    lastFrameUrl = `/api/media/${lastFrameFileName}`;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Sandbox FFmpeg 渲染失败: ${msg}`);
  }

  return {
    summary: `${data.cameraMove} · ${durationSec}s · ${data.useLightningLora ? "4步 Lightning" : "20步 精渲"}`,
    videoUrl,
    posterUrl: finalPosterUrl,
    lastFrameUrl,
    imageUrl: lastFrameUrl ?? finalPosterUrl,
    audioUrl: params.audioUrl,
    durationSec,
    compiledPrompt,
    matchedAliases,
    loras,
    provider: `sandbox:${data.model}`,
    updatedAt: new Date().toISOString(),
  };
}

export async function runSandboxQC(params: {
  data: QCNodeData;
  contentHash: string;
  attempt: number;
}): Promise<NodeOutputPayload> {
  // Deterministic score derived from hash + attempt so autoRetry demonstrably improves score on attempt 2
  const hashNum = parseInt(params.contentHash.slice(0, 4), 16) % 24;
  const baseScore = params.attempt > 1 ? 89 + (hashNum % 9) : 74 + hashNum;
  const passed = baseScore >= params.data.threshold;

  return {
    summary: passed
      ? `质检通过 (${baseScore}分 ≥ ${params.data.threshold})`
      : `一致性偏低 (${baseScore}分 < ${params.data.threshold})`,
    qcScore: baseScore,
    qcPassed: passed,
    qcNotes: passed
      ? "人脸特征锚定稳定，手部结构与运镜光影连续，无明显闪烁穿帮。"
      : "检测到轻微服装细节偏移，已触发上游换 Seed 自动重抽。",
    retried: params.attempt > 1,
    provider: "sandbox-vlm-qc",
    updatedAt: new Date().toISOString(),
  };
}

export async function runSandboxLipSync(params: {
  data: LipSyncNodeData;
  sourceVideoUrl?: string;
  sourceAudioUrl?: string;
  posterUrl?: string;
  durationSec?: number;
  contentHash: string;
}): Promise<NodeOutputPayload> {
  await ensureGeneratedDir();
  const videoPath = resolveLocalMediaPath(params.sourceVideoUrl);
  if (!videoPath) {
    throw new Error("Lip-Sync 节点需要上游视频输入（请先连接并运行 I2V 视频节点）");
  }
  const audioPath = resolveLocalMediaPath(params.sourceAudioUrl);
  const fileName = `lipsync_${params.contentHash.slice(0, 12)}.mp4`;
  const lastFrameName = `lipsync_last_${params.contentHash.slice(0, 12)}.jpg`;
  const outputPath = path.join(GENERATED_DIR, fileName);
  const lastFramePath = path.join(GENERATED_DIR, lastFrameName);

  // Align video seamlessly to full 5–15s spoken audio duration before muxing so speech is never cut off
  let effectiveVideoPath = videoPath;
  let alignedDur = params.durationSec ?? 6;
  if (params.sourceVideoUrl && params.sourceAudioUrl) {
    const aligned = await alignVideoToAudioDuration({
      videoUrl: params.sourceVideoUrl,
      audioUrl: params.sourceAudioUrl,
      targetDurationSec: params.durationSec,
      targetFps: 25,
      contentHash: `ls_${params.contentHash}`,
    });
    const resolvedAligned = resolveLocalMediaPath(aligned.videoUrl);
    if (resolvedAligned) {
      effectiveVideoPath = resolvedAligned;
      alignedDur = aligned.durationSec;
    }
  }

  const args: string[] = ["-y", "-i", effectiveVideoPath];
  if (audioPath) {
    args.push("-i", audioPath);
  }
  // Subtle mouth-sync telemetry bar & full-duration audio muxing
  args.push(
    "-vf",
    "drawbox=x=20:y=20:w=155:h=26:color=0x06B6D4@0.55:t=fill,format=yuv420p",
    "-map",
    "0:v:0",
    "-map",
    audioPath ? "1:a:0" : "0:a:0",
    "-t",
    alignedDur.toFixed(2),
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    outputPath
  );

  await execFileAsync("ffmpeg", args, { timeout: 35_000, windowsHide: true });
  await execFileAsync(
    "ffmpeg",
    ["-y", "-sseof", "-0.12", "-i", outputPath, "-vframes", "1", "-q:v", "3", lastFramePath],
    { timeout: 10_000 }
  );

  return {
    summary: `口型对齐完成 (${params.data.model} · 强度 ${params.data.syncStrength} · ${alignedDur}s)`,
    videoUrl: `/api/media/${fileName}`,
    posterUrl: params.posterUrl ?? `/api/media/${lastFrameName}`,
    lastFrameUrl: `/api/media/${lastFrameName}`,
    imageUrl: `/api/media/${lastFrameName}`,
    audioUrl: params.sourceAudioUrl,
    durationSec: Number(alignedDur.toFixed(2)),
    provider: `sandbox:${params.data.model}`,
    updatedAt: new Date().toISOString(),
  };
}

export async function runSandboxUpscale(params: {
  data: UpscaleNodeData;
  sourceVideoUrl?: string;
  posterUrl?: string;
  audioUrl?: string;
  durationSec?: number;
  contentHash: string;
}): Promise<NodeOutputPayload> {
  await ensureGeneratedDir();
  const videoPath = resolveLocalMediaPath(params.sourceVideoUrl);
  if (!videoPath) {
    throw new Error("后处理超分节点需要上游视频输入");
  }

  const targetSize =
    params.data.targetResolution === "2k" ? "1080:1920" : "720:1280";
  const fileName = `upscale_${params.contentHash.slice(0, 12)}.mp4`;
  const lastFrameName = `upscale_last_${params.contentHash.slice(0, 12)}.jpg`;
  const outputPath = path.join(GENERATED_DIR, fileName);
  const lastFramePath = path.join(GENERATED_DIR, lastFrameName);

  await execFileAsync(
    "ffmpeg",
    [
      "-y",
      "-i",
      videoPath,
      "-vf",
      `scale=${targetSize}:flags=lanczos,fps=${params.data.targetFps},unsharp=5:5:0.6,format=yuv420p`,
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "copy",
      "-movflags",
      "+faststart",
      outputPath,
    ],
    { timeout: 45_000 }
  );
  await execFileAsync(
    "ffmpeg",
    ["-y", "-sseof", "-0.12", "-i", outputPath, "-vframes", "1", "-q:v", "3", lastFramePath],
    { timeout: 10_000 }
  );

  return {
    summary: `超分补帧完成 (${params.data.targetResolution.toUpperCase()} @ ${params.data.targetFps}fps)`,
    videoUrl: `/api/media/${fileName}`,
    posterUrl: params.posterUrl ?? `/api/media/${lastFrameName}`,
    lastFrameUrl: `/api/media/${lastFrameName}`,
    imageUrl: `/api/media/${lastFrameName}`,
    audioUrl: params.audioUrl,
    durationSec: params.durationSec ?? 4,
    provider: `sandbox:${params.data.model}`,
    updatedAt: new Date().toISOString(),
  };
}
