import { Injectable } from '@nestjs/common';

// Who is online in which room. In memory, so it only covers this one process: with several
// instances, presence (and Socket.IO broadcasts) would need the Redis adapter.

export type ChatUser = { id: number; name: string };

type Member = { user: ChatUser; sockets: Set<string> };

@Injectable()
export class PresenceService {
  // roomId -> userId -> the user and their sockets in that room (one per open tab).
  private readonly rooms = new Map<number, Map<number, Member>>();
  // socketId -> the rooms it joined, so a disconnect can clean up.
  private readonly socketRooms = new Map<string, Set<number>>();

  /** Adds the socket to the room. True when it's the user's first socket there: announce the join. */
  join(roomId: number, user: ChatUser, socketId: string) {
    let members = this.rooms.get(roomId);
    if (!members) this.rooms.set(roomId, (members = new Map()));
    let member = members.get(user.id);
    const first = !member;
    if (!member) members.set(user.id, (member = { user, sockets: new Set() }));
    member.sockets.add(socketId);

    let joined = this.socketRooms.get(socketId);
    if (!joined) this.socketRooms.set(socketId, (joined = new Set()));
    joined.add(roomId);
    return first;
  }

  /** Removes the socket from the room. True when the user's last socket left: announce the leave. */
  leave(roomId: number, userId: number, socketId: string) {
    this.socketRooms.get(socketId)?.delete(roomId);
    const members = this.rooms.get(roomId);
    const member = members?.get(userId);
    if (!members || !member) return false;
    member.sockets.delete(socketId);
    if (member.sockets.size > 0) return false;
    members.delete(userId);
    if (members.size === 0) this.rooms.delete(roomId);
    return true;
  }

  /** A socket disconnected: leave every room it was in. Returns the rooms the user fully left. */
  leaveAll(userId: number, socketId: string) {
    const left: number[] = [];
    for (const roomId of this.socketRooms.get(socketId) ?? []) {
      if (this.leave(roomId, userId, socketId)) left.push(roomId);
    }
    this.socketRooms.delete(socketId);
    return left;
  }

  isIn(roomId: number, socketId: string) {
    return this.socketRooms.get(socketId)?.has(roomId) ?? false;
  }

  members(roomId: number): ChatUser[] {
    return [...(this.rooms.get(roomId)?.values() ?? [])].map((m) => m.user);
  }

  count(roomId: number) {
    return this.rooms.get(roomId)?.size ?? 0;
  }
}
