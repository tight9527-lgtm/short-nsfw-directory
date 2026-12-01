"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  Loader2,
  Lock,
  RotateCw,
  Sparkles,
  Workflow,
  XCircle,
} from "lucide-react";
import type {
  AgentStageTrace,
  ContinuityAuditReport,
  MultiAgentPipelineConfig,
  PipelineAgentId,
} from "@/types/workflow";
import {
  normalizePipelineConfig,
  PIPELINE_AGENT_REGISTRY,
  PIPELINE_PRESETS,
} from "@/lib/agent/pipeline/types";

interface MultiAgentPipelinePanelProps {
  config: MultiAgentPipelineConfig;
  onChange?: (next: MultiAgentPipelineConfig) => void;
  traces?: AgentStageTrace[];
  auditReport?: ContinuityAuditReport;
  compact?: boolean;
  readOnly?: boolean;
  busy?: boolean;
  onRerunFromAgent?: (agentId: PipelineAgentId, directorNote?: string) => void;
  title?: string;
}

export function MultiAgentPipelinePanel({
  config,
  onChange,
  traces,
  auditReport,
  compact = false,
  readOnly = false,
  busy = false,
  onRerunFromAgent,
  title = "多 Agent 剧本精修流水线（可自由组合）",
}: MultiAgentPipelinePanelProps) {
  const [expandedAgentId, setExpandedAgentId] = useState<string | null>(null);
  const [noteByAgent, setNoteByAgent] = useState<Record<string, string>>({});
  const normalized = normalizePipelineConfig(config);
  const enabledSet = new Set(normalized.enabledAgents);
  const traceById = new Map((traces ?? []).map((t) => [t.agentId, t]));

  const toggleAgent = (agentId: PipelineAgentId, required?: boolean) => {
    if (readOnly || !onChange || required) return;
    const next = new Set(normalized.enabledAgents);
    if (next.has(agentId)) {
      next.delete(agentId);
    } else {
      next.add(agentId);
    }
    onChange(
      normalizePipelineConfig({
        preset: "custom",
        enabledAgents: Array.from(next),
        polishDepth: normalized.polishDepth,
      })
    );
  };

  const applyPreset = (presetId: "director_full" | "fast") => {
    if (readOnly || !onChange) return;
    const def = PIPELINE_PRESETS[presetId];
    onChange(
      normalizePipelineConfig({
        preset: def.id,
        enabledAgents: [...def.enabledAgents],
        polishDepth: def.polishDepth,
      })
    );
  };

  return (
    <div className="space-y-2 rounded-xl border border-violet-500/30 bg-violet-500/[0.06] p-2.5">
      {/* Header + Presets */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <Workflow className="h-3.5 w-3.5 shrink-0 text-fuchsia-300" />
          <span className="text-[11px] font-bold text-white">{title}</span>
          <span className="rounded bg-fuchsia-500/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-fuchsia-200">
            {normalized.enabledAgents.length}/{PIPELINE_AGENT_REGISTRY.length} 工种
          </span>
          {auditReport && (
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                auditReport.score >= 85
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-amber-500/20 text-amber-200"
              }`}
            >
              终审 {auditReport.score}/100
            </span>
          )}
        </div>

        {!readOnly && onChange && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => applyPreset("director_full")}
              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                normalized.preset === "director_full"
                  ? "bg-fuchsia-600 text-white"
                  : "bg-white/8 text-slate-300 hover:bg-white/15"
              }`}
            >
              全7工种精修
            </button>
            <button
              type="button"
              onClick={() => applyPreset("fast")}
              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                normalized.preset === "fast"
                  ? "bg-cyan-600 text-white"
                  : "bg-white/8 text-slate-300 hover:bg-white/15"
              }`}
            >
              极速4工种
            </button>
          </div>
        )}
      </div>

      {/* Visual Flow Pills (Composable Chain) */}
      <div className="flex flex-wrap items-center gap-1">
        {PIPELINE_AGENT_REGISTRY.map((agent, idx) => {
          const isOn = enabledSet.has(agent.id);
          const trace = traceById.get(agent.id);
          const isRunning = trace?.status === "running";
          const isDone = trace?.status === "completed";
          const isFailed = trace?.status === "failed";

          return (
            <React.Fragment key={agent.id}>
              <button
                type="button"
                disabled={readOnly && !trace}
                onClick={() => {
                  if (traces && traces.length > 0 && readOnly) {
                    setExpandedAgentId((prev) =>
                      prev === agent.id ? null : agent.id
                    );
                  } else if (!readOnly) {
                    toggleAgent(agent.id, agent.required);
                  }
                }}
                title={`${agent.order}. ${agent.name}（${agent.roleTitle}）\n${agent.description}${agent.required ? "\n（核心必选节点）" : "\n点击可启用/跳过该 Agent"}`}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${
                  isRunning
                    ? "animate-pulse border-fuchsia-400 bg-fuchsia-500/25 text-white"
                    : isDone
                      ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-100"
                      : isFailed
                        ? "border-rose-500/45 bg-rose-500/15 text-rose-200"
                        : isOn
                          ? "border-white/20 bg-white/[0.07] text-slate-100 hover:border-fuchsia-400/60"
                          : "border-white/8 bg-black/30 text-slate-500 line-through hover:border-white/20 hover:text-slate-300"
                }`}
              >
                {isRunning ? (
                  <Loader2 className="h-2.5 w-2.5 animate-spin text-fuchsia-300" />
                ) : isDone ? (
                  <CheckCircle2 className="h-2.5 w-2.5 text-emerald-400" />
                ) : isFailed ? (
                  <XCircle className="h-2.5 w-2.5 text-rose-400" />
                ) : isOn ? (
                  agent.required ? (
                    <Lock className="h-2.5 w-2.5 opacity-60" />
                  ) : (
                    <Check className="h-2.5 w-2.5" style={{ color: agent.accentColor }} />
                  )
                ) : (
                  <CircleDashed className="h-2.5 w-2.5 opacity-50" />
                )}
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: isOn ? agent.accentColor : "#475569" }}
                />
                <span>{agent.shortName}</span>
                {trace?.mode === "live" && (
                  <span className="rounded bg-emerald-500/25 px-1 text-[8px] text-emerald-200">
                    Live
                  </span>
                )}
                {trace?.mode === "fallback" && (
                  <span className="rounded bg-amber-500/25 px-1 text-[8px] text-amber-200">
                    兜底
                  </span>
                )}
              </button>
              {idx < PIPELINE_AGENT_REGISTRY.length - 1 && (
                <ArrowRight className="h-2.5 w-2.5 shrink-0 text-slate-500" />
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Detailed Agent Cards (Non-compact selector descriptions OR Live Traces) */}
      {traces && traces.length > 0 ? (
        <div className="space-y-1 pt-0.5">
          {traces
            .filter((t) => t.status !== "skipped" || !compact)
            .map((t) => {
              const isExp = expandedAgentId === t.agentId;
              const hasHighlights = Boolean(t.highlights && t.highlights.length > 0);
              return (
                <div
                  key={t.agentId}
                  className={`rounded-lg border px-2 py-1.5 text-[10px] ${
                    t.status === "running"
                      ? "border-fuchsia-400/50 bg-fuchsia-500/12 text-fuchsia-100"
                      : t.status === "completed"
                        ? "border-white/10 bg-black/35 text-slate-200"
                        : "border-white/5 bg-black/20 text-slate-500"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      hasHighlights &&
                      setExpandedAgentId((prev) =>
                        prev === t.agentId ? null : t.agentId
                      )
                    }
                    className="flex w-full items-center justify-between gap-2 text-left"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: t.accentColor }}
                      />
                      <span className="shrink-0 font-bold text-white">
                        {t.name}
                      </span>
                      <span className="truncate text-slate-300">
                        {t.summary}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {t.durationMs !== undefined && (
                        <span className="font-mono text-[9px] text-slate-400">
                          {t.durationMs < 1000
                            ? `${t.durationMs}ms`
                            : `${(t.durationMs / 1000).toFixed(1)}s`}
                        </span>
                      )}
                      {hasHighlights &&
                        (isExp ? (
                          <ChevronUp className="h-3 w-3 text-slate-400" />
                        ) : (
                          <ChevronDown className="h-3 w-3 text-slate-400" />
                        ))}
                    </div>
                  </button>
                  {isExp && (hasHighlights || onRerunFromAgent) && (
                    <div className="mt-1.5 space-y-1.5 border-t border-white/10 pt-1.5">
                      {hasHighlights && (
                        <ul className="space-y-0.5 text-[10px] text-slate-300">
                          {t.highlights!.map((hl, i) => (
                            <li key={i} className="flex items-start gap-1">
                              <Sparkles className="mt-0.5 h-2.5 w-2.5 shrink-0 text-fuchsia-300" />
                              <span>{hl}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {onRerunFromAgent && !readOnly && (
                        <div className="flex items-center gap-1 pt-0.5">
                          <input
                            type="text"
                            value={noteByAgent[t.agentId] ?? ""}
                            onChange={(e) =>
                              setNoteByAgent((prev) => ({
                                ...prev,
                                [t.agentId]: e.target.value,
                              }))
                            }
                            placeholder={`给 ${t.name} 提修改意见（可选，如：台词更狠辣/多加特写）`}
                            className="min-w-0 flex-1 rounded-md border border-white/12 bg-black/55 px-2 py-1 text-[10px] text-white placeholder-slate-500 outline-none focus:border-fuchsia-400"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              onRerunFromAgent(t.agentId, noteByAgent[t.agentId])
                            }
                            title="保留上游工种结果，从本工种开始向后续跑"
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-fuchsia-500/40 bg-fuchsia-500/20 px-2 py-1 text-[10px] font-semibold text-fuchsia-100 hover:bg-fuchsia-500/35 disabled:opacity-40"
                          >
                            {busy ? (
                              <Loader2 className="h-2.5 w-2.5 animate-spin" />
                            ) : (
                              <RotateCw className="h-2.5 w-2.5" />
                            )}
                            从此续跑
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      ) : !compact ? (
        <div className="text-[10px] leading-relaxed text-slate-400">
          点击上方任意可选 Agent 胶囊可自由组合流水线；小说/剧本将按顺序经过每个启用的专业工种精细打磨，最终自动建图并合成 MP4。
        </div>
      ) : null}
    </div>
  );
}
