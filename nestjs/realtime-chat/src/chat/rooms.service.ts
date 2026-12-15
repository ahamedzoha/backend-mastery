import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppException } from '../common/app.exception.js';
import { Message } from './message.entity.js';
import { PresenceService } from './presence.service.js';
import { Room } from './room.entity.js';

const roomNotFound = () =>
  new AppException(404, 'ROOM_NOT_FOUND', 'Room not found');

@Injectable()
export class RoomsService {
  constructor(
    @InjectRepository(Room) private readonly rooms: Repository<Room>,
    @InjectRepository(Message) private readonly messages: Repository<Message>,
    private readonly presence: PresenceService,
  ) {}

  /** Rooms with how many users are online in each right now. */
  async list() {
    const rooms = await this.rooms.find({ order: { name: 'ASC' } });
    // Object.assign, not { ...room }: spreading an entity instance drops its prototype.
    return rooms.map((room) =>
      Object.assign(room, { online: this.presence.count(room.id) }),
    );
  }

  /** 404 ROOM_NOT_FOUND unless the room exists. */
  async get(id: number) {
    const room = await this.rooms.findOneBy({ id });
    if (!room) throw roomNotFound();
    return room;
  }

  // A taken name hits the unique constraint: 23505, so 409.
  create(name: string, createdBy: number) {
    return this.rooms.save(this.rooms.create({ name, createdBy }));
  }

  // Deletes the room and its messages (ON DELETE CASCADE).
  async remove(id: number) {
    const { affected } = await this.rooms.delete(id);
    if (!affected) throw new AppException(404, 'NOT_FOUND', 'Record not found');
  }

  /** The newest `limit` messages of a room (older than `before`, if given), oldest first. */
  async recentMessages(roomId: number, limit: number, before?: number) {
    const qb = this.messages
      .createQueryBuilder('message')
      .where('message.roomId = :roomId', { roomId });
    if (before) qb.andWhere('message.id < :before', { before });
    const newestFirst = await qb
      .orderBy('message.id', 'DESC')
      .take(limit)
      .getMany();
    return newestFirst.reverse();
  }

  /** Older messages, a page at a time, plus whether there is another page. */
  async history(roomId: number, limit: number, before?: number) {
    await this.get(roomId);
    // One extra row tells whether there is another page.
    const messages = await this.recentMessages(roomId, limit + 1, before);
    const hasMore = messages.length > limit;
    return { data: hasMore ? messages.slice(1) : messages, hasMore };
  }

  saveMessage(roomId: number, userId: number, userName: string, text: string) {
    return this.messages.save(
      this.messages.create({ roomId, userId, userName, text }),
    );
  }
}
