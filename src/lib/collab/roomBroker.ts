export interface CollaboratorPresence {
  clientId: string;
  name: string;
  color: string;
  cursor: { x: number; y: number } | null;
  selectedNodeId: string | null;
  lastSeenAt: number;
}

export type CollabServerEvent =
  | {
      type: "collab:init";
      roomId: string;
      /** Base64-encoded full Y.Doc state vector update if room already has state */
      stateBase64: string | null;
      peers: CollaboratorPresence[];
    }
  | {
      type: "collab:update";
      senderId: string;
      updateBase64: string;
    }
  | {
      type: "collab:presence";
      peers: CollaboratorPresence[];
    };

interface RoomClient {
  clientId: string;
  send: (event: CollabServerEvent) => void;
}

interface CollabRoom {
  roomId: string;
  /** Latest merged Yjs binary updates stored as base64 snapshots */
  latestStateBase64: string | null;
  peers: Map<string, CollaboratorPresence>;
  clients: Map<string, RoomClient>;
}

const globalForCollab = globalThis as unknown as {
  __dramaflowCollabRooms?: Map<string, CollabRoom>;
};

const rooms: Map<string, CollabRoom> =
  globalForCollab.__dramaflowCollabRooms ?? new Map<string, CollabRoom>();
globalForCollab.__dramaflowCollabRooms = rooms;

const PEER_TTL_MS = 25_000;

function getOrCreateRoom(roomId: string): CollabRoom {
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      roomId,
      latestStateBase64: null,
      peers: new Map(),
      clients: new Map(),
    };
    rooms.set(roomId, room);
  }
  return room;
}

function pruneStalePeers(room: CollabRoom): void {
  const now = Date.now();
  for (const [id, peer] of room.peers.entries()) {
    if (now - peer.lastSeenAt > PEER_TTL_MS && !room.clients.has(id)) {
      room.peers.delete(id);
    }
  }
}

export function broadcastPresence(roomId: string): void {
  const room = getOrCreateRoom(roomId);
  pruneStalePeers(room);
  const peers = Array.from(room.peers.values());
  const event: CollabServerEvent = { type: "collab:presence", peers };
  for (const client of room.clients.values()) {
    client.send(event);
  }
}

export function joinCollabRoom(params: {
  roomId: string;
  clientId: string;
  name: string;
  color: string;
  send: (event: CollabServerEvent) => void;
}): () => void {
  const room = getOrCreateRoom(params.roomId);
  pruneStalePeers(room);

  room.clients.set(params.clientId, {
    clientId: params.clientId,
    send: params.send,
  });
  room.peers.set(params.clientId, {
    clientId: params.clientId,
    name: params.name,
    color: params.color,
    cursor: null,
    selectedNodeId: null,
    lastSeenAt: Date.now(),
  });

  // Send initial room state & peer roster to joining client
  params.send({
    type: "collab:init",
    roomId: params.roomId,
    stateBase64: room.latestStateBase64,
    peers: Array.from(room.peers.values()),
  });

  // Notify everyone else
  broadcastPresence(params.roomId);

  return () => {
    room.clients.delete(params.clientId);
    room.peers.delete(params.clientId);
    broadcastPresence(params.roomId);
  };
}

export function publishYjsUpdate(params: {
  roomId: string;
  senderId: string;
  updateBase64: string;
  fullStateBase64?: string;
}): void {
  const room = getOrCreateRoom(params.roomId);
  if (params.fullStateBase64) {
    room.latestStateBase64 = params.fullStateBase64;
  } else if (!room.latestStateBase64) {
    room.latestStateBase64 = params.updateBase64;
  }

  const peer = room.peers.get(params.senderId);
  if (peer) peer.lastSeenAt = Date.now();

  const event: CollabServerEvent = {
    type: "collab:update",
    senderId: params.senderId,
    updateBase64: params.updateBase64,
  };
  for (const [cid, client] of room.clients.entries()) {
    if (cid !== params.senderId) {
      client.send(event);
    }
  }
}

export function updatePeerAwareness(params: {
  roomId: string;
  clientId: string;
  name: string;
  color: string;
  cursor: { x: number; y: number } | null;
  selectedNodeId: string | null;
}): void {
  const room = getOrCreateRoom(params.roomId);
  room.peers.set(params.clientId, {
    clientId: params.clientId,
    name: params.name,
    color: params.color,
    cursor: params.cursor,
    selectedNodeId: params.selectedNodeId,
    lastSeenAt: Date.now(),
  });
  broadcastPresence(params.roomId);
}

export function getRoomPeerCount(roomId: string): number {
  const room = rooms.get(roomId);
  if (!room) return 0;
  pruneStalePeers(room);
  return room.peers.size;
}
