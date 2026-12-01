"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Camera,
  Cpu,
  Download,
  Library,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
  Wand2,
  X,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import type {
  GlobalAssetLibrary,
  GlobalCameraPreset,
  GlobalLibraryKind,
  GlobalLoraAsset,
} from "@/types/library";
import type { ShotSpec } from "@/types/workflow";

const CATEGORY_LABELS: Record<string, string> = {
  hook: "黄金钩子",
  dialogue: "张力对手戏",
  action: "高燃动作",
  atmosphere: "定场氛围",
  cliffhanger: "结尾悬念",
  character: "角色锁脸",
  style: "风格质感",
  motion: "运动加速",
  lighting: "光影氛围",
};

export function GlobalLibraryModal() {
  const open = useStudioStore((s) => s.libraryModalOpen);
  const initialTab = useStudioStore((s) => s.libraryInitialTab);
  const setOpen = useStudioStore((s) => s.setLibraryModalOpen);
  const library = useStudioStore((s) => s.globalLibrary);
  const fetchGlobalLibrary = useStudioStore((s) => s.fetchGlobalLibrary);
  const importGlobalCharacterToProject = useStudioStore(
    (s) => s.importGlobalCharacterToProject
  );
  const applyGlobalLoraToSelectedNode = useStudioStore(
    (s) => s.applyGlobalLoraToSelectedNode
  );
  const applyGlobalCameraPresetToSelectedNode = useStudioStore(
    (s) => s.applyGlobalCameraPresetToSelectedNode
  );
  const showToast = useStudioStore((s) => s.showToast);

  const [tab, setTab] = useState<GlobalLibraryKind>(initialTab);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  // Character form
  const [charAlias, setCharAlias] = useState("");
  const [charRole, setCharRole] = useState("");
  const [charAppearance, setCharAppearance] = useState("");
  const [charOutfit, setCharOutfit] = useState("");
  const [charLora, setCharLora] = useState("");
  const [charTags, setCharTags] = useState("");

  // LoRA form
  const [loraName, setLoraName] = useState("");
  const [loraFile, setLoraFile] = useState("");
  const [loraBase, setLoraBase] =
    useState<GlobalLoraAsset["baseModel"]>("flux-dev");
  const [loraCat, setLoraCat] =
    useState<GlobalLoraAsset["category"]>("style");
  const [loraStrength, setLoraStrength] = useState(0.8);
  const [loraTrigger, setLoraTrigger] = useState("");
  const [loraDesc, setLoraDesc] = useState("");

  // Camera Preset form
  const [camName, setCamName] = useState("");
  const [camCat, setCamCat] =
    useState<GlobalCameraPreset["category"]>("hook");
  const [camShotSize, setCamShotSize] = useState<ShotSpec["shotSize"]>("特写");
  const [camMove, setCamMove] = useState<ShotSpec["cameraMove"]>("推镜");
  const [camDuration, setCamDuration] = useState(4.0);
  const [camPrompt, setCamPrompt] = useState("");
  const [camLight, setCamLight] = useState("");
  const [camLightning, setCamLightning] = useState(true);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      void fetchGlobalLibrary();
    }
  }, [open, initialTab, fetchGlobalLibrary]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (arr: Array<string | undefined>) =>
      !q || arr.some((s) => (s || "").toLowerCase().includes(q));
    return {
      characters: (library?.characters ?? []).filter((c) =>
        match([c.name, c.alias, c.role, c.appearance, c.loraName, ...c.tags])
      ),
      loras: (library?.loras ?? []).filter((l) =>
        match([l.name, l.fileName, l.baseModel, l.triggerWords, l.description, ...l.tags])
      ),
      cameraPresets: (library?.cameraPresets ?? []).filter((p) =>
        match([p.name, p.category, p.shotSize, p.cameraMove, p.promptTemplate, ...p.tags])
      ),
    };
  }, [library, query]);

  if (!open) return null;

  const postLibrary = async (payload: Record<string, unknown>, okMsg: string) => {
    const res = await fetch("/api/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as {
      library?: GlobalAssetLibrary;
      error?: string;
    };
    if (!res.ok || !data.library) {
      showToast("error", data.error ?? "操作失败");
      return false;
    }
    useStudioStore.setState({ globalLibrary: data.library });
    showToast("success", okMsg);
    return true;
  };

  const handleCreateCharacter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!charAlias.trim()) return;
    const clean = charAlias.replace(/^@/, "").trim();
    const ok = await postLibrary(
      {
        action: "upsert_character",
        character: {
          name: clean,
          alias: clean,
          role: charRole.trim() || "跨剧通用主角",
          appearance: charAppearance.trim() || "电影级东方虚拟人像，精致立体五官",
          outfit: charOutfit.trim() || "现代高质感暗黑风衣",
          styleTags: "cinematic lighting, consistent face, 8k",
          loraName: charLora.trim() || `${clean}_v1.safetensors`,
          voiceId: "cosy_default_01",
          accentColor: "#F59E0B",
          referenceImages: [],
          tags: charTags
            .split(/[,，\s]+/)
            .map((s) => s.trim())
            .filter(Boolean),
          sourceProjectName: "全局新建",
        },
      },
      `已新增全局角色卡 @${clean}`
    );
    if (ok) {
      setCharAlias("");
      setCharRole("");
      setCharAppearance("");
      setCharOutfit("");
      setCharLora("");
      setCharTags("");
      setCreating(false);
    }
  };

  const handleCreateLora = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loraName.trim() || !loraFile.trim()) return;
    const ok = await postLibrary(
      {
        action: "upsert_lora",
        lora: {
          name: loraName.trim(),
          fileName: loraFile.trim(),
          baseModel: loraBase,
          category: loraCat,
          recommendedStrength: loraStrength,
          triggerWords: loraTrigger.trim() || "cinematic quality",
          description: loraDesc.trim() || "跨项目共享微短剧 LoRA 权重",
          tags: [loraBase, CATEGORY_LABELS[loraCat] ?? loraCat],
        },
      },
      `已入库全局 LoRA「${loraName.trim()}」`
    );
    if (ok) {
      setLoraName("");
      setLoraFile("");
      setLoraTrigger("");
      setLoraDesc("");
      setCreating(false);
    }
  };

  const handleCreateCamera = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!camName.trim() || !camPrompt.trim()) return;
    const ok = await postLibrary(
      {
        action: "upsert_camera",
        cameraPreset: {
          name: camName.trim(),
          category: camCat,
          shotSize: camShotSize,
          cameraMove: camMove,
          durationSec: camDuration,
          promptTemplate: camPrompt.trim(),
          lightingHint: camLight.trim() || "电影高反差轮廓逆光",
          useLightningLora: camLightning,
          tags: [camShotSize, camMove, CATEGORY_LABELS[camCat] ?? camCat],
        },
      },
      `已入库爆款运镜配方「${camName.trim()}」`
    );
    if (ok) {
      setCamName("");
      setCamPrompt("");
      setCamLight("");
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-amber-500/25 bg-[#101219] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-amber-500/30 to-fuchsia-500/30 text-amber-300">
              <Library className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                跨项目全局资产与配方库（@角色卡 · LoRA 权重 · 爆款运镜）
              </h2>
              <p className="text-[11px] text-slate-400">
                一次打磨、全剧复用：在任意短剧项目中一键导入虚拟角色卡、挂载 LoRA 权重或套用经过验证的爆款运镜配方
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs + Search + Add */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.02] px-5 py-2.5">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => {
                setTab("characters");
                setCreating(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === "characters"
                  ? "bg-amber-500 text-slate-950"
                  : "text-slate-400 hover:bg-white/8 hover:text-white"
              }`}
            >
              <Users className="h-3.5 w-3.5" /> @全局角色卡 ({library?.characters.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("loras");
                setCreating(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === "loras"
                  ? "bg-cyan-500 text-slate-950"
                  : "text-slate-400 hover:bg-white/8 hover:text-white"
              }`}
            >
              <Cpu className="h-3.5 w-3.5" /> LoRA 权重库 ({library?.loras.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("cameraPresets");
                setCreating(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === "cameraPresets"
                  ? "bg-fuchsia-500 text-white"
                  : "text-slate-400 hover:bg-white/8 hover:text-white"
              }`}
            >
              <Camera className="h-3.5 w-3.5" /> 爆款运镜配方 ({library?.cameraPresets.length ?? 0})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="检索名称 / 标签 / 模型…"
                className="w-48 rounded-lg border border-white/12 bg-black/50 py-1.5 pl-8 pr-2.5 text-xs text-white outline-none focus:border-amber-400"
              />
            </div>
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
            >
              <Plus className="h-3.5 w-3.5" /> 新增入库
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Inline Create Forms */}
          {creating && tab === "characters" && (
            <form
              onSubmit={handleCreateCharacter}
              className="space-y-2.5 rounded-xl border border-amber-500/35 bg-amber-500/5 p-4"
            >
              <div className="text-xs font-bold text-amber-200">
                新增跨项目虚拟角色卡
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  value={charAlias}
                  onChange={(e) => setCharAlias(e.target.value)}
                  placeholder="角色别名（如：白薇）"
                  required
                  className="rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  value={charRole}
                  onChange={(e) => setCharRole(e.target.value)}
                  placeholder="角色定位（如：反派女总裁）"
                  className="rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  value={charLora}
                  onChange={(e) => setCharLora(e.target.value)}
                  placeholder="绑定 LoRA（如 baiwei_v1.safetensors）"
                  className="rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  value={charAppearance}
                  onChange={(e) => setCharAppearance(e.target.value)}
                  placeholder="外貌锁定词"
                  className="rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  value={charOutfit}
                  onChange={(e) => setCharOutfit(e.target.value)}
                  placeholder="服装锁定词"
                  className="rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <input
                  value={charTags}
                  onChange={(e) => setCharTags(e.target.value)}
                  placeholder="标签（逗号分隔，如：都市,御姐,悬疑）"
                  className="flex-1 rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950"
                >
                  保存至全局库
                </button>
              </div>
            </form>
          )}

          {creating && tab === "loras" && (
            <form
              onSubmit={handleCreateLora}
              className="space-y-2.5 rounded-xl border border-cyan-500/35 bg-cyan-500/5 p-4"
            >
              <div className="text-xs font-bold text-cyan-200">
                入库全局 LoRA 权重资产
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  value={loraName}
                  onChange={(e) => setLoraName(e.target.value)}
                  placeholder="展示名称（如：赛博雨夜光影）"
                  required
                  className="rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  value={loraFile}
                  onChange={(e) => setLoraFile(e.target.value)}
                  placeholder="文件名（如 cyber_rain.safetensors）"
                  required
                  className="rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 font-mono text-xs text-white"
                />
                <input
                  type="number"
                  step={0.05}
                  min={0.1}
                  max={1.5}
                  value={loraStrength}
                  onChange={(e) => setLoraStrength(Number(e.target.value) || 0.8)}
                  placeholder="推荐强度"
                  className="rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <select
                  value={loraBase}
                  onChange={(e) =>
                    setLoraBase(e.target.value as GlobalLoraAsset["baseModel"])
                  }
                  className="rounded-lg border border-white/12 bg-black/70 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="flux-dev">Flux.1 Dev</option>
                  <option value="wan22-14b">Wan 2.2 14B</option>
                  <option value="sdxl-illustrious">SDXL Illustrious</option>
                  <option value="ltx-2">LTX-2</option>
                </select>
                <select
                  value={loraCat}
                  onChange={(e) =>
                    setLoraCat(e.target.value as GlobalLoraAsset["category"])
                  }
                  className="rounded-lg border border-white/12 bg-black/70 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="style">风格质感</option>
                  <option value="character">角色锁脸</option>
                  <option value="motion">运动加速</option>
                  <option value="lighting">光影氛围</option>
                </select>
                <input
                  value={loraTrigger}
                  onChange={(e) => setLoraTrigger(e.target.value)}
                  placeholder="触发词（Trigger Words）"
                  className="rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  value={loraDesc}
                  onChange={(e) => setLoraDesc(e.target.value)}
                  placeholder="用途说明"
                  className="flex-1 rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-cyan-500 px-4 py-1.5 text-xs font-bold text-slate-950"
                >
                  保存 LoRA
                </button>
              </div>
            </form>
          )}

          {creating && tab === "cameraPresets" && (
            <form
              onSubmit={handleCreateCamera}
              className="space-y-2.5 rounded-xl border border-fuchsia-500/35 bg-fuchsia-500/5 p-4"
            >
              <div className="text-xs font-bold text-fuchsia-200">
                入库爆款短剧运镜配方
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                <input
                  value={camName}
                  onChange={(e) => setCamName(e.target.value)}
                  placeholder="配方名称（如：霸总出场仰拍推镜）"
                  required
                  className="sm:col-span-2 rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                />
                <select
                  value={camCat}
                  onChange={(e) =>
                    setCamCat(e.target.value as GlobalCameraPreset["category"])
                  }
                  className="rounded-lg border border-white/12 bg-black/70 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="hook">黄金钩子</option>
                  <option value="dialogue">张力对手戏</option>
                  <option value="action">高燃动作</option>
                  <option value="atmosphere">定场氛围</option>
                  <option value="cliffhanger">结尾悬念</option>
                </select>
                <input
                  type="number"
                  step={0.2}
                  min={2}
                  max={10}
                  value={camDuration}
                  onChange={(e) => setCamDuration(Number(e.target.value) || 4)}
                  className="rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <select
                  value={camShotSize}
                  onChange={(e) =>
                    setCamShotSize(e.target.value as ShotSpec["shotSize"])
                  }
                  className="rounded-lg border border-white/12 bg-black/70 px-2.5 py-1.5 text-xs text-white"
                >
                  {["特写", "近景", "中景", "全景", "航拍"].map((s) => (
                    <option key={s} value={s}>
                      景别：{s}
                    </option>
                  ))}
                </select>
                <select
                  value={camMove}
                  onChange={(e) =>
                    setCamMove(e.target.value as ShotSpec["cameraMove"])
                  }
                  className="rounded-lg border border-white/12 bg-black/70 px-2.5 py-1.5 text-xs text-white"
                >
                  {["推镜", "拉镜", "左摇", "右摇", "环绕", "固定"].map((m) => (
                    <option key={m} value={m}>
                      运镜：{m}
                    </option>
                  ))}
                </select>
                <input
                  value={camLight}
                  onChange={(e) => setCamLight(e.target.value)}
                  placeholder="光影提示词"
                  className="rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <textarea
                rows={2}
                value={camPrompt}
                onChange={(e) => setCamPrompt(e.target.value)}
                placeholder="运镜与构图提示词模板…"
                required
                className="w-full rounded-lg border border-white/12 bg-black/50 p-2.5 text-xs text-white"
              />
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-[11px] text-slate-300">
                  <input
                    type="checkbox"
                    checked={camLightning}
                    onChange={(e) => setCamLightning(e.target.checked)}
                  />
                  默认开启 4步 Lightning 加速
                </label>
                <button
                  type="submit"
                  className="rounded-lg bg-fuchsia-600 px-4 py-1.5 text-xs font-bold text-white"
                >
                  保存运镜配方
                </button>
              </div>
            </form>
          )}

          {/* Grid Views */}
          {tab === "characters" && (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
              {filtered.characters.map((card) => (
                <div
                  key={card.id}
                  className="flex flex-col justify-between rounded-xl border border-white/10 bg-white/[0.03] p-4 hover:border-amber-400/45"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: card.accentColor }}
                        />
                        <span className="font-mono text-xs font-bold text-amber-300">
                          @{card.alias}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] text-slate-400">
                          复用 {card.usageCount} 次
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void postLibrary(
                              { action: "delete_item", kind: "characters", id: card.id },
                              `已删除全局角色 @${card.alias}`
                            )
                          }
                          className="text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-[11px] font-semibold text-white">
                      {card.role}
                    </div>
                    <div className="space-y-1 text-[11px] text-slate-300">
                      <div className="line-clamp-2">
                        <span className="text-slate-500">外貌：</span>
                        {card.appearance}
                      </div>
                      <div className="line-clamp-1">
                        <span className="text-slate-500">服装：</span>
                        {card.outfit}
                      </div>
                      <div className="truncate font-mono text-[10px] text-cyan-300/90">
                        LoRA: {card.loraName}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1 pt-1">
                      {card.tags.map((t) => (
                        <span
                          key={t}
                          className="rounded bg-black/50 px-1.5 py-0.5 text-[10px] text-slate-300"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void importGlobalCharacterToProject(card)}
                    className="mt-3.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500/20 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500 hover:text-slate-950"
                  >
                    <Download className="h-3.5 w-3.5" /> 导入当前项目与画布
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === "loras" && (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {filtered.loras.map((lora) => (
                <div
                  key={lora.id}
                  className="flex flex-col justify-between rounded-xl border border-white/10 bg-white/[0.03] p-4 hover:border-cyan-400/45"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-cyan-200">
                          {lora.baseModel}
                        </span>
                        <span className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-slate-300">
                          {CATEGORY_LABELS[lora.category] ?? lora.category}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] text-slate-400">
                          强度 {lora.recommendedStrength} · 复用 {lora.usageCount} 次
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void postLibrary(
                              { action: "delete_item", kind: "loras", id: lora.id },
                              `已删除 LoRA「${lora.name}」`
                            )
                          }
                          className="text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-xs font-bold text-white">{lora.name}</div>
                    <div className="font-mono text-[10px] text-cyan-300">
                      {lora.fileName}
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-400">
                      {lora.description}
                    </p>
                    <div className="rounded bg-black/40 px-2 py-1 font-mono text-[10px] text-slate-300">
                      Trigger: {lora.triggerWords}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void applyGlobalLoraToSelectedNode(lora)}
                    className="mt-3.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-500/20 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500 hover:text-slate-950"
                  >
                    <Wand2 className="h-3.5 w-3.5" /> 一键挂载到当前/匹配节点
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === "cameraPresets" && (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {filtered.cameraPresets.map((preset) => (
                <div
                  key={preset.id}
                  className="flex flex-col justify-between rounded-xl border border-white/10 bg-white/[0.03] p-4 hover:border-fuchsia-400/45"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-fuchsia-500/20 px-1.5 py-0.5 text-[10px] font-bold text-fuchsia-200">
                          {CATEGORY_LABELS[preset.category] ?? preset.category}
                        </span>
                        <span className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-slate-200">
                          {preset.shotSize} · {preset.cameraMove} · {preset.durationSec}s
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] text-slate-400">
                          复用 {preset.usageCount} 次
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void postLibrary(
                              {
                                action: "delete_item",
                                kind: "cameraPresets",
                                id: preset.id,
                              },
                              `已删除运镜配方「${preset.name}」`
                            )
                          }
                          className="text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-xs font-bold text-white">
                      {preset.name}
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-300">
                      {preset.promptTemplate}
                    </p>
                    <div className="text-[10px] text-amber-200/80">
                      光影指导：{preset.lightingHint}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void applyGlobalCameraPresetToSelectedNode(preset)
                    }
                    className="mt-3.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-fuchsia-500/20 py-2 text-xs font-semibold text-fuchsia-200 hover:bg-fuchsia-600 hover:text-white"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> 一键套用到当前分镜节点
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
