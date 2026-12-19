import { WebSocket } from "ws";
import type { ServerEvent } from "@mah/shared";

export interface Conn {
  ws: WebSocket;
  roomId: string;
  participantId: string;
  nickname: string;
}

/**
 * In-memory registry of live connections, grouped by room.
 * Single-instance only; scaling out would put pub/sub (e.g. Redis) behind this.
 */
export class Hub {
  private rooms = new Map<string, Set<Conn>>();

  add(conn: Conn): void {
    let set = this.rooms.get(conn.roomId);
    if (!set) this.rooms.set(conn.roomId, (set = new Set()));
    set.add(conn);
  }

  remove(conn: Conn): void {
    const set = this.rooms.get(conn.roomId);
    if (!set) return;
    set.delete(conn);
    if (set.size === 0) this.rooms.delete(conn.roomId);
  }

  /** Participant ids with at least one open connection in the room. */
  onlineIds(roomId: string): Set<string> {
    const ids = new Set<string>();
    for (const c of this.rooms.get(roomId) ?? []) ids.add(c.participantId);
    return ids;
  }

  broadcast(roomId: string, event: ServerEvent): void {
    const data = JSON.stringify(event);
    for (const c of this.rooms.get(roomId) ?? []) {
      if (c.ws.readyState === WebSocket.OPEN) c.ws.send(data);
    }
  }
}

export function send(ws: WebSocket, event: ServerEvent): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event));
}
