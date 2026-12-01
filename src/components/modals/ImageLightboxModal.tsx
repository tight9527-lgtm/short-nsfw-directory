"use client";

import React, { useEffect, useState } from "react";
import {
  Download,
  ExternalLink,
  Maximize2,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";

export function ImageLightboxModal() {
  const lightbox = useStudioStore((s) => s.imageLightbox);
  const close = useStudioStore((s) => s.closeImageLightbox);

  const [zoom, setZoom] = useState<number>(1);
  const [fitMode, setFitMode] = useState<"contain" | "actual">("contain");
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    if (lightbox) {
      setZoom(1);
      setFitMode("contain");
      setDims(null);
    }
  }, [lightbox]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
      } else if (e.key === "+" || e.key === "=") {
        setFitMode("actual");
        setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))));
      } else if (e.key === "-") {
        setZoom((z) => Math.max(0.25, Number((z - 0.25).toFixed(2))));
      } else if (e.key === "0") {
        setFitMode("contain");
        setZoom(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox, close]);

  if (!lightbox) return null;

  const zoomPercent = Math.round(zoom * 100);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lightbox.title ?? "图片完整预览"}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="fixed inset-0 z-[70] flex flex-col bg-black/90 backdrop-blur-md"
    >
      {/* Floating Header Toolbar */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#0d1018]/90 px-4 py-2.5 text-xs">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-bold text-white">
              {lightbox.title || "图片完整预览"}
            </span>
            {dims && (
              <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                {dims.w} × {dims.h}
              </span>
            )}
          </div>
          {lightbox.subtitle && (
            <div className="mt-0.5 truncate text-[10px] text-slate-400">
              {lightbox.subtitle}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setFitMode("contain");
              setZoom(1);
            }}
            title="适应窗口完整展示 (快捷键 0)"
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
              fitMode === "contain" && zoom === 1
                ? "bg-violet-600 text-white"
                : "bg-white/8 text-slate-200 hover:bg-white/15"
            }`}
          >
            <Maximize2 className="h-3.5 w-3.5" /> 完整适配
          </button>
          <button
            type="button"
            onClick={() => {
              setFitMode("actual");
              setZoom((z) => Math.max(0.25, Number((z - 0.25).toFixed(2))));
            }}
            title="缩小 (-)"
            className="rounded-lg bg-white/8 p-1.5 text-slate-200 hover:bg-white/15"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-11 text-center font-mono text-[11px] text-slate-300">
            {fitMode === "contain" && zoom === 1 ? "适配" : `${zoomPercent}%`}
          </span>
          <button
            type="button"
            onClick={() => {
              setFitMode("actual");
              setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))));
            }}
            title="放大 (+)"
            className="rounded-lg bg-white/8 p-1.5 text-slate-200 hover:bg-white/15"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setFitMode("actual");
              setZoom(1);
            }}
            title="1:1 原图尺寸"
            className="inline-flex items-center gap-1 rounded-lg bg-white/8 px-2 py-1 font-mono text-[10px] text-slate-200 hover:bg-white/15"
          >
            <RotateCcw className="h-3 w-3" /> 1:1
          </button>
          <a
            href={lightbox.src}
            download
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/80 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
          >
            <Download className="h-3.5 w-3.5" /> 下载
          </a>
          <a
            href={lightbox.src}
            target="_blank"
            rel="noreferrer"
            title="在新标签页打开原图"
            className="rounded-lg bg-white/8 p-1.5 text-slate-200 hover:bg-white/15"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <button
            type="button"
            onClick={close}
            title="关闭预览 (Esc)"
            className="ml-1 rounded-lg bg-white/10 p-1.5 text-slate-200 hover:bg-rose-500/80 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Full-Image Viewport */}
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
        onWheel={(e) => {
          if (!e.ctrlKey && !e.metaKey) return;
          e.preventDefault();
          setFitMode("actual");
          setZoom((z) =>
            Math.max(
              0.25,
              Math.min(4, Number((z + (e.deltaY < 0 ? 0.15 : -0.15)).toFixed(2)))
            )
          );
        }}
        className="flex flex-1 items-center justify-center overflow-auto p-4"
      >
        <img
          src={lightbox.src}
          alt={lightbox.title || "完整预览图片"}
          onLoad={(e) => {
            const el = e.currentTarget;
            if (el.naturalWidth && el.naturalHeight) {
              setDims({ w: el.naturalWidth, h: el.naturalHeight });
            }
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (fitMode === "contain") {
              setFitMode("actual");
              setZoom(1);
            } else {
              setFitMode("contain");
              setZoom(1);
            }
          }}
          style={
            fitMode === "actual"
              ? {
                  transform: `scale(${zoom})`,
                  transformOrigin: "center center",
                }
              : undefined
          }
          className={
            fitMode === "contain"
              ? "max-h-[85vh] max-w-[94vw] w-auto h-auto cursor-zoom-in rounded-xl border border-white/15 bg-black/50 object-contain shadow-2xl transition-transform"
              : "cursor-zoom-out rounded-xl border border-white/15 bg-black/50 object-contain shadow-2xl transition-transform"
          }
        />
      </div>

      {/* Footer Hint */}
      <div className="shrink-0 border-t border-white/5 bg-[#0d1018]/70 px-4 py-1.5 text-center text-[10px] text-slate-400">
        双击图片可在「完整适配」与「1:1 原图」间切换 · 点击空白处或按 ESC 关闭
      </div>
    </div>
  );
}
