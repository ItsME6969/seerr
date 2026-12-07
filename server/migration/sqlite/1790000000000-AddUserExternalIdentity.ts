import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserExternalIdentity1790000000000 implements MigrationInterface {
  name = 'AddUserExternalIdentity1790000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE TABLE "user_external_identity" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "provider" varchar NOT NULL, "externalId" varchar NOT NULL, "displayName" varchar NOT NULL, "avatar" varchar, "userId" integer, "createdAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "updatedAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), CONSTRAINT "FK_user_external_identity_user" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE NO ACTION)'
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX "IDX_user_external_identity_provider_id" ON "user_external_identity" ("provider", "externalId")'
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX "IDX_user_external_identity_provider_id"'
    );
    await queryRunner.query('DROP TABLE "user_external_identity"');
  }
}
