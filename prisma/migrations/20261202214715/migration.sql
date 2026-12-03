/*
  Warnings:

  - You are about to drop the column `revision` on the `medellin_appointment_settings` table. All the data in the column will be lost.
  - You are about to drop the column `updated_by_id` on the `medellin_appointment_settings` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "medellin_appointment_settings" DROP CONSTRAINT "medellin_appointment_settings_updated_by_id_fkey";

-- AlterTable
ALTER TABLE "medellin_appointment_settings" DROP COLUMN "revision",
DROP COLUMN "updated_by_id";
