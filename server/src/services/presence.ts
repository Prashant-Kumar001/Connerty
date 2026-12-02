/**
 * In-memory presence registry: which users currently have at least one open
 * socket. One user can be connected from several tabs/devices, so we count
 * sockets and only report "offline" when the last one closes.
 *
 * Single-instance by design. To scale out, move this to Redis and use the
 * Socket.io Redis adapter (see README, "Production notes").
 */
const sockets = new Map<string, Set<string>>();

/** Returns true when this is the user's FIRST connection (they just came online). */
export function addConnection(userId: string, socketId: string): boolean {
  let set = sockets.get(userId);
  const first = !set || set.size === 0;
  if (!set) {
    set = new Set();
    sockets.set(userId, set);
  }
  set.add(socketId);
  return first;
}

/** Returns true when this was the user's LAST connection (they just went offline). */
export function removeConnection(userId: string, socketId: string): boolean {
  const set = sockets.get(userId);
  if (!set) return false;
  set.delete(socketId);
  if (set.size === 0) {
    sockets.delete(userId);
    return true;
  }
  return false;
}

export const isOnline = (userId: string): boolean => (sockets.get(userId)?.size ?? 0) > 0;

export const onlineCount = (): number => sockets.size;

/** Room that clients join to receive `presence:update` for one user. */
export const presenceRoom = (userId: string): string => `presence:${userId}`;
