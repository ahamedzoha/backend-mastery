import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity({ schema: 'products', name: 'products' })
export class Product {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  @Column('int')
  priceCents: number;

  // The company it belongs to. Postgres itself hides rows of other companies: see the
  // tenant_isolation policy in the tenants migration, and forTenant() in tenant-db.ts.
  @Index()
  @Column('int')
  tenantId: number;

  // Auth-service id of the user who added it. Not a foreign key: users belong to another service.
  @Column('int')
  createdBy: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
