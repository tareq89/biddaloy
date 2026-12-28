import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  JoinColumn,
  ManyToOne,
  Index,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { School } from '../../schools/entities/school.entity';
import { TeacherDesignation } from '@biddaloy/shared';

/**
 * Staff profile extending the base User account.
 *
 * Every teacher is first a User (with login credentials), then has a Teacher
 * profile with school-specific attributes. A teacher can hold multiple
 * designations (e.g., both CLASS_TEACHER and SUBJECT_TEACHER).
 *
 * Relations:
 * - @ManyToOne → School: the tenant this teacher belongs to
 * - @ManyToOne → User (user): the login account (CASCADE delete — removing user removes teacher)
 * - @ManyToMany → ClassSection (via teacher_class_sections): sections the teacher is assigned to
 */
@Entity('teachers')
@Index('UQ_teachers_tenant_user', ['tenant_id', 'user_id'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Index('IDX_teachers_user_id', ['user_id'])
@Index('UQ_teachers_tenant_employee_id', ['tenant_id', 'employee_id'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Index(['tenant_id'])
export class Teacher {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ type: 'uuid' })
  user_id: string;

  @Column({ type: 'varchar', length: 50 })
  employee_id: string;

  @Column({ type: 'enum', enum: TeacherDesignation, array: true, default: [] })
  designations: TeacherDesignation[];

  /**
   * @deprecated since [9.1] — free text with no relation. The real mapping
   * is `teacher_class_sections.subject_id`. Kept because the existing
   * values cannot be mapped reliably; do not add new reads of this field.
   */
  /** Admin override of the initials shown in the routine; null = generated. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  short_name: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  subject_specialization: string | null;

  @Column({ type: 'date', nullable: true })
  joining_date: Date | null;

  /**
   * [36.1.1] Every teacher's generic staff profile row (attendance/leave
   * live there, not here). Not `nullable: true` in TypeORM metadata even
   * though the column starts nullable mid-migration: the migration
   * backfills every existing row and sets it `NOT NULL` before the schema
   * settles, so by the time the app boots the invariant already holds.
   */
  @Column({ type: 'uuid' })
  staff_profile_id: string;

  @ManyToOne(() => School, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: School;

  @Column({ type: 'uuid' })
  tenant_id: string;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;

  @DeleteDateColumn({ type: 'timestamptz', nullable: true })
  deleted_at: Date | null;
}
