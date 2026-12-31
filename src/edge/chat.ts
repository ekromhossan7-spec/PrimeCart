// Cloudflare Workers compatible Live Chat data helpers backed by Turso.
// Designed for stateless HTTP polling or SSE in place of an in-memory ws WebSocketServer.

import { edgeQuery, newId, nowIso, toNum } from "./db.ts";
import type { CloudflareEnv } from "./config.ts";

export interface EdgeChatMessage {
  id: string;
  room_id: string;
  sender_type: "visitor" | "admin";
  sender_name: string;
  message: string;
  created_at: string;
}

export async function getChatRoomMessagesSince(
  env: CloudflareEnv | undefined,
  roomId: string,
  sinceIso?: string
): Promise<EdgeChatMessage[]> {
  const res = sinceIso
    ? await edgeQuery(
        env,
        "SELECT id, room_id, sender_type, sender_name, message, created_at FROM chat_messages WHERE room_id = ? AND created_at > ? ORDER BY created_at ASC LIMIT 200",
        [roomId, sinceIso]
      )
    : await edgeQuery(
        env,
        "SELECT id, room_id, sender_type, sender_name, message, created_at FROM chat_messages WHERE room_id = ? ORDER BY created_at ASC LIMIT 200",
        [roomId]
      );
  return res.rows.map((r) => ({
    id: String(r.id),
    room_id: String(r.room_id),
    sender_type: r.sender_type === "admin" ? "admin" : "visitor",
    sender_name: String(r.sender_name || ""),
    message: String(r.message || ""),
    created_at: String(r.created_at),
  }));
}

export async function appendChatMessageEdge(
  env: CloudflareEnv | undefined,
  params: {
    roomId: string;
    senderType: "visitor" | "admin";
    senderName: string;
    message: string;
  }
): Promise<EdgeChatMessage> {
  const id = newId();
  const createdAt = nowIso();
  const cleanMessage = String(params.message || "").trim().slice(0, 2000);
  const cleanSender = String(params.senderName || (params.senderType === "admin" ? "Support" : "Visitor")).trim().slice(0, 120);

  await edgeQuery(
    env,
    "INSERT INTO chat_messages (id, room_id, sender_type, sender_name, message, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [id, params.roomId, params.senderType, cleanSender, cleanMessage, createdAt]
  );

  if (params.senderType === "visitor") {
    await edgeQuery(
      env,
      "UPDATE chat_rooms SET last_message = ?, last_message_at = ?, unread_admin = COALESCE(unread_admin, 0) + 1, updated_at = ? WHERE id = ?",
      [cleanMessage, createdAt, createdAt, params.roomId]
    );
  } else {
    await edgeQuery(
      env,
      "UPDATE chat_rooms SET last_message = ?, last_message_at = ?, unread_admin = 0, updated_at = ? WHERE id = ?",
      [cleanMessage, createdAt, createdAt, params.roomId]
    );
  }

  return {
    id,
    room_id: params.roomId,
    sender_type: params.senderType,
    sender_name: cleanSender,
    message: cleanMessage,
    created_at: createdAt,
  };
}

export async function listAdminChatRoomsEdge(env: CloudflareEnv | undefined) {
  const res = await edgeQuery(
    env,
    "SELECT * FROM chat_rooms ORDER BY COALESCE(last_message_at, updated_at) DESC LIMIT 100"
  );
  return res.rows.map((r) => ({
    ...r,
    unread_admin: toNum(r.unread_admin, 0),
  }));
}
