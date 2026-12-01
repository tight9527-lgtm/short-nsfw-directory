"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  useReactFlow,
  type Edge,
} from "@xyflow/react";
import {
  Activity,
  Check,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Copy,
  FileText,
  Film,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Loader2,
  Maximize2,
  Mic,
  Plus,
  Search,
  ShieldCheck,
  Terminal,
  Trash2,
  UserCheck,
  Volume2,
  Wand2,
  X,
} from "lucide-react";
import { WORKFLOW_NODE_TYPES } from "./nodes/AllNodes";
import { LiveCursorsOverlay } from "./LiveCursorsOverlay";
import { PORT_COLORS, useStudioStore } from "@/store/useStudioStore";
import type { NodeType } from "@/types/workflow";
import type { SystemTelemetrySnapshot } from "@/lib/monitor/systemTelemetry";

const NODE_CATALOG: Array<{
  type: NodeType;
  label: string;
  color: string;
  icon: React.ReactNode;
}> = [
  { type: "script", label: "剧本大纲", color: "#A855F7", icon: <FileText className="h-3.5 w-3.5" /> },
  { type: "character", label: "角色圣经", color: "#F59E0B", icon: <UserCheck className="h-3.5 w-3.5" /> },
  { type: "iterator", label: "分镜扇出", color: "#3B82F6", icon: <Layers className="h-3.5 w-3.5" /> },
  { type: "t2i", label: "关键帧 T2I", color: "#10B981", icon: <ImageIcon className="h-3.5 w-3.5" /> },
  { type: "tts", label: "情绪配音", color: "#06B6D4", icon: <Mic className="h-3.5 w-3.5" /> },
  { type: "i2v", label: "视频 I2V", color: "#F43F5E", icon: <Film className="h-3.5 w-3.5" /> },
  { type: "lipsync", label: "对口型", color: "#8B5CF6", icon: <Volume2 className="h-3.5 w-3.5" /> },
  { type: "upscale", label: "超分补帧", color: "#6366F1", icon: <Wand2 className="h-3.5 w-3.5" /> },
  { type: "qc", label: "VLM 质检", color: "#22C55E", icon: <ShieldCheck className="h-3.5 w-3.5" /> },
  { type: "timeline", label: "时间线", color: "#EC4899", icon: <Clapperboard className="h-3.5 w-3.5" /> },
];

