import type { Server } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { resolveAuthUser, userHasPermission } from "./auth.ts";

interface ClientMeta {
  ws: WebSocket;
  roomId?: string;
  isAdmin: boolean;
}

const clients = new Set<ClientMeta>();

function safeSend(ws: WebSocket, payload: string) {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(payload);
  } catch {
    // Ignore sends to closing sockets
  }
}

export function attachChatWebSocket(server: Server) {
  const wss = new WebSocketServer({ server, path: "/ws/chat" });

  wss.on("error", (err) => {
    console.error("WebSocket server error:", err.message);
  });

  wss.on("connection", async (ws, req) => {
    let roomId: string | undefined;
    let token: string | undefined;
    try {
      const url = new URL(req.url || "/ws/chat", "http://localhost");
      roomId = url.searchParams.get("roomId") || undefined;
      token = url.searchParams.get("token") || undefined;
    } catch {
      // Ignore malformed request URL
    }

    let isAdmin = false;
    if (token) {
      try {
        const user = await resolveAuthUser(token);
        isAdmin = Boolean(user?.isAdmin || userHasPermission(user || undefined, "live_chat.view"));
      } catch {
        isAdmin = false;
      }
    }

    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }

    const meta: ClientMeta = { ws, roomId, isAdmin };
    clients.add(meta);

    ws.on("message", async (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg?.type === "join" && typeof msg.roomId === "string") {
          meta.roomId = msg.roomId;
        } else if (msg?.type === "auth" && typeof msg.token === "string") {
          const user = await resolveAuthUser(msg.token);
          meta.isAdmin = Boolean(user?.isAdmin || userHasPermission(user || undefined, "live_chat.view"));
        }
      } catch {
        // Ignore malformed payloads
      }
    });

    ws.on("close", () => {
      clients.delete(meta);
    });

    ws.on("error", () => {
      clients.delete(meta);
    });

    safeSend(ws, JSON.stringify({ type: "connected", isAdmin }));
  });
}

export function broadcastChatMessage(roomId: string, message: Record<string, unknown>, room?: Record<string, unknown>) {
  const payload = JSON.stringify({ type: "message:created", roomId, message, room });
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (client.isAdmin || client.roomId === roomId) {
      safeSend(client.ws, payload);
    }
  }
}

export function broadcastRoomUpdate(room: Record<string, unknown>) {
  const roomId = String(room.id || "");
  const payload = JSON.stringify({ type: "room:updated", roomId, room });
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (client.isAdmin || client.roomId === roomId) {
      safeSend(client.ws, payload);
    }
  }
}
