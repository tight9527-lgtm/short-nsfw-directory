import { create } from "zustand";

export const MAX_ACTIVE_VIDEOS = 4;

interface VideoPoolState {
  /** Ordered from least-recently-used (index 0) to most-recently-used (last) */
  activeIds: string[];
  acquire: (nodeId: string) => void;
  release: (nodeId: string) => void;
  isActive: (nodeId: string) => boolean;
}

/**
 * Global LRU video decoder pool preventing browser OOM when a canvas contains
 * dozens of AI-generated video nodes. Non-active nodes gracefully fall back to static poster images.
 */
export const useVideoPool = create<VideoPoolState>((set, get) => ({
  activeIds: [],
  acquire: (nodeId) =>
    set((state) => {
      const filtered = state.activeIds.filter((id) => id !== nodeId);
      filtered.push(nodeId);
      while (filtered.length > MAX_ACTIVE_VIDEOS) {
        filtered.shift(); // Evict LRU decoder
      }
      return { activeIds: filtered };
    }),
  release: (nodeId) =>
    set((state) => ({
      activeIds: state.activeIds.filter((id) => id !== nodeId),
    })),
  isActive: (nodeId) => get().activeIds.includes(nodeId),
}));
