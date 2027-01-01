import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * [103.0.1/#4469] Columns for the homework gaps epic:
 * - `homework.deleted_at`, `lesson_deliveries.deleted_at`: removal keeps the row. A removed
 *   delivery still occupies its unique slot.
 * - `class_sections.homework_overrides`: per-section homework settings (D16).
 */
export class HomeworkGapsFoundation1792800000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "homework" ADD "deleted_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(
      `ALTER TABLE "lesson_deliveries" ADD "deleted_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(`ALTER TABLE "class_sections" ADD "homework_overrides" jsonb`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "class_sections" DROP COLUMN "homework_overrides"`);
    await queryRunner.query(`ALTER TABLE "lesson_deliveries" DROP COLUMN "deleted_at"`);
    await queryRunner.query(`ALTER TABLE "homework" DROP COLUMN "deleted_at"`);
  }
}
