import { useEffect, useRef, useState } from "react";
import { MessageCircle, X, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";

interface ChatMessage {
  id: string;
  room_id: string;
  sender_type: "visitor" | "admin";
  sender_name: string;
  message: string;
  created_at: string;
}

interface ChatRoom {
  id: string;
  session_id: string;
  visitor_name: string;
}

function getChatSessionId(): string {
  try {
    let id = localStorage.getItem("bgb_chat_session");
    if (!id) {
      id = `chat_${crypto.randomUUID()}`;
      localStorage.setItem("bgb_chat_session", id);
    }
    return id;
  } catch {
    return `chat_${Date.now()}`;
  }
}

const LiveChat = () => {
  const [open, setOpen] = useState(false);
  const [room, setRoom] = useState<ChatRoom | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const sessionId = getChatSessionId();

  useEffect(() => {
    if (!open) return;
    api<{ room: ChatRoom | null; messages: ChatMessage[] }>(`/api/chat/room?session_id=${encodeURIComponent(sessionId)}`)
      .then((res) => {
        if (res.room) setRoom(res.room);
        if (Array.isArray(res.messages)) setMessages(res.messages);
      })
      .catch(() => {});
  }, [open, sessionId]);

  useEffect(() => {
    if (!open || !room?.id) return;
    let disposed = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let wsConnected = false;

    const startPolling = () => {
      if (disposed || pollTimer) return;
      pollTimer = setInterval(() => {
        if (disposed || wsConnected) return;
        api<{ room: ChatRoom | null; messages: ChatMessage[] }>(`/api/chat/room?session_id=${encodeURIComponent(sessionId)}`)
          .then((res) => {
            if (!disposed && Array.isArray(res.messages)) {
              setMessages((prev) => {
                const seen = new Set(prev.map((m) => m.id));
                const next = res.messages.filter((m) => !seen.has(m.id));
                return next.length > 0 ? [...prev, ...next] : prev;
              });
            }
          })
          .catch(() => {});
      }, 4000);
    };

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws/chat?roomId=${encodeURIComponent(room.id)}`);
    wsRef.current = ws;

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
        if (data?.type === "message:created" && data.message && data.roomId === room.id) {
          setMessages((prev) => (prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]));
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

    // Fallback polling if socket stays connecting behind a proxy without WS upgrade
    const connectTimeout = setTimeout(() => {
      if (!wsConnected) startPolling();
    }, 3500);

    return () => {
      disposed = true;
      clearTimeout(connectTimeout);
      if (pollTimer) clearInterval(pollTimer);
      ws.close();
      wsRef.current = null;
    };
  }, [open, room?.id, sessionId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, open]);

  const startChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      const res = await api<{ room: ChatRoom }>("/api/chat/room", {
        method: "POST",
        body: JSON.stringify({ session_id: sessionId, visitor_name: name.trim(), visitor_email: email.trim() || null }),
      });
      setRoom(res.room);
    } catch {
      // ignore
    }
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!room || !input.trim() || sending) return;
    const text = input.trim();
    setInput("");
    setSending(true);
    try {
      const msg = await api<ChatMessage>("/api/chat/messages", {
        method: "POST",
        body: JSON.stringify({ room_id: room.id, sender_name: room.visitor_name, message: text }),
      });
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    } catch {
      setInput(text);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed bottom-5 right-5 z-50">
      {open ? (
        <div className="w-[340px] sm:w-[360px] h-[460px] rounded-2xl border border-border bg-card shadow-xl flex flex-col overflow-hidden">
          <div className="bg-primary text-white px-4 py-3 flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-sm text-white">Live Support</h3>
              <p className="text-[11px] text-white/85">We reply in real time</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close chat" className="p-1 text-white hover:opacity-80">
              <X className="h-4 w-4 text-white" />
            </button>
          </div>

          {!room ? (
            <form onSubmit={startChat} className="p-5 flex-1 flex flex-col justify-center gap-3">
              <p className="text-sm text-muted-foreground">Enter your name to start chatting with our team.</p>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" required />
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email (optional)" />
              <Button type="submit">Start Conversation</Button>
            </form>
          ) : (
            <>
              <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3 bg-muted/20">
                {messages.length === 0 && (
                  <p className="text-xs text-center text-muted-foreground py-8">Ask us anything about products, delivery, or your order.</p>
                )}
                {messages.map((m) => (
                  <div key={m.id} className={`flex ${m.sender_type === "visitor" ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[80%] rounded-xl px-3 py-2 text-sm ${
                        m.sender_type === "visitor"
                          ? "bg-primary text-white"
                          : "bg-card border border-border text-foreground"
                      }`}
                    >
                      <p className="break-words">{m.message}</p>
                    </div>
                  </div>
                ))}
              </div>
              <form onSubmit={sendMessage} className="p-3 border-t border-border flex gap-2 bg-card">
                <Input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Type a message..."
                  className="flex-1"
                />
                <Button type="submit" size="icon" disabled={sending || !input.trim()} aria-label="Send message">
                  <Send className="h-4 w-4 text-white" />
                </Button>
              </form>
            </>
          )}
        </div>
      ) : (
        <Button
          onClick={() => setOpen(true)}
          size="lg"
          className="rounded-full gap-2 px-5 bg-primary hover:bg-accent text-white ring-2 ring-white/80 shadow-[0_0_18px_rgba(255,255,255,0.6),0_8px_24px_rgba(0,0,0,0.22)] transition-shadow duration-200 hover:shadow-[0_0_24px_rgba(255,255,255,0.75),0_10px_28px_rgba(0,0,0,0.26)]"
          aria-label="Open live chat"
        >
          <MessageCircle className="h-5 w-5 text-white stroke-white drop-shadow-[0_0_6px_rgba(255,255,255,0.85)]" />
          <span className="text-white drop-shadow-[0_1px_4px_rgba(255,255,255,0.35)]">Chat</span>
        </Button>
      )}
    </div>
  );
};

export default LiveChat;
