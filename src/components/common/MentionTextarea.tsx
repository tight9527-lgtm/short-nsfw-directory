"use client";

import React, { useMemo, useRef, useState } from "react";
import type { CharacterAsset, PropAsset, SceneAsset } from "@/types/workflow";
import { useStudioStore } from "@/store/useStudioStore";

interface MentionTextareaProps {
  value: string;
  onChange: (next: string) => void;
  assets: CharacterAsset[];
  scenes?: SceneAsset[];
  props?: PropAsset[];
  rows?: number;
  placeholder?: string;
  className?: string;
}

type MentionItem =
  | { kind: "char"; id: string; alias: string; sub: string; badge: string; color: string }
  | { kind: "scene"; id: string; alias: string; sub: string; badge: string; color: string }
  | { kind: "prop"; id: string; alias: string; sub: string; badge: string; color: string };

/**
 * Tri-bible smart prompt textarea:
 * Type `@` for Character, `#` for Scene, or `$` for Prop/Product autocomplete.
 */
export function MentionTextarea({
  value,
  onChange,
  assets,
  scenes = [],
  props: propsList,
  rows = 4,
  placeholder,
  className = "",
}: MentionTextareaProps) {
  const storeProps = useStudioStore((s) => s.props);
  const props = propsList ?? storeProps;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [mentionRange, setMentionRange] = useState<{
    trigger: "@" | "#" | "$";
    start: number;
    end: number;
    query: string;
  } | null>(null);
  const [highlightIdx, setHighlightIdx] = useState(0);

  const filtered: MentionItem[] = useMemo(() => {
    if (!mentionRange) return [];
    const q = mentionRange.query.toLowerCase();
    if (mentionRange.trigger === "@") {
      return assets
        .filter(
          (a) =>
            a.alias.toLowerCase().includes(q) ||
            a.name.toLowerCase().includes(q) ||
            a.role.toLowerCase().includes(q)
        )
        .map((a) => ({
          kind: "char" as const,
          id: a.id,
          alias: a.alias,
          sub: a.role,
          badge: a.loraName.slice(0, 14),
          color: a.accentColor,
        }));
    }
    if (mentionRange.trigger === "$") {
      return props
        .filter(
          (p) =>
            p.alias.toLowerCase().includes(q) ||
            p.name.toLowerCase().includes(q) ||
            p.materialSpec.toLowerCase().includes(q)
        )
        .map((p) => ({
          kind: "prop" as const,
          id: p.id,
          alias: p.alias,
          sub: p.materialSpec.slice(0, 22),
          badge: p.isRealProductPhoto ? "实拍商品锁" : "道具锁",
          color: p.accentColor,
        }));
    }
    return scenes
      .filter(
        (s) =>
          s.alias.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.environment.toLowerCase().includes(q)
      )
      .map((s) => ({
        kind: "scene" as const,
        id: s.id,
        alias: s.alias,
        sub: s.lighting.slice(0, 18),
        badge: "场景锁定",
        color: s.accentColor,
      }));
  }, [assets, scenes, props, mentionRange]);

  const detectMention = (text: string, caret: number) => {
    const before = text.slice(0, caret);
    const match = before.match(/([@#$])([\p{L}\p{N}_-]*)$/u);
    if (match && match.index !== undefined) {
      setMentionRange({
        trigger: match[1] as "@" | "#" | "$",
        start: match.index,
        end: caret,
        query: match[2] ?? "",
      });
      setHighlightIdx(0);
    } else {
      setMentionRange(null);
    }
  };

  const applyMention = (item: MentionItem) => {
    if (!mentionRange) return;
    const prefix = value.slice(0, mentionRange.start);
    const suffix = value.slice(mentionRange.end);
    const inserted = `${mentionRange.trigger}${item.alias} `;
    const next = `${prefix}${inserted}${suffix}`;
    onChange(next);
    setMentionRange(null);

    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        const pos = prefix.length + inserted.length;
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  };

  return (
    <div className="relative">
      <textarea
        ref={textareaRef}
        rows={rows}
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          const next = e.target.value;
          onChange(next);
          detectMention(next, e.target.selectionStart ?? next.length);
        }}
        onClick={(e) =>
          detectMention(
            e.currentTarget.value,
            e.currentTarget.selectionStart ?? value.length
          )
        }
        onKeyDown={(e) => {
          if (!mentionRange || filtered.length === 0) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setHighlightIdx((i) => (i + 1) % filtered.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlightIdx((i) => (i - 1 + filtered.length) % filtered.length);
          } else if (e.key === "Enter" || e.key === "Tab") {
            e.preventDefault();
            const chosen = filtered[highlightIdx] ?? filtered[0];
            if (chosen) applyMention(chosen);
          } else if (e.key === "Escape") {
            e.preventDefault();
            setMentionRange(null);
          }
        }}
        onBlur={() => {
          setTimeout(() => setMentionRange(null), 160);
        }}
        className={`w-full rounded-lg border border-white/12 bg-black/40 p-2 text-xs leading-relaxed text-white outline-none focus:border-violet-500 ${className}`}
      />

      {mentionRange && filtered.length > 0 && (
        <div
          className={`absolute left-0 top-full z-40 mt-1 w-full overflow-hidden rounded-xl border bg-[#121521] shadow-2xl ${
            mentionRange.trigger === "#"
              ? "border-cyan-500/40"
              : mentionRange.trigger === "$"
                ? "border-emerald-500/40"
                : "border-amber-500/35"
          }`}
        >
          <div
            className={`border-b border-white/8 px-2.5 py-1 text-[10px] font-semibold ${
              mentionRange.trigger === "#"
                ? "bg-cyan-500/10 text-cyan-300"
                : mentionRange.trigger === "$"
                  ? "bg-emerald-500/10 text-emerald-300"
                  : "bg-amber-500/10 text-amber-300"
            }`}
          >
            {mentionRange.trigger === "#"
              ? "选择 #场景圣经（↑↓ 选择，Enter 插入）"
              : mentionRange.trigger === "$"
                ? "选择 $道具/产品圣经（↑↓ 选择，Enter 插入）"
                : "选择 @角色圣经（↑↓ 选择，Enter 插入）"}
          </div>
          {filtered.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                applyMention(item);
              }}
              className={`flex w-full items-center justify-between px-2.5 py-2 text-left text-[11px] transition ${
                idx === highlightIdx
                  ? "bg-violet-600/30 text-white"
                  : "text-slate-300 hover:bg-white/[0.06]"
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: item.color }}
                />
                <span
                  className={`font-mono font-bold ${
                    item.kind === "scene"
                      ? "text-cyan-300"
                      : item.kind === "prop"
                        ? "text-emerald-300"
                        : "text-amber-300"
                  }`}
                >
                  {item.kind === "scene" ? "#" : item.kind === "prop" ? "$" : "@"}
                  {item.alias}
                </span>
                <span className="truncate text-[10px] text-slate-400">
                  {item.sub}
                </span>
              </div>
              <span className="ml-2 shrink-0 font-mono text-[9px] text-slate-500">
                {item.badge}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
