import { io, type Socket } from "socket.io-client";

let socket: Socket | null = null;

// Local dev uses WebSocket. A deployed build uses long-polling by default, because Vercel rewrites can't proxy
// WebSockets. Set VITE_SOCKET_TRANSPORTS=websocket only when the API is served from the same host as the app.
const mode = import.meta.env.VITE_SOCKET_TRANSPORTS;
const transports: ("websocket" | "polling")[] =
  mode === "websocket"
    ? ["websocket"]
    : mode === "polling" || import.meta.env.PROD
      ? ["polling"]
      : ["websocket"];

export function getSocket(): Socket {
  if (!socket) {
    socket = io(import.meta.env.VITE_SOCKET_URL || undefined, {
      withCredentials: true,
      autoConnect: false,
      transports,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10_000,
    });
  }
  return socket;
}

export function disconnectSocket(): void {
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
}

type Ack<T> =
  | ({ ok: true } & T)
  | { ok: false; error: { code: string; message: string } };

export function emitWithAck<T extends object = object>(
  event: string,
  payload: unknown,
  timeoutMs = 8000,
): Promise<Ack<T>> {
  return new Promise((resolve) => {
    const s = getSocket();
    if (!s.connected) {
      resolve({
        ok: false,
        error: { code: "OFFLINE", message: "You're offline. Reconnecting…" },
      });
      return;
    }
    const timer = setTimeout(
      () =>
        resolve({
          ok: false,
          error: {
            code: "TIMEOUT",
            message: "The server took too long to respond.",
          },
        }),
      timeoutMs,
    );
    s.emit(event, payload, (response: Ack<T>) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}
