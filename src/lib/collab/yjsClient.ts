"use client";

import * as Y from "yjs";
import type { WorkflowEdge, WorkflowNode } from "@/types/workflow";
import type { CollaboratorPresence, CollabServerEvent } from "./roomBroker";

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const STUDIO_ROLES = [
  { name: "导演-Alex", color: "#A855F7" },
  { name: "美术-Nova", color: "#F59E0B" },
  { name: "编剧-Kira", color: "#38BDF8" },
  { name: "剪辑-Milo", color: "#10B981" },
  { name: "监制-Vex", color: "#F43F5E" },
];

export function pickCollaboratorIdentity(): {
  clientId: string;
  name: string;
  color: string;
} {
  const idx = Math.floor(Math.random() * STUDIO_ROLES.length);
  const chosen = STUDIO_ROLES[idx];
  const suffix = Math.floor(10 + Math.random() * 89);
  return {
    clientId: `peer_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: `${chosen.name}#${suffix}`,
    color: chosen.color,
  };
}

export interface YjsCollabSession {
  clientId: string;
  name: string;
  color: string;
  pushGraphState: (nodes: WorkflowNode[], edges: WorkflowEdge[]) => void;
  sendAwareness: (
    cursor: { x: number; y: number } | null,
    selectedNodeId: string | null
  ) => void;
  destroy: () => void;
}

/**
 * Genuine Yjs CRDT collaboration client backed by Server-Sent Events (/api/collab/stream)
 * + POST /api/collab/sync + BroadcastChannel for instant multi-tab sync.
 */
export function createYjsCollabSession(params: {
  roomId: string;
  onRemoteGraph: (nodes: WorkflowNode[], edges: WorkflowEdge[]) => void;
  onPeersChange: (peers: CollaboratorPresence[]) => void;
  onConnectedChange: (connected: boolean) => void;
}): YjsCollabSession {
  const identity = pickCollaboratorIdentity();
  const ydoc = new Y.Doc();
  const yNodes = ydoc.getMap<string>("nodes");
  const yEdges = ydoc.getMap<string>("edges");

  let isApplyingRemote = false;
  let awarenessTimer: ReturnType<typeof setTimeout> | null = null;
  let lastAwarenessPayload: {
    cursor: { x: number; y: number } | null;
    selectedNodeId: string | null;
  } | null = null;

  const readGraphFromDoc = (): {
    nodes: WorkflowNode[];
    edges: WorkflowEdge[];
  } => {
    const nodes: WorkflowNode[] = [];
    const edges: WorkflowEdge[] = [];
    yNodes.forEach((jsonStr) => {
      try {
        nodes.push(JSON.parse(jsonStr) as WorkflowNode);
      } catch {
        // ignore corrupt
      }
    });
    yEdges.forEach((jsonStr) => {
      try {
        edges.push(JSON.parse(jsonStr) as WorkflowEdge);
      } catch {
        // ignore corrupt
      }
    });
    return { nodes, edges };
  };

  // Optional same-origin BroadcastChannel for <5ms multi-tab mirror
  const bc =
    typeof BroadcastChannel !== "undefined"
      ? new BroadcastChannel(`dramaflow_collab_${params.roomId}`)
      : null;

  const applyRemoteUpdate = (updateBase64: string) => {
    try {
      isApplyingRemote = true;
      Y.applyUpdate(ydoc, base64ToUint8(updateBase64), "remote");
      const { nodes, edges } = readGraphFromDoc();
      if (nodes.length > 0) {
        params.onRemoteGraph(nodes, edges);
      }
    } finally {
      isApplyingRemote = false;
    }
  };

  if (bc) {
    bc.onmessage = (ev: MessageEvent) => {
      const msg = ev.data as { senderId?: string; updateBase64?: string };
      if (msg.senderId && msg.senderId !== identity.clientId && msg.updateBase64) {
        applyRemoteUpdate(msg.updateBase64);
      }
    };
  }

  ydoc.on("update", (update: Uint8Array, origin: unknown) => {
    if (origin === "remote" || isApplyingRemote) return;
    const updateBase64 = uint8ToBase64(update);
    const fullStateBase64 = uint8ToBase64(Y.encodeStateAsUpdate(ydoc));

    if (bc) {
      bc.postMessage({ senderId: identity.clientId, updateBase64 });
    }

    void fetch("/api/collab/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "update",
        roomId: params.roomId,
        senderId: identity.clientId,
        updateBase64,
        fullStateBase64,
      }),
    }).catch(() => {});
  });

  const streamUrl = `/api/collab/stream?roomId=${encodeURIComponent(params.roomId)}&clientId=${encodeURIComponent(identity.clientId)}&name=${encodeURIComponent(identity.name)}&color=${encodeURIComponent(identity.color)}`;
  const es = new EventSource(streamUrl);

  es.onopen = () => params.onConnectedChange(true);
  es.onerror = () => params.onConnectedChange(false);

  es.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data) as CollabServerEvent;
      if (msg.type === "collab:init") {
        params.onConnectedChange(true);
        params.onPeersChange(msg.peers);
        if (msg.stateBase64) {
          applyRemoteUpdate(msg.stateBase64);
        }
      } else if (msg.type === "collab:update") {
        if (msg.senderId !== identity.clientId) {
          applyRemoteUpdate(msg.updateBase64);
        }
      } else if (msg.type === "collab:presence") {
        params.onPeersChange(msg.peers);
      }
    } catch {
      // ignore ping or malformed frame
    }
  };

  const pushGraphState = (nodes: WorkflowNode[], edges: WorkflowEdge[]) => {
    if (isApplyingRemote) return;
    ydoc.transact(() => {
      const nextNodeIds = new Set(nodes.map((n) => n.id));
      const nextEdgeIds = new Set(edges.map((e) => e.id));

      Array.from(yNodes.keys()).forEach((k) => {
        if (!nextNodeIds.has(k)) yNodes.delete(k);
      });
      Array.from(yEdges.keys()).forEach((k) => {
        if (!nextEdgeIds.has(k)) yEdges.delete(k);
      });

      for (const n of nodes) {
        const serialized = JSON.stringify(n);
        if (yNodes.get(n.id) !== serialized) {
          yNodes.set(n.id, serialized);
        }
      }
      for (const e of edges) {
        const serialized = JSON.stringify(e);
        if (yEdges.get(e.id) !== serialized) {
          yEdges.set(e.id, serialized);
        }
      }
    }, "local");
  };

  const flushAwareness = () => {
    if (!lastAwarenessPayload) return;
    const payload = lastAwarenessPayload;
    lastAwarenessPayload = null;
    void fetch("/api/collab/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "awareness",
        roomId: params.roomId,
        clientId: identity.clientId,
        name: identity.name,
        color: identity.color,
        cursor: payload.cursor,
        selectedNodeId: payload.selectedNodeId,
      }),
    }).catch(() => {});
  };

  const sendAwareness = (
    cursor: { x: number; y: number } | null,
    selectedNodeId: string | null
  ) => {
    lastAwarenessPayload = { cursor, selectedNodeId };
    if (!awarenessTimer) {
      awarenessTimer = setTimeout(() => {
        awarenessTimer = null;
        flushAwareness();
      }, 90);
    }
  };

  return {
    clientId: identity.clientId,
    name: identity.name,
    color: identity.color,
    pushGraphState,
    sendAwareness,
    destroy: () => {
      if (awarenessTimer) clearTimeout(awarenessTimer);
      es.close();
      bc?.close();
      ydoc.destroy();
    },
  };
}