export function WorkflowCanvas() {
  const { screenToFlowPosition, fitView } = useReactFlow();

  const nodes = useStudioStore((s) => s.nodes);
  const edges = useStudioStore((s) => s.edges);
  const selectedNodeId = useStudioStore((s) => s.selectedNodeId);
  const onNodesChange = useStudioStore((s) => s.onNodesChange);
  const onEdgesChange = useStudioStore((s) => s.onEdgesChange);
  const onConnect = useStudioStore((s) => s.onConnect);
  const selectNode = useStudioStore((s) => s.selectNode);
  const addNode = useStudioStore((s) => s.addNode);
  const deleteNode = useStudioStore((s) => s.deleteNode);
  const autoLayout = useStudioStore((s) => s.autoLayout);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const runWorkflow = useStudioStore((s) => s.runWorkflow);
  const runLogs = useStudioStore((s) => s.runLogs);
  const logsOpen = useStudioStore((s) => s.logsDrawerOpen);
  const setLogsOpen = useStudioStore((s) => s.setLogsDrawerOpen);
  const clearRunLogs = useStudioStore((s) => s.clearRunLogs);
  const openNodeLogs = useStudioStore((s) => s.openNodeLogs);
  const setMonitorModalOpen = useStudioStore((s) => s.setMonitorModalOpen);
  const setJobsDrawerOpen = useStudioStore((s) => s.setJobsDrawerOpen);
  const setHarnessModalOpen = useStudioStore((s) => s.setHarnessModalOpen);
  const isRunning = useStudioStore((s) => s.isRunning);
  const activeJobId = useStudioStore((s) => s.activeJobId);
  const activeJobRecord = useStudioStore((s) => s.activeJobRecord);
  const activeProduction = useStudioStore((s) => s.activeProduction);
  const isProducingNovel = useStudioStore((s) => s.isProducingNovel);
  const activeHarnessRun = useStudioStore((s) => s.activeHarnessRun);
  const cancelActiveProduction = useStudioStore((s) => s.cancelActiveProduction);
  const runtimeSettings = useStudioStore((s) => s.runtimeSettings);
  const showToast = useStudioStore((s) => s.showToast);
  const broadcastCursor = useStudioStore((s) => s.broadcastCursor);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [telemetry, setTelemetry] = useState<SystemTelemetrySnapshot | null>(null);

  // Gentle 5s live hardware + ComfyUI telemetry poll for the canvas status pill
  useEffect(() => {
    let active = true;
    const comfyUrl = runtimeSettings.comfyui.serverUrl || "http://127.0.0.1:8188";
    const comfyEnabled = runtimeSettings.comfyui.enabled;
    const poll = async () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      try {
        const res = await fetch(
          `/api/monitor/system?comfyUrl=${encodeURIComponent(comfyUrl)}&comfyEnabled=${String(comfyEnabled)}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = (await res.json()) as SystemTelemetrySnapshot;
        if (active) setTelemetry(data);
      } catch {
        // ignore transient errors
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [runtimeSettings.comfyui.serverUrl, runtimeSettings.comfyui.enabled]);
  const [logLevelFilter, setLogLevelFilter] = useState<
    "all" | "error" | "warn" | "cache" | "debug"
  >("all");
  const [onlySelectedNode, setOnlySelectedNode] = useState(false);
  const [logQuery, setLogQuery] = useState("");
  const [expandedLogIds, setExpandedLogIds] = useState<Record<string, boolean>>({});
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    flowPos: { x: number; y: number };
  } | null>(null);

  const errorLogCount = useMemo(
    () => runLogs.filter((l) => l.level === "error").length,
    [runLogs]
  );

  const filteredLogs = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    return runLogs.filter((log) => {
      if (onlySelectedNode && selectedNodeId && log.nodeId !== selectedNodeId) {
        return false;
      }
      if (logLevelFilter === "error" && log.level !== "error") return false;
      if (logLevelFilter === "warn" && log.level !== "warn" && log.level !== "error") {
        return false;
      }
      if (logLevelFilter === "cache" && log.level !== "cache") return false;
      if (logLevelFilter === "debug" && log.level !== "debug") return false;
      if (q) {
        const hay = `${log.nodeId ?? ""} ${log.nodeLabel ?? ""} ${log.stage ?? ""} ${log.text} ${log.detail ? JSON.stringify(log.detail) : ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [runLogs, logLevelFilter, onlySelectedNode, selectedNodeId, logQuery]);

  const handleCopyFilteredLogs = async () => {
    const payload = filteredLogs.map((l) => ({
      time: l.time,
      level: l.level,
      stage: l.stage,
      nodeId: l.nodeId,
      nodeLabel: l.nodeLabel,
      text: l.text,
      detail: l.detail,
    }));
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedLogs(true);
      showToast("success", `已复制 ${payload.length} 条排障日志（JSON）`);
      setTimeout(() => setCopiedLogs(false), 1800);
    } catch {
      showToast("error", "剪贴板复制失败");
    }
  };

  // Global studio hotkeys (Ctrl+Z, Ctrl+Y, Ctrl+Enter, Delete)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (isEditing) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        if (isEditing) return;
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        void runWorkflow("all", undefined, false);
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        !isEditing &&
        selectedNodeId
      ) {
        e.preventDefault();
        deleteNode(selectedNodeId);
      } else if (e.key === "Escape") {
        setContextMenu(null);
        setPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo, runWorkflow, deleteNode, selectedNodeId]);

  const styledEdges: Edge[] = useMemo(
    () =>
      edges.map((e) => {
        const color = e.data?.portType
          ? PORT_COLORS[e.data.portType]
          : "#64748B";
        return {
          ...e,
          type: "smoothstep",
          style: {
            stroke: color,
            strokeWidth: e.animated ? 3 : 2.2,
            opacity: e.animated ? 1 : 0.78,
          },
        };
      }),
    [edges]
  );

  return (
    <div
      className="relative h-full w-full bg-[#090a0f]"
      onPointerMove={(e) => {
        const flowPos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
        broadcastCursor({
          x: Math.round(flowPos.x),
          y: Math.round(flowPos.y),
        });
      }}
      onPointerLeave={() => broadcastCursor(null)}
    >
      <ReactFlow
        nodes={nodes}
        edges={styledEdges}
        nodeTypes={WORKFLOW_NODE_TYPES}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeClick={(_, node) => {
          selectNode(node.id);
          setContextMenu(null);
        }}
        onPaneClick={() => {
          selectNode(null);
          setPaletteOpen(false);
          setContextMenu(null);
        }}
        onPaneContextMenu={(event) => {
          event.preventDefault();
          const flowPos = screenToFlowPosition({
            x: event.clientX,
            y: event.clientY,
          });
          setContextMenu({
            x: event.clientX,
            y: event.clientY,
            flowPos,
          });
        }}
        onlyRenderVisibleElements
        fitView
        fitViewOptions={{ padding: 0.18 }}
        minZoom={0.18}
        maxZoom={1.8}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={22}
          size={1.2}
          color="#262b3d"
        />
        <Controls position="bottom-left" />
        <MiniMap
          position="bottom-right"
          pannable
          zoomable
          nodeColor={(n) => {
            const colors: Record<string, string> = {
              script: "#A855F7",
              character: "#F59E0B",
              iterator: "#3B82F6",
              t2i: "#10B981",
              tts: "#06B6D4",
              i2v: "#F43F5E",
              lipsync: "#8B5CF6",
              upscale: "#6366F1",
              qc: "#22C55E",
              timeline: "#EC4899",
            };
            return colors[n.type ?? ""] ?? "#64748B";
          }}
        />

        {/* Floating Add Node Palette */}
        <Panel position="top-left" className="m-3">
          <div className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen((v) => !v)}
              className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#11131a]/95 px-3 py-2 text-xs font-semibold text-slate-100 shadow-xl backdrop-blur hover:border-violet-400/60"
            >
              <Plus className="h-4 w-4 text-violet-400" /> 添加节点
            </button>
            <span className="hidden rounded-lg border border-white/8 bg-[#11131a]/80 px-2.5 py-1.5 text-[10px] text-slate-500 xl:inline">
              右键画布快捷建节点 · Ctrl+Enter 运行 · Ctrl+Z 撤销
            </span>
          </div>
          {paletteOpen && (
            <div className="mt-2 grid w-64 grid-cols-2 gap-1.5 rounded-xl border border-white/15 bg-[#11131a]/98 p-2 shadow-2xl backdrop-blur">
              {NODE_CATALOG.map((item) => (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => {
                    addNode(item.type);
                    setPaletteOpen(false);
                  }}
                  className="flex items-center gap-2 rounded-lg border border-white/5 bg-white/[0.03] px-2.5 py-2 text-left text-[11px] font-medium text-slate-200 hover:border-white/20 hover:bg-white/[0.08]"
                >
                  <span style={{ color: item.color }}>{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          )}
        </Panel>

        {/* Persistent Live Background Task Monitor Banner (survives refresh & project switch) */}
        {(isRunning ||
          isProducingNovel ||
          activeProduction?.status === "running" ||
          activeJobRecord?.status === "running" ||
          activeHarnessRun) && (
          <Panel position="top-center" className="m-3">
            <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-violet-400/40 bg-[#131624]/95 px-3.5 py-2 text-[11px] text-slate-100 shadow-2xl backdrop-blur">
              {(isRunning ||
                isProducingNovel ||
                activeProduction?.status === "running" ||
                activeJobRecord?.status === "running") && (
                <>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-violet-200">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />
                    {isProducingNovel || activeProduction?.status === "running"
                      ? `一键成片中 (${activeProduction?.progress ?? 10}%)`
                      : "后台任务运行中"}
                  </span>
                  <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200">
                    {activeProduction?.status === "running"
                      ? activeProduction.productionId
                      : activeJobId ?? activeJobRecord?.jobId ?? "running"}
                  </span>
                  <span className="max-w-[320px] truncate text-[10px] text-slate-300">
                    {activeProduction?.status === "running"
                      ? activeProduction.stageMessage
                      : activeJobRecord?.activeNodeLabel
                        ? `当前：${activeJobRecord.activeNodeLabel}`
                        : "正在调度执行…"}
                    {!activeProduction && activeJobRecord?.stepInfo
                      ? ` (${activeJobRecord.stepInfo})`
                      : ""}
                    {!activeProduction &&
                    typeof activeJobRecord?.completedNodes === "number" &&
                    activeJobRecord.totalNodes
                      ? ` · ${activeJobRecord.completedNodes}/${activeJobRecord.totalNodes} 节点`
                      : ""}
                  </span>
                  <span className="hidden rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[9px] text-emerald-300 lg:inline">
                    刷新/重进项目自动续接
                  </span>
                  <button
                    type="button"
                    onClick={() => setLogsOpen(true)}
                    className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-white/20"
                  >
                    运行日志
                  </button>
                  <button
                    type="button"
                    onClick={() => setJobsDrawerOpen(true)}
                    className="rounded bg-sky-500/20 px-2 py-0.5 text-[10px] text-sky-200 hover:bg-sky-500/35"
                  >
                    任务监控
                  </button>
                  <button
                    type="button"
                    onClick={() => void cancelActiveProduction()}
                    className="rounded bg-rose-600/90 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-500"
                  >
                    中断任务
                  </button>
                </>
              )}

              {activeHarnessRun && (
                <div className="flex items-center gap-2 border-l border-white/15 pl-2.5">
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      activeHarnessRun.status === "waiting_gate" ||
                      activeHarnessRun.status === "paused_budget"
                        ? "text-amber-300"
                        : "text-emerald-300"
                    }`}
                  >
                    <Loader2
                      className={`h-3 w-3 ${
                        activeHarnessRun.status === "running" ? "animate-spin" : ""
                      }`}
                    />
                    {activeHarnessRun.status === "waiting_gate"
                      ? "Harness 等待门禁审批"
                      : activeHarnessRun.status === "paused_budget"
                        ? "Harness 触发预算暂停"
                        : "Harness 自治运行中"}
                  </span>
                  <span className="font-mono text-[10px] text-slate-300">
                    {activeHarnessRun.deliverables.length}/{activeHarnessRun.episodeIds.length} 集
                  </span>
                  <button
                    type="button"
                    onClick={() => setHarnessModalOpen(true)}
                    className="rounded bg-amber-500/25 px-2 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/40"
                  >
                    查看 / 审批
                  </button>
                </div>
              )}
            </div>
          </Panel>
        )}

        {/* Port Legend & Run Log Toggle */}
        <Panel position="top-right" className="m-3 flex flex-col items-end gap-2">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#11131a]/90 px-3 py-1.5 text-[10px] text-slate-300 backdrop-blur">
            <span className="flex items-center gap-1">
              <i className="h-2 w-2 rounded-full bg-[#A855F7]" /> 文本
            </span>
            <span className="flex items-center gap-1">
              <i className="h-2 w-2 rounded-full bg-[#F59E0B]" /> 角色
            </span>
            <span className="flex items-center gap-1">
              <i className="h-2 w-2 rounded-full bg-[#3B82F6]" /> 数组
            </span>
            <span className="flex items-center gap-1">
              <i className="h-2 w-2 rounded-full bg-[#10B981]" /> 图像
            </span>
            <span className="flex items-center gap-1">
              <i className="h-2 w-2 rounded-full bg-[#06B6D4]" /> 音频
            </span>
            <span className="flex items-center gap-1">
              <i className="h-2 w-2 rounded-full bg-[#F43F5E]" /> 视频
            </span>
            <button
              type="button"
              onClick={() => setMonitorModalOpen(true)}
              title="点击打开 ComfyUI 服务与 GPU / CPU / 内存实时监控面板"
              className="ml-1 inline-flex items-center gap-1.5 rounded bg-white/8 px-2 py-0.5 font-mono text-[10px] text-slate-200 transition hover:bg-cyan-500/20 hover:text-cyan-200"
            >
              <Activity className="h-3 w-3 text-cyan-400" />
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  telemetry?.comfyui.status === "online"
                    ? "bg-emerald-400"
                    : "bg-rose-400"
                }`}
              />
              <span>
                Comfy{" "}
                {telemetry?.comfyui.status === "online" ? "在线" : "离线"}
              </span>
              {telemetry && (
                <>
                  <span className="text-slate-500">|</span>
                  <span className="text-sky-300">
                    CPU {Math.round(telemetry.host.cpu.usagePercent)}%
                  </span>
                  <span className="text-emerald-300">
                    RAM {Math.round(telemetry.host.memory.usedPercent)}%
                  </span>
                  {telemetry.host.gpus[0] && (
                    <span className="text-fuchsia-300">
                      GPU{" "}
                      {telemetry.host.gpus[0].utilizationPercent !== null
                        ? `${Math.round(telemetry.host.gpus[0].utilizationPercent)}%`
                        : `${Math.round(telemetry.host.gpus[0].vramUsedPercent)}%显存`}
                    </span>
                  )}
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setLogsOpen(!logsOpen)}
              className={`ml-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition ${
                errorLogCount > 0
                  ? "bg-rose-500/25 font-semibold text-rose-200 hover:bg-rose-500/35"
                  : logsOpen
                    ? "bg-cyan-500/25 font-semibold text-cyan-200"
                    : "bg-white/10 text-slate-200 hover:bg-white/20"
              }`}
            >
              <Terminal className="h-3 w-3" /> 日志 ({runLogs.length}
              {errorLogCount > 0 ? ` · ${errorLogCount} 错` : ""})
            </button>
          </div>

          {logsOpen && (
            <div className="flex max-h-[380px] w-[540px] max-w-[90vw] flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0b0d14]/96 shadow-2xl backdrop-blur">
              {/* Console Header */}
              <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
                <div className="flex items-center gap-2">
                  <Terminal className="h-3.5 w-3.5 text-cyan-400" />
                  <span className="text-[11px] font-bold text-white">
                    节点运行日志与排障控制台
                  </span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9px] text-slate-300">
                    {filteredLogs.length}/{runLogs.length}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyFilteredLogs()}
                    title="复制当前筛选日志 JSON 便于排查"
                    className="inline-flex items-center gap-1 rounded bg-white/8 px-2 py-1 text-[10px] text-slate-200 hover:bg-white/15"
                  >
                    {copiedLogs ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    复制
                  </button>
                  <button
                    type="button"
                    onClick={() => clearRunLogs()}
                    title="清空日志"
                    className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-rose-300"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogsOpen(false)}
                    className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Filters & Search */}
              <div className="flex flex-wrap items-center gap-1.5 border-b border-white/8 bg-white/[0.02] px-3 py-1.5">
                {(
                  [
                    { id: "all", label: "全部" },
                    { id: "error", label: `错误 (${errorLogCount})` },
                    { id: "warn", label: "警告+" },
                    { id: "cache", label: "缓存" },
                    { id: "debug", label: "编译详情" },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setLogLevelFilter(f.id)}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                      logLevelFilter === f.id
                        ? f.id === "error"
                          ? "bg-rose-500/30 text-rose-200"
                          : "bg-violet-500/30 text-violet-100"
                        : "bg-white/5 text-slate-400 hover:text-white"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
                {selectedNodeId && (
                  <button
                    type="button"
                    onClick={() => setOnlySelectedNode((v) => !v)}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                      onlySelectedNode
                        ? "bg-cyan-500/30 text-cyan-200"
                        : "bg-white/5 text-slate-400 hover:text-white"
                    }`}
                  >
                    仅看当前节点
                  </button>
                )}
                <div className="relative ml-auto min-w-[130px] flex-1">
                  <Search className="pointer-events-none absolute top-1.5 left-2 h-3 w-3 text-slate-500" />
                  <input
                    value={logQuery}
                    onChange={(e) => setLogQuery(e.target.value)}
                    placeholder="过滤节点/阶段/关键字…"
                    className="w-full rounded-md border border-white/10 bg-black/50 py-0.5 pr-2 pl-6 text-[10px] text-white placeholder-slate-500 outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              {/* Log Stream */}
              <div className="flex-1 space-y-1 overflow-y-auto p-2.5 font-mono text-[10px]">
                {filteredLogs.length === 0 ? (
                  <div className="py-6 text-center font-sans text-[11px] text-slate-500">
                    {runLogs.length === 0
                      ? "点击「运行全图」或任意节点的「单跑」即可实时采集逐节点依赖输入、圣经编译、引擎参数与报错堆栈日志"
                      : "当前筛选条件下无匹配日志"}
                  </div>
                ) : (
                  filteredLogs.map((log) => {
                    const hasDetail =
                      log.detail && Object.keys(log.detail).length > 0;
                    const isExp = Boolean(expandedLogIds[log.id]);
                    return (
                      <div
                        key={log.id}
                        className={`rounded-lg border px-2 py-1.5 ${
                          log.level === "error"
                            ? "border-rose-500/35 bg-rose-500/10 text-rose-200"
                            : log.level === "warn"
                              ? "border-amber-500/30 bg-amber-500/8 text-amber-200"
                              : log.level === "cache"
                                ? "border-emerald-500/25 bg-emerald-500/8 text-emerald-200"
                                : log.level === "success"
                                  ? "border-sky-500/20 bg-sky-500/6 text-sky-200"
                                  : "border-white/6 bg-white/[0.02] text-slate-300"
                        }`}
                      >
                        <div className="flex items-start gap-1.5 leading-relaxed">
                          {hasDetail ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedLogIds((prev) => ({
                                  ...prev,
                                  [log.id]: !prev[log.id],
                                }))
                              }
                              className="mt-0.5 shrink-0 opacity-75 hover:opacity-100"
                              title="展开/收起结构化排障详情"
                            >
                              {isExp ? (
                                <ChevronDown className="h-3 w-3" />
                              ) : (
                                <ChevronRight className="h-3 w-3" />
                              )}
                            </button>
                          ) : (
                            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-current opacity-50" />
                          )}
                          <span className="shrink-0 text-slate-500">
                            {log.time}
                          </span>
                          {log.stage && (
                            <span className="shrink-0 rounded bg-black/45 px-1 text-[9px] uppercase text-slate-300">
                              {log.stage}
                            </span>
                          )}
                          {log.nodeId && (
                            <button
                              type="button"
                              onClick={() => openNodeLogs(log.nodeId!)}
                              title={`定位节点 ${log.nodeLabel ?? log.nodeId} 并打开专属排障日志`}
                              className="max-w-[125px] shrink-0 truncate rounded bg-violet-500/20 px-1.5 text-[9px] text-violet-200 hover:bg-violet-500/35"
                            >
                              {log.nodeLabel ?? log.nodeId}
                            </button>
                          )}
                          <span className="min-w-0 flex-1 break-words font-sans text-[11px]">
                            {log.text}
                          </span>
                        </div>
                        {hasDetail && isExp && (
                          <pre className="mt-1.5 max-h-40 overflow-auto rounded bg-black/70 p-2 text-[9px] leading-relaxed text-cyan-200">
                            {JSON.stringify(log.detail, null, 2)}
                          </pre>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </Panel>
        <LiveCursorsOverlay />
      </ReactFlow>

      {/* Right-Click Canvas Context Menu */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 w-56 rounded-xl border border-white/15 bg-[#121521]/98 p-2 shadow-2xl backdrop-blur"
        >
          <div className="px-2 py-1 text-[10px] font-semibold text-slate-400">
            在此处添加工作流节点
          </div>
          <div className="grid grid-cols-2 gap-1 py-1">
            {NODE_CATALOG.map((item) => (
              <button
                key={item.type}
                type="button"
                onClick={() => {
                  addNode(item.type, contextMenu.flowPos);
                  setContextMenu(null);
                }}
                className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-white/10"
              >
                <span style={{ color: item.color }}>{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>
          <div className="mt-1 border-t border-white/10 pt-1 space-y-0.5">
            <button
              type="button"
              onClick={() => {
                autoLayout();
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] text-slate-200 hover:bg-white/10"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-violet-400" /> 自动排版 (Dagre)
            </button>
            <button
              type="button"
              onClick={() => {
                void fitView({ padding: 0.18, duration: 300 });
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] text-slate-200 hover:bg-white/10"
            >
              <Maximize2 className="h-3.5 w-3.5 text-cyan-400" /> 适配全图视口
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
