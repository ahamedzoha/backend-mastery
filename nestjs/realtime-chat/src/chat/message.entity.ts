import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Room } from './room.entity.js';

@Entity('messages')
// History reads "the newest N messages of a room": roomId first, then id.
@Index(['roomId', 'id'])
export class Message {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  roomId: number;

  // Deleting a room deletes its messages.
  @ManyToOne(() => Room, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'roomId' })
  room?: Room;

  @Column()
  userId: number;

  // Copied from the auth service when the message is sent, so history needs no lookup.
  @Column()
  userName: string;

  @Column('text')
  text: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
