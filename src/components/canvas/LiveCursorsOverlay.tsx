"use client";

import React from "react";
import { useStore } from "@xyflow/react";
import { MousePointer2 } from "lucide-react";
import { useStudioStore } from "@/store/useStudioStore";

const transformSelector = (s: { transform: [number, number, number] }) =>
  s.transform;

/**
 * Figma-style real-time collaborator cursor overlay projected from Yjs Awareness
 * world-space coordinates onto the React Flow viewport.
 */
export function LiveCursorsOverlay() {
  const [tx, ty, zoom] = useStore(transformSelector);
  const peers = useStudioStore((s) => s.collabPeers);
  const selfId = useStudioStore((s) => s.collabClientId);

  const remoteCursors = peers.filter(
    (p) => p.clientId !== selfId && p.cursor !== null
  );

  if (remoteCursors.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
      {remoteCursors.map((peer) => {
        if (!peer.cursor) return null;
        const sx = peer.cursor.x * zoom + tx;
        const sy = peer.cursor.y * zoom + ty;
        return (
          <div
            key={peer.clientId}
            style={{
              transform: `translate3d(${sx}px, ${sy}px, 0)`,
            }}
            className="absolute left-0 top-0 transition-transform duration-75 ease-out"
          >
            <MousePointer2
              className="h-4 w-4 -translate-x-0.5 -translate-y-0.5 drop-shadow-md"
              style={{ color: peer.color, fill: peer.color }}
            />
            <div
              className="ml-3 -mt-1 inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold text-white shadow-lg"
              style={{ backgroundColor: peer.color }}
            >
              {peer.name}
            </div>
          </div>
        );
      })}
    </div>
  );
}
