"use client";

import React from "react";
import { Handle, Position, useStore } from "@xyflow/react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  GitFork,
  Loader2,
  Play,
  SkipForward,
  Terminal,
  Trophy,
  Zap,
} from "lucide-react";
import type { BaseNodeData, NodeType } from "@/types/workflow";
import { NODE_PORT_SPECS, PORT_COLORS } from "@/lib/dag/ports";
import { useStudioStore } from "@/store/useStudioStore";
import { cn } from "@/lib/utils";

interface BaseNodeCardProps {
  id: string;
  nodeType: NodeType;
  data: BaseNodeData;
  selected?: boolean;
  accentColor: string;
  icon: React.ReactNode;
  widthClass?: string;
  canFork?: boolean;
  children: React.ReactNode;
}

const zoomSelector = (s: { transform: [number, number, number] }) => s.transform[2];

export const BaseNodeCard = React.memo(function BaseNodeCard({
  id,
  nodeType,
  data,
  selected,
  accentColor,
  icon,
  widthClass = "w-[300px]",
  canFork = false,
  children,
}: BaseNodeCardProps) {
  const zoom = useStore(zoomSelector);
  const isLod = zoom < 0.38;

  const runWorkflow = useStudioStore((s) => s.runWorkflow);
  const forkBranchNode = useStudioStore((s) => s.forkBranchNode);
  const selectBranchWinner = useStudioStore((s) => s.selectBranchWinner);
  const openNodeLogs = useStudioStore((s) => s.openNodeLogs);
  const isRunning = useStudioStore((s) => s.isRunning);
  const collabPeers = useStudioStore((s) => s.collabPeers);
  const collabClientId = useStudioStore((s) => s.collabClientId);
  const logCount = Array.isArray(data.logs) ? data.logs.length : 0;

  const remoteEditors = collabPeers.filter(
    (p) => p.clientId !== collabClientId && p.selectedNodeId === id
  );

  const portSpec = NODE_PORT_SPECS[nodeType];
  const isNonWinnerBranch = Boolean(data.branchGroupId && data.isWinner === false);

  const statusBadge = () => {
    switch (data.status) {
      case "running":
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/20 px-2 py-0.5 text-[10px] font-semibold text-violet-300">
            <Loader2 className="h-3 w-3 animate-spin" />{" "}
            {data.stepInfo ? data.stepInfo : `${data.progress}%`}
          </span>
        );
      case "queued":
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
            <Clock className="h-3 w-3" /> 排队中
          </span>
        );
      case "cached":
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
            <Zap className="h-3 w-3" /> 缓存复用
          </span>
        );
      case "succeeded":
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
            <CheckCircle2 className="h-3 w-3" /> 已完成
          </span>
        );
      case "dirty":
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
            待重算
          </span>
        );
      case "failed":
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
            <AlertTriangle className="h-3 w-3" /> 失败
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center rounded-full bg-slate-700/60 px-2 py-0.5 text-[10px] text-slate-400">
            就绪
          </span>
        );
    }
  };

  return (
    <div
      className={cn(
        "relative rounded-xl border bg-[#11131a]/95 shadow-2xl backdrop-blur-md transition-all",
        widthClass,
        selected
          ? "border-violet-400/90 ring-2 ring-violet-500/30"
          : "border-white/10 hover:border-white/25",
        isNonWinnerBranch && "opacity-75 border-dashed border-slate-500/40"
      )}
    >
      {/* Remote Collaborator Presence Pill */}
      {remoteEditors.length > 0 && (
        <div className="pointer-events-none absolute -top-6 right-2 flex items-center gap-1">
          {remoteEditors.map((peer) => (
            <span
              key={peer.clientId}
              className="rounded-full px-2 py-0.5 text-[9px] font-bold text-white shadow-lg"
              style={{ backgroundColor: peer.color }}
            >
              {peer.name} 编辑中
            </span>
          ))}
        </div>
      )}

      {/* Top accent line */}
      <div
        className="h-1 w-full rounded-t-xl"
        style={{ backgroundColor: accentColor }}
      />

      {/* Input Handles */}
      {portSpec.inputs.map((port, idx) => {
        const topPct =
          portSpec.inputs.length === 1
            ? 50
            : 28 + (idx * 50) / Math.max(1, portSpec.inputs.length - 1);
        return (
          <Handle
            key={port.id}
            id={port.id}
            type="target"
            position={Position.Left}
            style={{
              top: `${topPct}%`,
              backgroundColor: PORT_COLORS[port.type],
            }}
            title={`输入: ${port.label} (${port.type})`}
          />
        );
      })}

      {/* Output Handles */}
      {portSpec.outputs.map((port, idx) => {
        const topPct =
          portSpec.outputs.length === 1
            ? 50
            : 34 + (idx * 36) / Math.max(1, portSpec.outputs.length - 1);
        return (
          <Handle
            key={port.id}
            id={port.id}
            type="source"
            position={Position.Right}
            style={{
              top: `${topPct}%`,
              backgroundColor: PORT_COLORS[port.type],
            }}
            title={`输出: ${port.label} (${port.type})`}
          />
        );
      })}

      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/8 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <div
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
            style={{ backgroundColor: `${accentColor}22`, color: accentColor }}
          >
            {icon}
          </div>
          <span className="truncate text-xs font-semibold text-slate-100">
            {data.label}
          </span>
          {data.reviewStatus === "approved" && (
            <span className="shrink-0 rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-bold text-emerald-300">
              ✓ 过审
            </span>
          )}
          {data.reviewStatus === "rejected" && (
            <span className="shrink-0 rounded bg-rose-500/25 px-1 py-0.5 text-[9px] font-bold text-rose-300">
              ✕ 待改
            </span>
          )}
        </div>
        <div className="shrink-0">{statusBadge()}</div>
      </div>

      {/* Running Progress Bar */}
      {(data.status === "running" || data.status === "queued") && (
        <div className="h-1 w-full overflow-hidden bg-slate-800">
          <div
            className="h-full bg-gradient-to-r from-violet-500 to-fuchsia-400 transition-all duration-300"
            style={{ width: `${Math.max(10, data.progress)}%` }}
          />
        </div>
      )}

      {/* LOD Simplified Body when zoomed far out */}
      {isLod ? (
        <div className="px-3 py-4 text-center">
          <div className="text-[11px] font-medium text-slate-300 truncate">
            {data.output?.summary ?? "LOD 鸟瞰模式（放大查看细节）"}
          </div>
        </div>
      ) : (
        <div className="space-y-2 p-3">
          {/* Branch Banner */}
          {data.branchGroupId && (
            <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[10px]">
              <span className="flex items-center gap-1 text-slate-300">
                <GitFork className="h-3 w-3 text-violet-400" />
                {data.branchLabel ?? "分支对比"}
              </span>
              {data.isWinner ? (
                <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 font-semibold text-amber-300">
                  <Trophy className="h-2.5 w-2.5" /> Winner
                </span>
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    selectBranchWinner(id);
                  }}
                  className="rounded bg-violet-500/25 px-1.5 py-0.5 font-medium text-violet-200 hover:bg-violet-500/40"
                >
                  设为胜出
                </button>
              )}
            </div>
          )}

          {children}

          {data.error && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openNodeLogs(id);
              }}
              title="点击查看本节点完整排障日志与堆栈信息"
              className="block w-full rounded-lg border border-rose-500/40 bg-rose-500/10 p-2 text-left text-[11px] leading-snug text-rose-200 transition hover:bg-rose-500/20"
            >
              <div>{data.error}</div>
              <div className="mt-1 font-mono text-[9px] text-rose-300/90 underline">
                点击查看完整排障日志 →
              </div>
            </button>
          )}

          {/* Footer Quick Actions */}
          <div className="flex items-center justify-between border-t border-white/8 pt-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={isRunning}
                onClick={(e) => {
                  e.stopPropagation();
                  void runWorkflow("single", id);
                }}
                title="仅运行当前节点"
                className="inline-flex items-center gap-1 rounded-md bg-white/6 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-white/12 disabled:opacity-40"
              >
                <Play className="h-2.5 w-2.5" /> 单跑
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={(e) => {
                  e.stopPropagation();
                  void runWorkflow("upTo", id);
                }}
                title="运行所有上游直至当前节点"
                className="inline-flex items-center gap-1 rounded-md bg-white/6 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-white/12 disabled:opacity-40"
              >
                <SkipForward className="h-2.5 w-2.5" /> 跑至此
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openNodeLogs(id);
                }}
                title="查看本节点运行日志、参数编译详情与错误排查信息"
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-medium transition",
                  data.status === "failed"
                    ? "bg-rose-500/25 text-rose-200 hover:bg-rose-500/35"
                    : "bg-white/6 text-slate-300 hover:bg-white/12"
                )}
              >
                <Terminal className="h-2.5 w-2.5" />
                日志{logCount > 0 ? `(${logCount})` : ""}
              </button>
              {canFork && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    forkBranchNode(id);
                  }}
                  title="非破坏性创建分支对比节点"
                  className="inline-flex items-center gap-1 rounded-md bg-violet-500/15 px-2 py-1 text-[10px] font-medium text-violet-300 hover:bg-violet-500/30"
                >
                  <GitFork className="h-2.5 w-2.5" /> Fork
                </button>
              )}
            </div>
            {data.contentHash && (
              <span
                className="font-mono text-[9px] text-slate-500"
                title={`Content-Addressable SHA-256: ${data.contentHash}`}
              >
                {data.output?.executionMs !== undefined
                  ? data.status === "cached"
                    ? "0ms⚡ "
                    : `${data.output.executionMs}ms · `
                  : ""}
                #{data.contentHash.slice(0, 6)}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
