"use client";

import React, { useMemo, useState } from "react";
import { Check, Clapperboard, Sparkles } from "lucide-react";
import {
  DIRECTOR_CATEGORIES,
  DIRECTOR_STYLE_PRESETS,
  getDirectorPreset,
  type DirectorCategoryId,
} from "@/lib/directors/presets";

interface DirectorStyleSelectorProps {
  value: string | null | undefined;
  onChange: (directorStyleId: string | null) => void;
  compact?: boolean;
  title?: string;
}

export function DirectorStyleSelector({
  value,
  onChange,
  compact = false,
  title = "大师导演风格定向（全品类 23 位大师 · 锁定全剧镜头/光影/色彩/表演美学）",
}: DirectorStyleSelectorProps) {
  const [selectedCategory, setSelectedCategory] = useState<
    DirectorCategoryId | "all"
  >("all");
  const active = getDirectorPreset(value);

  const visibleDirectors = useMemo(
    () =>
      selectedCategory === "all"
        ? DIRECTOR_STYLE_PRESETS
        : DIRECTOR_STYLE_PRESETS.filter((d) => d.category === selectedCategory),
    [selectedCategory]
  );

  return (
    <div className="space-y-2 rounded-xl border border-violet-500/25 bg-violet-500/[0.04] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-violet-200">
          <Clapperboard className="h-3.5 w-3.5 text-fuchsia-400" />
          <span>{title}</span>
        </div>
        {active ? (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="rounded-md border border-white/15 bg-black/40 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-white/10"
          >
            恢复自由风格
          </button>
        ) : (
          <span className="rounded bg-white/8 px-1.5 py-0.5 text-[9px] text-slate-400">
            未指定（默认写实电影）
          </span>
        )}
      </div>

      {/* Category Track Filter Pills */}
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => setSelectedCategory("all")}
          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
            selectedCategory === "all"
              ? "bg-fuchsia-600 text-white"
              : "bg-black/40 text-slate-400 hover:bg-white/10 hover:text-slate-200"
          }`}
        >
          全部 ({DIRECTOR_STYLE_PRESETS.length})
        </button>
        {DIRECTOR_CATEGORIES.map((cat) => {
          const count = DIRECTOR_STYLE_PRESETS.filter(
            (d) => d.category === cat.id
          ).length;
          const isCatActive = selectedCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                isCatActive
                  ? "bg-violet-600 text-white"
                  : "bg-black/40 text-slate-400 hover:bg-white/10 hover:text-slate-200"
              }`}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: cat.accentColor }}
              />
              {cat.label} ({count})
            </button>
          );
        })}
      </div>

      <div
        className={`grid max-h-60 gap-1.5 overflow-y-auto pr-0.5 ${
          compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"
        }`}
      >
        {visibleDirectors.map((d) => {
          const isSelected = value === d.id;
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => onChange(isSelected ? null : d.id)}
              className={`group relative flex flex-col items-start rounded-lg border p-2 text-left transition ${
                isSelected
                  ? "border-fuchsia-400/80 bg-fuchsia-500/15 shadow-sm shadow-fuchsia-500/20"
                  : "border-white/10 bg-black/40 hover:border-white/25 hover:bg-white/[0.05]"
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: d.accentColor }}
                  />
                  <span className="truncate text-[11px] font-bold text-white">
                    {d.name}
                  </span>
                </div>
                {isSelected && (
                  <Check className="h-3 w-3 shrink-0 text-fuchsia-300" />
                )}
              </div>
              <div className="mt-0.5 line-clamp-1 text-[9px] font-medium text-slate-300">
                {d.lane}
              </div>
              {!compact && (
                <div className="mt-0.5 line-clamp-1 text-[9px] text-slate-500">
                  {d.representativeWorks}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {active && (
        <div className="space-y-1 rounded-lg border border-white/10 bg-black/50 p-2.5 text-[10px] leading-relaxed">
          <div className="flex flex-wrap items-center gap-1.5">
            <Sparkles className="h-3 w-3 text-fuchsia-400" />
            <span className="font-bold text-white">
              已定向：{active.name} ({active.englishName})
            </span>
            <span className="rounded bg-fuchsia-500/20 px-1.5 py-0.5 text-[9px] text-fuchsia-200">
              {active.lane}
            </span>
            <span className="text-[9px] text-slate-400">
              {active.representativeWorks}
            </span>
          </div>
          <p className="text-slate-300">{active.signatureSummary}</p>
          <div className="grid grid-cols-1 gap-1 pt-0.5 text-[9px] text-slate-400 sm:grid-cols-2">
            <div>
              <span className="text-cyan-300">镜头语言：</span>
              {active.lensSpec}
            </div>
            <div>
              <span className="text-amber-300">光影色调：</span>
              {active.worldContextTemplate.colorPalette}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
