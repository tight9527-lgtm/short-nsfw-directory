import { NextRequest, NextResponse } from "next/server";
import {
  publishYjsUpdate,
  updatePeerAwareness,
} from "@/lib/collab/roomBroker";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as
      | {
          kind: "update";
          roomId: string;
          senderId: string;
          updateBase64: string;
          fullStateBase64?: string;
        }
      | {
          kind: "awareness";
          roomId: string;
          clientId: string;
          name: string;
          color: string;
          cursor: { x: number; y: number } | null;
          selectedNodeId: string | null;
        };

    if (body.kind === "update") {
      publishYjsUpdate({
        roomId: body.roomId,
        senderId: body.senderId,
        updateBase64: body.updateBase64,
        fullStateBase64: body.fullStateBase64,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.kind === "awareness") {
      updatePeerAwareness({
        roomId: body.roomId,
        clientId: body.clientId,
        name: body.name,
        color: body.color,
        cursor: body.cursor,
        selectedNodeId: body.selectedNodeId,
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "未知协同消息类型" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "协同同步失败" },
      { status: 400 }
    );
  }
}
