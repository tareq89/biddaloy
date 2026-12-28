import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Parallel classes in one routine period:
 * - `subjects.program_id`: the hidden subject that puts a program into the routine.
 * - lesson records are per subject, so two classes of one period each get a row.
 * - `teachers.short_name`: admin override of the generated initials.
 */
export class RoutineParallelClasses1792700000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "teachers" ADD "short_name" character varying(20)`);
    await queryRunner.query(`ALTER TABLE "subjects" ADD "program_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "subjects" ADD CONSTRAINT "FK_subjects_program" FOREIGN KEY ("program_id") REFERENCES "programs"("id") ON DELETE SET NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_subjects_tenant_program" ON "subjects" ("tenant_id", "program_id") WHERE "deleted_at" IS NULL AND "program_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "lesson_deliveries" DROP CONSTRAINT "UQ_lesson_deliveries_slot"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lesson_deliveries" ADD CONSTRAINT "UQ_lesson_deliveries_slot" UNIQUE ("tenant_id", "section_id", "date", "period_slot_id", "subject_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "lesson_deliveries" DROP CONSTRAINT "UQ_lesson_deliveries_slot"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lesson_deliveries" ADD CONSTRAINT "UQ_lesson_deliveries_slot" UNIQUE ("tenant_id", "section_id", "date", "period_slot_id")`,
    );
    await queryRunner.query(`DROP INDEX "UQ_subjects_tenant_program"`);
    await queryRunner.query(`ALTER TABLE "subjects" DROP CONSTRAINT "FK_subjects_program"`);
    await queryRunner.query(`ALTER TABLE "subjects" DROP COLUMN "program_id"`);
    await queryRunner.query(`ALTER TABLE "teachers" DROP COLUMN "short_name"`);
  }
}
