import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDisplayDensityToUserSettings1791000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_settings" ADD "displayDensity" character varying NOT NULL DEFAULT 'comfortable'`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_settings" DROP COLUMN "displayDensity"`
    );
  }
}
