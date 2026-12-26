/** sys_user 实体。列集合 = V1.0 基线 10 列 + V2.1 增量 3 列，零臆造。 */

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ROLE, type Role } from '@keimai/shared';

@Entity('sys_user')
export class SysUserEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number;

  @Column({ type: 'varchar', length: 64 })
  name!: string;

  @Column({ type: 'varchar', length: 64, unique: true })
  account!: string;

  /** argon2id 哈希，永不返回给客户端。 */
  @Column({ type: 'varchar', length: 128, name: 'pwd_hash', select: false })
  pwdHash!: string;

  /**
   * CH-29：明文手机号（个人中心改绑展示）。
   * ★ 与既有 phoneEnc（V1.0 盲索引加密列）并存，互不覆盖：phoneEnc 用于导入去重，
   *   phone 用于当前账号展示与短信改绑；生产库已单独 ALTER TABLE 加列。
   */
  @Column({ type: 'varchar', length: 20, nullable: true })
  phone!: string | null;

  /** CH-50：销售主卡/副卡号码，分号分隔，第 1 项为主卡，支持 2 个或多个。 */
  @Column({ type: 'varchar', length: 255, nullable: true, name: 'sim_phones' })
  simPhones!: string | null;

  @Column({ type: 'varchar', length: 16 })
  role!: Role;

  /** V1.0 字符串部门列，V2.1 不动、零回填。 */
  @Column({ type: 'varchar', length: 64, nullable: true })
  dept!: string | null;

  @Column({ type: 'varbinary', length: 256, nullable: true, name: 'phone_enc' })
  phoneEnc!: Buffer | null;

  @Column({ type: 'tinyint', default: 1 })
  status!: number;

  @Column({ type: 'bigint', nullable: true, name: 'supervisor_id' })
  @Index('idx_supervisor')
  supervisorId!: number | null;

  @Column({ type: 'bigint', nullable: true, name: 'dept_id' })
  @Index('idx_dept')
  deptId!: number | null;

  @Column({ type: 'varchar', length: 16, nullable: true, name: 'min_app_version' })
  minAppVersion!: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date;
}

/** 默认角色：V1.0 存量只有 ADMIN / SALES，SUPERVISOR 为新增。 */
export const DEFAULT_USER_ROLE: Role = ROLE.SALES;
