import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../users/user.entity.js';

// One row per refresh token ever issued. Only the SHA-256 hash is stored, so a leaked
// database can't be used to log in. Every token from one login shares a familyId:
// that family is one session (one device).
@Entity('refresh_tokens')
export class RefreshToken {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ unique: true })
  tokenHash: string;

  @Index()
  @Column('uuid')
  familyId: string;

  @Index()
  @Column()
  userId: number;

  // Deleting a user deletes their tokens too.
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  // Set when the token is used (rotated), logged out, or its family is revoked.
  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
