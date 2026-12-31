import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, getAuthToken } from "@/lib/api";

const AdminLiveChat = () => {
  const [rooms, setRooms] = useState<any[]>([]);
  const [selected, setSelected] = useState<any | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [reply, setReply] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadRooms = async () => {
    const data = await api<any[]>("/api/admin/chat/rooms").catch(() => []);
    setRooms(data);
  };

  useEffect(() => {
    loadRooms();
    const token = getAuthToken();
    if (!token) return;
    let disposed = false;
    let wsConnected = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (disposed || pollTimer) return;
      pollTimer = setInterval(() => {
        if (disposed || wsConnected) return;
        loadRooms();
        if (selected?.id) {
          api<any[]>(`/api/admin/chat/rooms/${selected.id}/messages`)
            .then((msgs) => {
              if (!disposed && Array.isArray(msgs)) setMessages(msgs);
            })
            .catch(() => {});
        }
      }, 4500);
    };

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws/chat?token=${encodeURIComponent(token)}`);
    ws.onopen = () => {
      wsConnected = true;
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data?.type === "message:created") {
          loadRooms();
          if (selected?.id && data.roomId === selected.id && data.message) {
            setMessages((prev) => (prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]));
          }
        } else if (data?.type === "room:updated") {
          loadRooms();
        }
      } catch {
        // ignore
      }
    };
    ws.onerror = () => {
      wsConnected = false;
      startPolling();
    };
    ws.onclose = () => {
      wsConnected = false;
      startPolling();
    };
    const connectTimeout = setTimeout(() => {
      if (!wsConnected) startPolling();
    }, 3500);
    return () => {
      disposed = true;
      clearTimeout(connectTimeout);
      if (pollTimer) clearInterval(pollTimer);
      ws.close();
    };
  }, [selected?.id]);

  const selectRoom = async (room: any) => {
    setSelected(room);
    const msgs = await api<any[]>(`/api/admin/chat/rooms/${room.id}/messages`).catch(() => []);
    setMessages(msgs);
    loadRooms();
  };

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !reply.trim()) return;
    const text = reply.trim();
    setReply("");
    const msg = await api<any>(`/api/admin/chat/rooms/${selected.id}/messages`, {
      method: "POST",
      body: JSON.stringify({ message: text }),
    });
    setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    loadRooms();
  };

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display font-bold text-2xl">Live Chat Inbox</h1>
        <p className="text-sm text-muted-foreground">Respond to storefront visitors in real time via WebSocket.</p>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 h-[560px]">
        <Card className="border-border overflow-y-auto divide-y divide-border">
          {rooms.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">No active conversations yet.</div>
          ) : (
            rooms.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => selectRoom(r)}
                className={`w-full text-left p-4 hover:bg-muted/40 transition-colors ${selected?.id === r.id ? "bg-secondary" : ""}`}
              >
                <div className="flex justify-between items-center gap-2">
                  <span className="font-semibold text-sm truncate">{r.visitor_name}</span>
                  {Number(r.unread_admin) > 0 && (
                    <span className="text-[10px] font-bold bg-primary text-primary-foreground px-1.5 py-0.5 rounded-full tabular-nums">
                      {r.unread_admin}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground truncate mt-1">{r.last_message || "Started chat"}</p>
              </button>
            ))
          )}
        </Card>

        <Card className="lg:col-span-2 border-border flex flex-col overflow-hidden">
          {!selected ? (
            <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground">
              Select a conversation to reply.
            </div>
          ) : (
            <>
              <div className="p-4 border-b border-border flex items-center justify-between">
                <div>
                  <h2 className="font-semibold text-sm">{selected.visitor_name}</h2>
                  <p className="text-xs text-muted-foreground">{selected.visitor_email || "Store visitor"}</p>
                </div>
              </div>
              <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3 bg-muted/20">
                {messages.map((m) => (
                  <div key={m.id} className={`flex ${m.sender_type === "admin" ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[75%] rounded-xl px-3.5 py-2 text-sm ${
                        m.sender_type === "admin"
                          ? "bg-primary text-primary-foreground"
                          : "bg-card border border-border text-foreground"
                      }`}
                    >
                      {m.message}
                    </div>
                  </div>
                ))}
              </div>
              <form onSubmit={sendReply} className="p-3 border-t border-border flex gap-2 bg-card">
                <Input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Type your reply..." className="flex-1" />
                <Button type="submit" size="icon" disabled={!reply.trim()}><Send className="h-4 w-4" /></Button>
              </form>
            </>
          )}
        </Card>
      </div>
    </div>
  );
};

export default AdminLiveChat;
