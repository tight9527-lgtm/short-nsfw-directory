import { NextRequest } from "next/server";
import { joinCollabRoom, type CollabServerEvent } from "@/lib/collab/roomBroker";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const roomId = req.nextUrl.searchParams.get("roomId") || "proj_neon_contract";
  const clientId =
    req.nextUrl.searchParams.get("clientId") ||
    `u_${Math.random().toString(36).slice(2, 8)}`;
  const name = req.nextUrl.searchParams.get("name") || "协作者";
  const color = req.nextUrl.searchParams.get("color") || "#A855F7";

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (ev: CollabServerEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
        } catch {
          // stream closed
        }
      };

      cleanup = joinCollabRoom({ roomId, clientId, name, color, send });

      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: ping\n\n`));
        } catch {
          if (heartbeat) clearInterval(heartbeat);
        }
      }, 15_000);
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat);
      if (cleanup) cleanup();
    },
  });

  req.signal.addEventListener("abort", () => {
    if (heartbeat) clearInterval(heartbeat);
    if (cleanup) cleanup();
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
