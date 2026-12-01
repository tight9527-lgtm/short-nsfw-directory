"use client";

import React, { useEffect } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { Loader2 } from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";
import { TopToolbar } from "@/components/panels/TopToolbar";
import { WorkflowCanvas } from "@/components/canvas/WorkflowCanvas";
import { StoryboardWallView } from "@/components/canvas/StoryboardWallView";
import { AgentSidebar } from "@/components/panels/AgentSidebar";
import { AssetVaultDrawer } from "@/components/panels/AssetVaultDrawer";
import { InspectorPanel } from "@/components/panels/InspectorPanel";
import { TimelineDrawer } from "@/components/panels/TimelineDrawer";
import { SettingsModal } from "@/components/modals/SettingsModal";
import { ProjectGalleryModal } from "@/components/modals/ProjectGalleryModal";
import { CostDashboardModal } from "@/components/modals/CostDashboardModal";
import { DeployModal } from "@/components/modals/DeployModal";
import { ReviewModeModal } from "@/components/modals/ReviewModeModal";
import { SeasonMatrixModal } from "@/components/modals/SeasonMatrixModal";
import { CommandPaletteModal } from "@/components/modals/CommandPaletteModal";
import { JobsDrawerModal } from "@/components/modals/JobsDrawerModal";
import { HarnessConsoleModal } from "@/components/modals/HarnessConsoleModal";
import { GlobalLibraryModal } from "@/components/modals/GlobalLibraryModal";
import { SystemMonitorModal } from "@/components/modals/SystemMonitorModal";
import { ImageLightboxModal } from "@/components/modals/ImageLightboxModal";

export default function StudioPage() {
  const loadInitialProject = useStudioStore((s) => s.loadInitialProject);
  const projectId = useStudioStore((s) => s.projectId);
  const connectCollabRoom = useStudioStore((s) => s.connectCollabRoom);
  const disconnectCollabRoom = useStudioStore((s) => s.disconnectCollabRoom);
  const isLoadingProject = useStudioStore((s) => s.isLoadingProject);
  const leftTab = useStudioStore((s) => s.leftTab);
  const canvasViewMode = useStudioStore((s) => s.canvasViewMode);
  const toast = useStudioStore((s) => s.toast);
  const closeAllModals = useStudioStore((s) => s.closeAllModals);
  const setCommandPaletteOpen = useStudioStore((s) => s.setCommandPaletteOpen);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const curr = useStudioStore.getState().commandPaletteOpen;
        setCommandPaletteOpen(!curr);
        return;
      }
      if (e.key === "Escape") {
        closeAllModals();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeAllModals, setCommandPaletteOpen]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialId = params.get("project") || undefined;
    void loadInitialProject(false, initialId);
  }, [loadInitialProject]);

  useEffect(() => {
    if (!projectId) return;
    connectCollabRoom(projectId);
    return () => disconnectCollabRoom();
  }, [projectId, connectCollabRoom, disconnectCollabRoom]);

  return (
    <ReactFlowProvider>
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#090a0f] text-slate-100">
        <TopToolbar />

        <div className="relative flex flex-1 overflow-hidden">
          {leftTab === "agent" && <AgentSidebar />}
          {leftTab === "assets" && <AssetVaultDrawer />}

          <main className="relative flex-1 overflow-hidden">
            {isLoadingProject ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-slate-400">
                <Loader2 className="h-7 w-7 animate-spin text-violet-400" />
                <span className="text-xs">正在加载短剧工作流画布…</span>
              </div>
            ) : canvasViewMode === "storyboard" ? (
              <StoryboardWallView />
            ) : (
              <WorkflowCanvas />
            )}

            {/* Global Toast */}
            {toast && (
              <div
                className={`pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl border px-4 py-2 text-xs font-medium shadow-2xl backdrop-blur ${
                  toast.type === "error"
                    ? "border-rose-500/40 bg-rose-950/90 text-rose-100"
                    : toast.type === "success"
                      ? "border-emerald-500/40 bg-emerald-950/90 text-emerald-100"
                      : "border-white/15 bg-slate-900/95 text-slate-100"
                }`}
              >
                {toast.message}
              </div>
            )}
          </main>

          <InspectorPanel />
        </div>

        <TimelineDrawer />
        <SettingsModal />
        <ProjectGalleryModal />
        <CostDashboardModal />
        <DeployModal />
        <ReviewModeModal />
        <SeasonMatrixModal />
        <CommandPaletteModal />
        <JobsDrawerModal />
        <HarnessConsoleModal />
        <GlobalLibraryModal />
        <SystemMonitorModal />
        <ImageLightboxModal />
      </div>
    </ReactFlowProvider>
  );
}
