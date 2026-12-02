import { io, type Socket } from "socket.io-client";

let socket: Socket | null = null;

// WebSocket is the default. Hosts that can't proxy WebSockets (Vercel rewrites) set VITE_SOCKET_TRANSPORTS=polling.
const transports: ("websocket" | "polling")[] =
  import.meta.env.VITE_SOCKET_TRANSPORTS === "polling"
    ? ["polling"]
    : ["websocket"];

/**
 * One shared connection for the whole app. Auth rides on the HTTP-only access
 * cookie (same origin through the Vite proxy / reverse proxy), so no token ever
 * touches JavaScript.
 */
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

/** Promise wrapper around Socket.io acknowledgements, with a timeout. */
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
