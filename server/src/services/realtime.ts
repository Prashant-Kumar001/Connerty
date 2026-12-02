import type { Server } from 'socket.io';

/**
 * Bridge between the REST controllers and Socket.io. Controllers call
 * `emitToUser` without knowing whether a socket server is attached; when it
 * isn't (tests, scripts), emitting is a harmless no-op.
 */
let io: Server | null = null;

export const setIO = (server: Server | null): void => {
  io = server;
};

export const getIO = (): Server | null => io;

/** Each connected user joins a private room named after their id. */
export const userRoom = (userId: string): string => `user:${userId}`;

export function emitToUser(userId: string, event: string, payload: unknown): void {
  io?.to(userRoom(userId)).emit(event, payload);
}

/** Immediately closes every socket a user has open (after logout-all, ban, force-logout...). */
export function disconnectUser(userId: string): void {
  if (!io) return;
  io.to(userRoom(userId)).emit('auth:revoked', { reason: 'session_ended' });
  io.in(userRoom(userId)).disconnectSockets(true);
}
