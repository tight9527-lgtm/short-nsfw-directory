"use client";

import React, { useState } from "react";
import {
  BookmarkPlus,
  Camera,
  Check,
  FileText,
  Globe2,
  Library,
  Loader2,
  MapPin,
  Package,
  Plus,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Shirt,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Volume2,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import type {
  CharacterAsset,
  CharacterFacialDNA,
  CharacterOutfit,
  PropAsset,
  SceneAsset,
  WorldContextBible,
} from "@/types/workflow";
import { uid } from "@/lib/utils";
import { DirectorStyleSelector } from "@/components/shared/DirectorStyleSelector";
import {
  CHARACTER_ACCENT_OPTIONS,
  CHARACTER_VOICE_OPTIONS,
} from "@/lib/audio/voices";
import { exportProjectBibleToMarkdown } from "@/lib/export/storyboard";
import type { ScriptNodeData } from "@/types/workflow";

const WORLD_CONTEXT_FIELDS: Array<{
  key: keyof WorldContextBible;
  label: string;
  placeholder: string;
}> = [
  {
    key: "era",
    label: "时代与世界观背景",
    placeholder: "如：近未来霓虹都市 / 唐风玄幻仙侠",
  },
  {
    key: "atmosphere",
    label: "全局环境与情绪氛围",
    placeholder: "如：暴雨霓虹、潮湿压抑与强烈悬疑张力",
  },
  {
    key: "visualStyle",
    label: "视觉画风与电影质感",
    placeholder: "如：变形宽银幕电影质感、8K 真实光追反射",
  },
  {
    key: "colorPalette",
    label: "全剧统一色彩基调",
    placeholder: "如：冷青 #06B6D4、霓虹洋红 #F43F5E、午夜深蓝",
  },
  {
    key: "narrativeTone",
    label: "叙事语境与剪辑节奏",
    placeholder: "如：强钩子快节奏反转、情感张力克制而锋利",
  },
  {
    key: "dialogueStyle",
    label: "台词语境与说话风格",
    placeholder: "如：短促凌厉、富有潜台词与人物留白",
  },
  {
    key: "soundscape",
    label: "环境音与配乐语境",
    placeholder: "如：雨夜底噪、低频合成器脉冲与关键帧心跳重音",
  },
];

export function AssetVaultDrawer() {
  const projectId = useStudioStore((s) => s.projectId);
  const projectName = useStudioStore((s) => s.projectName);
  const projectDescription = useStudioStore((s) => s.projectDescription);
  const nodes = useStudioStore((s) => s.nodes);
  const seasonPlan = useStudioStore((s) => s.seasonPlan);
  const runtimeSettings = useStudioStore((s) => s.runtimeSettings);
  const assets = useStudioStore((s) => s.assets);
  const scenes = useStudioStore((s) => s.scenes);
  const props = useStudioStore((s) => s.props);
  const upsertProp = useStudioStore((s) => s.upsertProp);
  const deleteProp = useStudioStore((s) => s.deleteProp);
  const worldContext = useStudioStore((s) => s.worldContext);
  const upsertAsset = useStudioStore((s) => s.upsertAsset);
  const deleteAsset = useStudioStore((s) => s.deleteAsset);
  const addCharacterNodeFromAsset = useStudioStore(
    (s) => s.addCharacterNodeFromAsset
  );
  const upsertScene = useStudioStore((s) => s.upsertScene);
  const deleteScene = useStudioStore((s) => s.deleteScene);
  const updateWorldContext = useStudioStore((s) => s.updateWorldContext);
  const applyDirectorStyle = useStudioStore((s) => s.applyDirectorStyle);
  const openLibrary = useStudioStore((s) => s.openLibrary);
  const promoteCharacterToGlobalLibrary = useStudioStore(
    (s) => s.promoteCharacterToGlobalLibrary
  );
  const rescanProjectCast = useStudioStore((s) => s.rescanProjectCast);
  const generateBibleArt = useStudioStore((s) => s.generateBibleArt);
  const openImageLightbox = useStudioStore((s) => s.openImageLightbox);
  const showToast = useStudioStore((s) => s.showToast);

  const [tab, setTab] = useState<"characters" | "scenes" | "props" | "context">(
    "characters"
  );
  const [creating, setCreating] = useState(false);
  const [rescanningCast, setRescanningCast] = useState(false);
  const [generatingArtKind, setGeneratingArtKind] = useState<
    "characters" | "scenes" | "props" | null
  >(null);
  const [auditioningId, setAuditioningId] = useState<string | null>(null);
  const [auditionUrls, setAuditionUrls] = useState<Record<string, string>>({});
  const [refiningId, setRefiningId] = useState<string | null>(null);
  const [variationMap, setVariationMap] = useState<Record<string, number>>({});
  const [swappingOutfitKey, setSwappingOutfitKey] = useState<string | null>(null);
  const [addingOutfitFor, setAddingOutfitFor] = useState<string | null>(null);
  const [newOutfitName, setNewOutfitName] = useState("");
  const [newOutfitCtx, setNewOutfitCtx] = useState("");
  const [newOutfitDesc, setNewOutfitDesc] = useState("");

  const handleTryOnOutfit = async (
    asset: CharacterAsset,
    outfit: CharacterOutfit
  ) => {
    const key = `${asset.id}:${outfit.id}`;
    setSwappingOutfitKey(key);
    try {
      const res = await fetch("/api/agent/generate-bible-art", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "outfit_swap",
          character: asset,
          outfitId: outfit.id,
          worldContext,
          settings: runtimeSettings,
        }),
      });
      const data = (await res.json()) as {
        imageUrl?: string;
        provider?: string;
        error?: string;
      };
      if (!res.ok || !data.imageUrl) {
        throw new Error(data.error ?? "锁脸换装试穿失败");
      }
      const nextOutfits = (asset.outfits ?? []).map((o) =>
        o.id === outfit.id ? { ...o, referenceImageUrl: data.imageUrl } : o
      );
      upsertAsset({
        ...asset,
        outfits: nextOutfits,
      });
      showToast(
        "success",
        `已为 @${asset.alias} 生成【${outfit.name}】锁脸试穿照（${data.provider ?? "Qwen-Edit"}）`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "锁脸换装试穿失败");
    } finally {
      setSwappingOutfitKey(null);
    }
  };

  const handleAuditionVoice = async (asset: CharacterAsset) => {
    setAuditioningId(asset.id);
    try {
      const res = await fetch("/api/tts/audition", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          character: asset,
          directorStyleId: worldContext?.directorStyleId,
          settings: runtimeSettings,
        }),
      });
      const data = (await res.json()) as {
        audioUrl?: string;
        durationSec?: number;
        provider?: string;
        error?: string;
      };
      if (!res.ok || !data.audioUrl) {
        throw new Error(data.error ?? "声线试听失败");
      }
      setAuditionUrls((prev) => ({ ...prev, [asset.id]: data.audioUrl! }));
      showToast(
        "success",
        `已生成 @${asset.alias} 声线试听（${data.durationSec ?? 3}s · ${data.provider ?? "TTS"}）`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "声线试听失败");
    } finally {
      setAuditioningId(null);
    }
  };

  // Character draft
  const [alias, setAlias] = useState("");
  const [role, setRole] = useState("");
  const [appearance, setAppearance] = useState("");
  const [outfit, setOutfit] = useState("");
  const [loraName, setLoraName] = useState("");

  const handleRefineExistingCharacter = async (
    asset: CharacterAsset,
    slotIndex: number
  ) => {
    setRefiningId(asset.id);
    const nextVar = (variationMap[asset.id] ?? 0) + 1;
    try {
      const res = await fetch("/api/agent/refine-character", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          bookId: seasonPlan?.bookId,
          name: asset.name,
          alias: asset.alias,
          role: asset.role,
          genre: worldContext?.era || "都市动作悬疑微短剧",
          worldContext,
          slotIndex,
          variationIndex: nextVar,
          settings: runtimeSettings,
        }),
      });
      const data = (await res.json()) as {
        profile?: {
          role: string;
          personality?: string;
          personalityAnchors?: string;
          signatureProps?: string;
          facialDna?: CharacterFacialDNA;
          appearance: string;
          outfit: string;
          outfits?: CharacterOutfit[];
          styleTags: string;
          voiceId: string;
          cuesDetected?: string[];
        };
        error?: string;
      };
      if (!res.ok || !data.profile) {
        throw new Error(data.error ?? "角色外貌细化失败");
      }
      setVariationMap((prev) => ({ ...prev, [asset.id]: nextVar }));
      upsertAsset({
        ...asset,
        role: data.profile.role,
        personality: data.profile.personality,
        personalityAnchors: data.profile.personalityAnchors,
        signatureProps: data.profile.signatureProps,
        facialDna: data.profile.facialDna ?? asset.facialDna,
        appearance: data.profile.appearance,
        outfit: data.profile.outfit,
        outfits:
          data.profile.outfits && data.profile.outfits.length > 0
            ? data.profile.outfits
            : asset.outfits,
        defaultOutfitId:
          data.profile.outfits?.[0]?.id ?? asset.defaultOutfitId,
        styleTags: data.profile.styleTags,
        voiceId: data.profile.voiceId,
      });
      const cueText = data.profile.cuesDetected?.length
        ? `（提取原著特征：${data.profile.cuesDetected.join(" / ")}）`
        : "";
      showToast(
        "success",
        `已为 @${asset.alias} 生成 10 维精细外貌、性格视觉锚点与多层次服装词${cueText}`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "外貌细化失败");
    } finally {
      setRefiningId(null);
    }
  };

  const handleRefineDraft = async () => {
    const cleanAlias = alias.replace(/^@/, "").trim();
    if (!cleanAlias) {
      showToast("error", "请先填写角色别名");
      return;
    }
    setRefiningId("__draft__");
    try {
      const res = await fetch("/api/agent/refine-character", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          bookId: seasonPlan?.bookId,
          name: cleanAlias,
          alias: cleanAlias,
          role: role.trim(),
          genre: worldContext?.era || "都市动作悬疑微短剧",
          worldContext,
          slotIndex: assets.length,
          settings: runtimeSettings,
        }),
      });
      const data = (await res.json()) as {
        profile?: {
          role: string;
          appearance: string;
          outfit: string;
        };
        error?: string;
      };
      if (!res.ok || !data.profile) {
        throw new Error(data.error ?? "生成失败");
      }
      if (!role.trim()) setRole(data.profile.role);
      setAppearance(data.profile.appearance);
      setOutfit(data.profile.outfit);
      showToast("success", `已为 @${cleanAlias} 补全差异化 7 维外貌与服装锁定词`);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "生成失败");
    } finally {
      setRefiningId(null);
    }
  };

  // Scene draft
  const [sceneAlias, setSceneAlias] = useState("");
  const [sceneEnv, setSceneEnv] = useState("");
  const [sceneLight, setSceneLight] = useState("");
  const [sceneCam, setSceneCam] = useState("");

  // Prop / Product draft
  const [propAlias, setPropAlias] = useState("");
  const [propMaterial, setPropMaterial] = useState("");
  const [propDesc, setPropDesc] = useState("");
  const [propIsRealPhoto, setPropIsRealPhoto] = useState(false);
  const [propUploadUrl, setPropUploadUrl] = useState<string | null>(null);

  const uploadRealPropPhoto = async (file: File): Promise<string | null> => {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/assets/upload-prop", { method: "POST", body: form });
    const data = (await res.json()) as { imageUrl?: string; error?: string };
    if (!res.ok || !data.imageUrl) {
      showToast("error", data.error ?? "商品/道具参考图上传失败");
      return null;
    }
    showToast("success", `已上传商品/道具母版图：${file.name}`);
    return data.imageUrl;
  };

  const uploadLocalRefImage = async (file: File): Promise<string | null> => {
    const form = new FormData();
    form.append("file", file);
    form.append("kind", "image");
    const res = await fetch("/api/upload", { method: "POST", body: form });
    const data = (await res.json()) as { url?: string; error?: string };
    if (!res.ok || !data.url) {
      showToast("error", data.error ?? "图片上传失败");
      return null;
    }
    showToast("success", `已上传参考图：${file.name}`);
    return data.url;
  };

  const handleCreateChar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!alias.trim()) return;
    const cleanAlias = alias.replace(/^@/, "").trim();
    const asset: CharacterAsset = {
      id: uid("asset"),
      name: cleanAlias,
      alias: cleanAlias,
      role: role.trim() || "核心角色",
      appearance:
        appearance.trim() ||
        "26岁左右真实中国青年面孔，自然五官轮廓与真实皮肤毛孔质感，生活化日常发型",
      outfit: outfit.trim() || "合身素色日常棉质衬衫或休闲夹克，自然衣料褶皱与平底鞋",
      styleTags:
        "photorealistic live-action film still, 35mm cinema camera, natural skin pores, unretouched realism, no CGI, no anime",
      loraName: loraName.trim() || `${cleanAlias}_v1.safetensors`,
      voiceId: "cosy_default_01",
      accentColor: "#F59E0B",
      referenceImages: [],
      syntheticOnly: true,
    };
    upsertAsset(asset);
    addCharacterNodeFromAsset(asset);
    setAlias("");
    setRole("");
    setAppearance("");
    setOutfit("");
    setLoraName("");
    setCreating(false);
  };

  const handleCreateScene = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sceneAlias.trim()) return;
    const clean = sceneAlias.replace(/^#/, "").trim();
    const scene: SceneAsset = {
      id: uid("scene"),
      name: clean,
      alias: clean,
      environment: sceneEnv.trim() || "雨夜霓虹都市高楼天台，雾气弥漫",
      lighting: sceneLight.trim() || "冷青与洋红双色霓虹轮廓光",
      cameraNotes: sceneCam.trim() || "35mm 变形宽银幕电影镜头",
      styleTags: "cinematic atmosphere, consistent lighting, 8k",
      accentColor: "#06B6D4",
    };
    upsertScene(scene);
    setSceneAlias("");
    setSceneEnv("");
    setSceneLight("");
    setSceneCam("");
    setCreating(false);
  };

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-r border-white/10 bg-[#0d0f16]">
      <div className="flex items-center justify-between border-b border-white/10 px-2.5 py-2.5">
        <div className="flex gap-1 rounded-lg bg-white/[0.04] p-0.5">
          <button
            type="button"
            onClick={() => {
              setTab("characters");
              setCreating(false);
            }}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold ${
              tab === "characters"
                ? "bg-amber-500/25 text-amber-200"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Users className="h-3 w-3" /> @角色 ({assets.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("scenes");
              setCreating(false);
            }}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold ${
              tab === "scenes"
                ? "bg-cyan-500/25 text-cyan-200"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <MapPin className="h-3 w-3" /> #场景 ({scenes.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("props");
              setCreating(false);
            }}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold ${
              tab === "props"
                ? "bg-emerald-500/25 text-emerald-200"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Package className="h-3 w-3" /> $道具 ({props.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("context");
              setCreating(false);
            }}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold ${
              tab === "context"
                ? "bg-fuchsia-500/25 text-fuchsia-200"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Globe2 className="h-3 w-3" /> 语境
          </button>
        </div>
        {tab !== "context" && (
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[10px] font-semibold text-white hover:bg-white/20"
          >
            <Plus className="h-3 w-3" /> 新建
          </button>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-b border-white/8 bg-emerald-500/5 px-3 py-2 text-[10px] text-emerald-300/90">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>
            全剧四维圣经：<b>@角色</b> + <b>#场景</b> + <b>$道具</b> + <b>语境</b>
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            const scriptNode = nodes.find((n) => n.data.nodeType === "script");
            const shots =
              scriptNode?.data.nodeType === "script"
                ? (scriptNode.data as ScriptNodeData).storyboardShots
                : undefined;
            const md = exportProjectBibleToMarkdown({
              projectName,
              description: projectDescription,
              worldContext,
              characters: assets,
              scenes,
              shots,
            });
            const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `${projectName}_制片圣经.md`;
            a.click();
            URL.revokeObjectURL(url);
            showToast("success", `已导出全剧三合一制片圣经：${projectName}_制片圣经.md`);
          }}
          title="导出包含世界观语境、全员角色卡、全场景光影圣经与分镜表的完整 Markdown 制片文档"
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/30"
        >
          <FileText className="h-3 w-3" /> 导出圣经
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {tab === "characters" ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => openLibrary("characters")}
                className="flex items-center justify-center gap-1 rounded-xl border border-amber-500/35 bg-amber-500/10 px-2 py-2 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/20"
              >
                <Library className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">全局角色库导入</span>
              </button>
              <button
                type="button"
                disabled={rescanningCast}
                onClick={async () => {
                  setRescanningCast(true);
                  try {
                    await rescanProjectCast();
                  } finally {
                    setRescanningCast(false);
                  }
                }}
                title="重扫原著全文（前/中/后多章采样）或全剧剧本，为旧项目一键补全最多 12 位角色（解除早期 3 人上限）"
                className="flex items-center justify-center gap-1 rounded-xl border border-fuchsia-500/35 bg-fuchsia-500/10 px-2 py-2 text-[10px] font-semibold text-fuchsia-200 hover:bg-fuchsia-500/20 disabled:opacity-50"
              >
                {rescanningCast ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">重扫原著补全角色</span>
              </button>
            </div>
            <button
              type="button"
              disabled={generatingArtKind !== null || assets.length === 0}
              onClick={async () => {
                setGeneratingArtKind("characters");
                try {
                  await generateBibleArt("characters", false);
                } finally {
                  setGeneratingArtKind(null);
                }
              }}
              title="开拍前一键为全部角色生成定妆照参考图（Live 模式走 ComfyUI Flux 实拍，支持后续 T2I 视觉锁脸）"
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-45"
            >
              {generatingArtKind === "characters" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Camera className="h-3.5 w-3.5" />
              )}
              {generatingArtKind === "characters"
                ? "正在批量拍摄全员定妆照…"
                : "一键生成全员定妆照（开拍前审颜）"}
            </button>

            {creating && (
              <form
                onSubmit={handleCreateChar}
                className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3"
              >
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-semibold text-amber-200">
                    注册纯虚拟角色资产
                  </div>
                  <button
                    type="button"
                    disabled={refiningId === "__draft__"}
                    onClick={() => void handleRefineDraft()}
                    className="inline-flex items-center gap-1 rounded bg-fuchsia-500/20 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-200 hover:bg-fuchsia-500/35 disabled:opacity-50"
                  >
                    {refiningId === "__draft__" ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3" />
                    )}
                    AI 生成精细锁定词
                  </button>
                </div>
                <input
                  value={alias}
                  onChange={(e) => setAlias(e.target.value)}
                  placeholder="角色别名（如：林风 -> @林风）"
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-amber-400"
                  required
                />
                <input
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="定位（如：女主 · 机械师）"
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none"
                />
                <textarea
                  value={appearance}
                  onChange={(e) => setAppearance(e.target.value)}
                  rows={2}
                  placeholder="外貌锁定词"
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none"
                />
                <input
                  value={outfit}
                  onChange={(e) => setOutfit(e.target.value)}
                  placeholder="服装锁定词"
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none"
                />
                <input
                  value={loraName}
                  onChange={(e) => setLoraName(e.target.value)}
                  placeholder="LoRA 文件名（可选）"
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 font-mono text-[11px] text-white outline-none"
                />
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setCreating(false)}
                    className="rounded-md px-2.5 py-1 text-[11px] text-slate-400"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="rounded-md bg-amber-500 px-3 py-1 text-[11px] font-semibold text-slate-950"
                  >
                    保存并加入画布
                  </button>
                </div>
              </form>
            )}

            {assets.map((asset, idx) => (
              <div
                key={asset.id}
                className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3"
              >
                <div className="flex items-center justify-between">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: asset.accentColor }}
                    />
                    <span className="shrink-0 font-mono text-xs font-bold text-amber-300">
                      @{asset.alias}
                    </span>
                    <span className="truncate text-[10px] text-slate-400">
                      {asset.role}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={refiningId === asset.id}
                      onClick={() => void handleRefineExistingCharacter(asset, idx)}
                      title="结合原著语境与角色定位，一键生成/换一组 7 维精细外貌与服装锁定词"
                      className="inline-flex items-center gap-1 rounded-md border border-fuchsia-500/35 bg-fuchsia-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-fuchsia-200 hover:bg-fuchsia-500/30 disabled:opacity-50"
                    >
                      {refiningId === asset.id ? (
                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-2.5 w-2.5" />
                      )}
                      细化外貌
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteAsset(asset.id)}
                      className="p-0.5 text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {asset.referenceImages[0] && (
                  <div
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      openImageLightbox({
                        src: asset.referenceImages[0],
                        title: `角色参考图 · @${asset.alias}`,
                        subtitle: `${asset.role} · ${asset.appearance.slice(0, 60)}`,
                      });
                    }}
                    title="双击弹窗完整预览原图"
                    className="group relative cursor-zoom-in overflow-hidden rounded-lg border border-white/10"
                  >
                    <img
                      src={asset.referenceImages[0]}
                      alt={asset.alias}
                      className="h-24 w-full object-cover transition group-hover:brightness-110"
                    />
                    <span className="pointer-events-none absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[9px] text-slate-200 opacity-0 transition group-hover:opacity-100">
                      双击完整预览
                    </span>
                  </div>
                )}

                <div className="space-y-1 text-[11px] text-slate-300">
                  <div>
                    <span className="text-slate-500">外貌：</span>
                    {asset.appearance}
                  </div>
                  {asset.personality && (
                    <div>
                      <span className="text-slate-500">性格：</span>
                      {asset.personality}
                    </div>
                  )}
                  {asset.personalityAnchors && (
                    <div className="rounded bg-fuchsia-500/10 px-1.5 py-1 text-[10px] text-fuchsia-200/95">
                      <span className="font-semibold text-fuchsia-300">性格视觉锚点：</span>
                      {asset.personalityAnchors}
                    </div>
                  )}
                  <div>
                    <span className="text-slate-500">服装：</span>
                    {asset.outfit}
                  </div>
                  {asset.signatureProps && (
                    <div>
                      <span className="text-slate-500">随身细节：</span>
                      {asset.signatureProps}
                    </div>
                  )}
                  <div className="font-mono text-[10px] text-slate-400">
                    LoRA: {asset.loraName}
                  </div>
                </div>

                {/* Multi-Outfit Wardrobe System (v0.34) */}
                <div className="space-y-1.5 rounded-lg border border-amber-500/20 bg-amber-500/[0.04] p-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 text-[10px] font-semibold text-amber-200">
                      <Shirt className="h-3 w-3 text-amber-400" />
                      多套戏服衣橱 ({asset.outfits?.length || 1} 套)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingOutfitFor(addingOutfitFor === asset.id ? null : asset.id);
                        setNewOutfitName("");
                        setNewOutfitCtx("");
                        setNewOutfitDesc("");
                      }}
                      className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200 hover:bg-amber-500/35"
                    >
                      <Plus className="h-2.5 w-2.5" /> 添加造型
                    </button>
                  </div>

                  {addingOutfitFor === asset.id && (
                    <div className="space-y-1 rounded-md border border-amber-500/30 bg-black/50 p-1.5">
                      <div className="grid grid-cols-2 gap-1">
                        <input
                          value={newOutfitName}
                          onChange={(e) => setNewOutfitName(e.target.value)}
                          placeholder="造型名（如：雨夜便衣）"
                          className="rounded border border-white/10 bg-black/60 px-1.5 py-1 text-[10px] text-white outline-none focus:border-amber-400"
                        />
                        <input
                          value={newOutfitCtx}
                          onChange={(e) => setNewOutfitCtx(e.target.value)}
                          placeholder="适用场景（如：外出潜伏）"
                          className="rounded border border-white/10 bg-black/60 px-1.5 py-1 text-[10px] text-white outline-none focus:border-amber-400"
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={newOutfitDesc}
                        onChange={(e) => setNewOutfitDesc(e.target.value)}
                        placeholder="详细服装描述（内搭/外衣/下装/鞋履与面料质感）…"
                        className="w-full rounded border border-white/10 bg-black/60 px-1.5 py-1 text-[10px] text-white outline-none focus:border-amber-400"
                      />
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setAddingOutfitFor(null)}
                          className="rounded px-1.5 py-0.5 text-[9px] text-slate-400 hover:text-white"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!newOutfitName.trim() || !newOutfitDesc.trim()) {
                              showToast("error", "请填写造型名称和服装描述");
                              return;
                            }
                            const existing =
                              asset.outfits && asset.outfits.length > 0
                                ? asset.outfits
                                : [
                                    {
                                      id: "outfit_default",
                                      name: "默认主造型",
                                      sceneContext: "日常主线场景",
                                      description: asset.outfit,
                                    },
                                  ];
                            const added: CharacterOutfit = {
                              id: uid("outfit"),
                              name: newOutfitName.trim(),
                              sceneContext: newOutfitCtx.trim() || "特定剧情换场",
                              description: newOutfitDesc.trim(),
                            };
                            upsertAsset({
                              ...asset,
                              outfits: [...existing, added],
                              defaultOutfitId: asset.defaultOutfitId ?? existing[0].id,
                            });
                            setAddingOutfitFor(null);
                            showToast("success", `已为 @${asset.alias} 新增戏服【${added.name}】`);
                          }}
                          className="rounded bg-amber-500 px-2 py-0.5 text-[9px] font-semibold text-slate-950"
                        >
                          保存造型
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="space-y-1">
                    {(asset.outfits && asset.outfits.length > 0
                      ? asset.outfits
                      : [
                          {
                            id: "outfit_default",
                            name: "默认主造型",
                            sceneContext: "全剧主线",
                            description: asset.outfit,
                          },
                        ]
                    ).map((o, oIdx) => {
                      const isDef =
                        asset.defaultOutfitId === o.id ||
                        (!asset.defaultOutfitId && oIdx === 0);
                      const swapKey = `${asset.id}:${o.id}`;
                      return (
                        <div
                          key={o.id}
                          className={`rounded-md border p-1.5 text-[10px] ${
                            isDef
                              ? "border-amber-400/40 bg-amber-500/10"
                              : "border-white/8 bg-black/35"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <div className="flex min-w-0 items-center gap-1">
                              <span className="truncate font-semibold text-slate-100">
                                {o.name}
                              </span>
                              <span className="truncate text-[9px] text-slate-400">
                                ({o.sceneContext})
                              </span>
                              {isDef && (
                                <span className="shrink-0 rounded bg-amber-500/25 px-1 text-[8px] font-bold text-amber-200">
                                  默认
                                </span>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              {!isDef && (
                                <button
                                  type="button"
                                  title="设为默认造型"
                                  onClick={() =>
                                    upsertAsset({
                                      ...asset,
                                      outfit: o.description,
                                      defaultOutfitId: o.id,
                                    })
                                  }
                                  className="rounded bg-white/8 px-1 py-0.5 text-[8px] text-slate-300 hover:bg-amber-500/25 hover:text-amber-200"
                                >
                                  <Check className="h-2.5 w-2.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={swappingOutfitKey !== null}
                                onClick={() => void handleTryOnOutfit(asset, o)}
                                title="基于该角色基础定妆脸，使用 Qwen-Image-Edit 2511 生成锁脸换装试穿图"
                                className="inline-flex items-center gap-0.5 rounded border border-cyan-500/35 bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-45"
                              >
                                {swappingOutfitKey === swapKey ? (
                                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                ) : (
                                  <Camera className="h-2.5 w-2.5" />
                                )}
                                锁脸试穿
                              </button>
                              {asset.outfits && asset.outfits.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const filtered = asset.outfits!.filter(
                                      (item) => item.id !== o.id
                                    );
                                    upsertAsset({
                                      ...asset,
                                      outfits: filtered,
                                      defaultOutfitId:
                                        asset.defaultOutfitId === o.id
                                          ? filtered[0]?.id
                                          : asset.defaultOutfitId,
                                    });
                                  }}
                                  className="text-slate-500 hover:text-rose-400"
                                >
                                  <Trash2 className="h-2.5 w-2.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="mt-0.5 line-clamp-2 text-[9px] text-slate-300/90">
                            {o.description}
                          </div>
                          {o.referenceImageUrl && (
                            <img
                              src={o.referenceImageUrl}
                              alt={`${asset.alias}-${o.name}`}
                              onClick={() =>
                                openImageLightbox({
                                  src: o.referenceImageUrl!,
                                  title: `@${asset.alias} · 【${o.name}】锁脸试穿照`,
                                  subtitle: o.description,
                                })
                              }
                              className="mt-1 h-16 w-full cursor-zoom-in rounded border border-white/10 object-cover hover:brightness-110"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Character Voice Selection & One-Click Audition */}
                <div className="space-y-1.5 rounded-lg border border-white/8 bg-black/35 p-2">
                  <div className="flex items-center gap-1.5">
                    <Volume2 className="h-3 w-3 shrink-0 text-cyan-400" />
                    <select
                      value={
                        CHARACTER_VOICE_OPTIONS.some((v) => v.id === asset.voiceId)
                          ? asset.voiceId
                          : ""
                      }
                      onChange={(e) =>
                        upsertAsset({
                          ...asset,
                          voiceId: e.target.value || "cosy_default_01",
                        })
                      }
                      title="为该角色绑定专属 Qwen3-TTS 声线（自动联动当前导演声学演技）"
                      className="min-w-0 flex-1 rounded bg-black/60 px-1.5 py-1 text-[10px] text-slate-200 outline-none focus:ring-1 focus:ring-cyan-400"
                    >
                      <option value="">自动匹配声线（按性别/人设）</option>
                      {CHARACTER_VOICE_OPTIONS.map((vo) => (
                        <option key={vo.id} value={vo.id}>
                          {vo.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={auditioningId === asset.id}
                      onClick={() => void handleAuditionVoice(asset)}
                      title="用当前绑定声线与导演风格试听一句台词"
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-cyan-500/35 bg-cyan-500/15 px-2 py-1 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-45"
                    >
                      {auditioningId === asset.id ? (
                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      ) : (
                        <Volume2 className="h-2.5 w-2.5" />
                      )}
                      试听
                    </button>
                  </div>
                  <select
                    value={asset.speechAccent ?? "auto"}
                    onChange={(e) =>
                      upsertAsset({
                        ...asset,
                        speechAccent: e.target.value,
                      })
                    }
                    title="默认标准普通话；仅当剧本明确描写角色带某地口音或手动指定时才启用方言口音"
                    className="w-full rounded bg-black/55 px-1.5 py-1 text-[10px] text-slate-300 outline-none focus:ring-1 focus:ring-cyan-400"
                  >
                    {CHARACTER_ACCENT_OPTIONS.map((ao) => (
                      <option key={ao.id} value={ao.id}>
                        {ao.label}
                      </option>
                    ))}
                  </select>
                  {auditionUrls[asset.id] && (
                    <audio
                      src={auditionUrls[asset.id]}
                      controls
                      autoPlay
                      className="h-7 w-full"
                    />
                  )}
                </div>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => addCharacterNodeFromAsset(asset)}
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] py-1.5 text-[10px] font-medium text-slate-200 hover:bg-amber-500/10"
                  >
                    <PlusCircle className="h-3 w-3 text-amber-400" /> 加画布
                  </button>
                  <button
                    type="button"
                    onClick={() => void promoteCharacterToGlobalLibrary(asset)}
                    title="将该角色沉淀到跨项目全局资产库，供其他新剧复用"
                    className="flex items-center justify-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/25"
                  >
                    <BookmarkPlus className="h-3 w-3" /> 入全局库
                  </button>
                  <label className="flex cursor-pointer items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[10px] text-slate-300 hover:bg-white/10">
                    <Upload className="h-3 w-3 text-cyan-400" /> 参考图
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const url = await uploadLocalRefImage(f);
                        if (url) {
                          upsertAsset({
                            ...asset,
                            referenceImages: [url, ...asset.referenceImages],
                          });
                        }
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
              </div>
            ))}
          </>
        ) : tab === "scenes" ? (
          <>
            <button
              type="button"
              disabled={generatingArtKind !== null || scenes.length === 0}
              onClick={async () => {
                setGeneratingArtKind("scenes");
                try {
                  await generateBibleArt("scenes", false);
                } finally {
                  setGeneratingArtKind(null);
                }
              }}
              title="开拍前一键为所有 #场景 生成光影概念图，确认场景氛围后再渲染视频"
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 py-2 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-45"
            >
              {generatingArtKind === "scenes" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Camera className="h-3.5 w-3.5" />
              )}
              {generatingArtKind === "scenes"
                ? "正在批量生成场景概念图…"
                : "一键生成全场景光影概念图"}
            </button>
            {creating && (
              <form
                onSubmit={handleCreateScene}
                className="space-y-2 rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3"
              >
                <div className="text-[11px] font-semibold text-cyan-200">
                  新建 #场景光影圣经
                </div>
                <input
                  value={sceneAlias}
                  onChange={(e) => setSceneAlias(e.target.value)}
                  placeholder="场景别名（如：霓虹天台 -> #霓虹天台）"
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-cyan-400"
                  required
                />
                <textarea
                  value={sceneEnv}
                  onChange={(e) => setSceneEnv(e.target.value)}
                  rows={2}
                  placeholder="环境建筑与陈设描述"
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none"
                />
                <input
                  value={sceneLight}
                  onChange={(e) => setSceneLight(e.target.value)}
                  placeholder="光照色温锁定词"
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none"
                />
                <input
                  value={sceneCam}
                  onChange={(e) => setSceneCam(e.target.value)}
                  placeholder="镜头焦段/质感"
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none"
                />
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setCreating(false)}
                    className="rounded-md px-2.5 py-1 text-[11px] text-slate-400"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="rounded-md bg-cyan-500 px-3 py-1 text-[11px] font-semibold text-slate-950"
                  >
                    保存场景圣经
                  </button>
                </div>
              </form>
            )}

            {scenes.map((scene) => (
              <div
                key={scene.id}
                className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: scene.accentColor }}
                    />
                    <span className="font-mono text-xs font-bold text-cyan-300">
                      #{scene.alias}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteScene(scene.id)}
                    className="text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {scene.referenceImageUrl && (
                  <div
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      openImageLightbox({
                        src: scene.referenceImageUrl!,
                        title: `场景参考图 · #${scene.alias}`,
                        subtitle: scene.environment.slice(0, 70),
                      });
                    }}
                    title="双击弹窗完整预览原图"
                    className="group relative cursor-zoom-in overflow-hidden rounded-lg border border-white/10"
                  >
                    <img
                      src={scene.referenceImageUrl}
                      alt={scene.alias}
                      className="h-24 w-full object-cover transition group-hover:brightness-110"
                    />
                    <span className="pointer-events-none absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[9px] text-slate-200 opacity-0 transition group-hover:opacity-100">
                      双击完整预览
                    </span>
                  </div>
                )}

                <div className="space-y-1 text-[11px] text-slate-300">
                  <div>
                    <span className="text-slate-500">环境：</span>
                    {scene.environment}
                  </div>
                  <div>
                    <span className="text-slate-500">光照：</span>
                    {scene.lighting}
                  </div>
                </div>

                <label className="flex w-full cursor-pointer items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] py-1.5 text-[10px] text-slate-300 hover:bg-cyan-500/10">
                  <Upload className="h-3 w-3 text-cyan-400" /> 上传场景参考图
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const url = await uploadLocalRefImage(f);
                      if (url) {
                        upsertScene({ ...scene, referenceImageUrl: url });
                      }
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            ))}
          </>
        ) : tab === "props" ? (
          <>
            <button
              type="button"
              disabled={generatingArtKind !== null || props.length === 0}
              onClick={async () => {
                setGeneratingArtKind("props");
                try {
                  await generateBibleArt("props", false);
                } finally {
                  setGeneratingArtKind(null);
                }
              }}
              title="为所有尚未上传实拍图的 $道具 一键生成棚拍三视图母版，跨镜像素锁不走样"
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-45"
            >
              {generatingArtKind === "props" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Camera className="h-3.5 w-3.5" />
              )}
              {generatingArtKind === "props"
                ? "正在拍摄道具棚拍母版…"
                : "一键生成道具棚拍母版图（或上传实拍商品图）"}
            </button>

            {creating && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = propAlias.replace(/^\$/, "").trim();
                  if (!clean) return;
                  const nextProp: PropAsset = {
                    id: uid("prop"),
                    alias: clean,
                    name: clean,
                    category: propIsRealPhoto ? "product" : "prop",
                    materialSpec:
                      propMaterial.trim() ||
                      `${clean}，高清真实材质纹理、固定比例与表面光影反光`,
                    description:
                      propDesc.trim() ||
                      `跨镜头锁定的核心道具/产品「${clean}」`,
                    referenceImages: propUploadUrl ? [propUploadUrl] : [],
                    isRealProductPhoto: propIsRealPhoto,
                    states: [
                      {
                        id: uid("pstate"),
                        name: "常规状态",
                        description: `${clean} 完整呈现在光线焦点中`,
                      },
                      {
                        id: uid("pstate"),
                        name: "手持使用",
                        description: `${clean} 被主角手持展示状态`,
                      },
                    ],
                    accentColor: "#10B981",
                  };
                  upsertProp(nextProp);
                  setPropAlias("");
                  setPropMaterial("");
                  setPropDesc("");
                  setPropUploadUrl(null);
                  setPropIsRealPhoto(false);
                  setCreating(false);
                }}
                className="space-y-2 rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-3"
              >
                <div className="text-[11px] font-semibold text-emerald-300">
                  新建 $道具 / 商业商品圣经
                </div>
                <input
                  value={propAlias}
                  onChange={(e) => setPropAlias(e.target.value)}
                  placeholder="道具别名（如：琥珀香水瓶 / 黄金合约）"
                  className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs text-white outline-none focus:border-emerald-400"
                />
                <input
                  value={propMaterial}
                  onChange={(e) => setPropMaterial(e.target.value)}
                  placeholder="物理材质不变量（颜色/几何造型/高光/手掌尺寸比例）"
                  className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs text-white outline-none"
                />
                <textarea
                  rows={2}
                  value={propDesc}
                  onChange={(e) => setPropDesc(e.target.value)}
                  placeholder="结构细节与交互用途描述"
                  className="w-full rounded-lg border border-white/10 bg-black/50 p-2 text-xs text-white outline-none"
                />
                <label className="flex items-center gap-1.5 text-[10px] text-amber-200">
                  <input
                    type="checkbox"
                    checked={propIsRealPhoto}
                    onChange={(e) => setPropIsRealPhoto(e.target.checked)}
                  />
                  <span>商业实拍商品图（特写镜头直出原图，Logo 零畸变）</span>
                </label>
                <label className="flex cursor-pointer items-center justify-center gap-1 rounded-lg border border-emerald-500/35 bg-black/40 py-1.5 text-[10px] text-emerald-200 hover:bg-emerald-500/15">
                  <Upload className="h-3 w-3" />
                  {propUploadUrl ? "✅ 已上传实拍参考图（可替换）" : "上传实拍商品/白底参考图"}
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const url = await uploadRealPropPhoto(f);
                      if (url) {
                        setPropUploadUrl(url);
                        setPropIsRealPhoto(true);
                      }
                      e.target.value = "";
                    }}
                  />
                </label>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCreating(false)}
                    className="rounded-lg px-2.5 py-1 text-[11px] text-slate-400 hover:bg-white/10"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                  >
                    保存道具圣经
                  </button>
                </div>
              </form>
            )}

            {props.length === 0 && !creating && (
              <div className="rounded-xl border border-dashed border-white/15 p-4 text-center text-[11px] text-slate-400">
                暂无道具/商品资产。点击右上角「+ 新建」可添加并上传真实商品白底图，在分镜提示词中用{" "}
                <code className="text-emerald-300">$道具名</code> 跨镜头像素锁定！
              </div>
            )}

            {props.map((prop) => (
              <div
                key={prop.id}
                className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: prop.accentColor }}
                    />
                    <span className="font-mono text-xs font-bold text-emerald-300">
                      ${prop.alias}
                    </span>
                    {prop.isRealProductPhoto && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200">
                        实拍Logo锁
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteProp(prop.id)}
                    className="text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {prop.referenceImages?.[0] && (
                  <div
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      openImageLightbox({
                        src: prop.referenceImages[0],
                        title: `道具母版图 · $${prop.alias}`,
                        subtitle: prop.materialSpec,
                      });
                    }}
                    title="双击弹窗完整预览原图"
                    className="group relative cursor-zoom-in overflow-hidden rounded-lg border border-white/10 bg-black/40"
                  >
                    <img
                      src={prop.referenceImages[0]}
                      alt={prop.alias}
                      className="h-28 w-full object-contain p-1 transition group-hover:brightness-110"
                    />
                  </div>
                )}

                <div className="space-y-1 text-[11px] text-slate-300">
                  <div>
                    <span className="text-slate-500">材质：</span>
                    {prop.materialSpec}
                  </div>
                </div>

                <label className="flex w-full cursor-pointer items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] py-1.5 text-[10px] text-slate-300 hover:bg-emerald-500/10">
                  <Upload className="h-3 w-3 text-emerald-400" /> 上传真实商品/道具母版图
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const url = await uploadRealPropPhoto(f);
                      if (url) {
                        upsertProp({
                          ...prop,
                          referenceImages: [url, ...prop.referenceImages.filter((u) => u !== url)],
                          isRealProductPhoto: true,
                        });
                      }
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            ))}
          </>
        ) : (
          <div className="space-y-3">
            <DirectorStyleSelector
              value={worldContext?.directorStyleId ?? null}
              onChange={(id) => applyDirectorStyle(id)}
              compact
              title="大师导演风格定向（全剧生效）"
            />
            <div className="rounded-xl border border-fuchsia-500/25 bg-fuchsia-500/5 p-3 text-[11px] leading-relaxed text-fuchsia-200/90">
              <div className="mb-1 flex items-center gap-1.5 font-bold text-fuchsia-200">
                <Globe2 className="h-3.5 w-3.5" /> 全剧环境与视听语境圣经
              </div>
              修改任意维度会自动注入全剧所有 T2I/I2V 提示词编译与 SHA-256
              缓存摘要，确保跨集画风、色温与情绪统一。
            </div>
            {WORLD_CONTEXT_FIELDS.map((field) => (
              <div key={field.key} className="space-y-1">
                <label className="block text-[10px] font-semibold text-slate-300">
                  {field.label}
                </label>
                <textarea
                  rows={2}
                  value={worldContext?.[field.key] ?? ""}
                  onChange={(e) =>
                    updateWorldContext({ [field.key]: e.target.value })
                  }
                  placeholder={field.placeholder}
                  className="w-full rounded-lg border border-white/10 bg-black/45 px-2.5 py-1.5 text-[11px] leading-relaxed text-white placeholder-slate-500 outline-none focus:border-fuchsia-400"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
