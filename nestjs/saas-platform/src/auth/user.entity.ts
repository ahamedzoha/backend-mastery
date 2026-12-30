import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { type Role, roles } from '../shared/auth.guard.js';
import { Tenant } from './tenant.entity.js';

@Entity({ schema: 'auth', name: 'users' })
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ unique: true })
  email: string;

  // select: false leaves the hash out of every query unless one asks for it.
  @Column({ select: false })
  passwordHash: string;

  @Column()
  name: string;

  @Index()
  @Column('int')
  tenantId: number;

  // cascade: saving a user with a new tenant creates both, in one transaction.
  @ManyToOne(() => Tenant, { cascade: ['insert'], nullable: false })
  tenant: Tenant;

  @Column({ type: 'enum', enum: roles })
  role: Role;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
