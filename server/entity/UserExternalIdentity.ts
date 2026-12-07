import { DbAwareColumn, resolveDbType } from '@server/utils/DbColumnHelper';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from './User';

@Entity()
@Index(['provider', 'externalId'], { unique: true })
export class UserExternalIdentity {
  @PrimaryGeneratedColumn()
  public id: number;

  @Column({ type: 'varchar' })
  public provider: string;

  @Column({ type: 'varchar' })
  public externalId: string;

  @Column({ type: 'varchar' })
  public displayName: string;

  @Column({ type: 'varchar', nullable: true })
  public avatar?: string | null;

  @ManyToOne(() => User, (user) => user.externalIdentities, {
    onDelete: 'CASCADE',
  })
  @JoinColumn()
  public user: User;

  @DbAwareColumn({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  public createdAt: Date;

  @UpdateDateColumn({
    type: resolveDbType('datetime'),
    default: () => 'CURRENT_TIMESTAMP',
  })
  public updatedAt: Date;
}
