/*
  Warnings:

  - You are about to drop the column `es_liquidado` on the `overtime_requests` table. All the data in the column will be lost.
  - You are about to drop the column `liquidado_por_id` on the `overtime_requests` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "overtime_requests" DROP CONSTRAINT "overtime_requests_liquidado_por_id_fkey";

-- DropIndex
DROP INDEX "overtime_requests_es_liquidado_date_idx";

-- DropIndex
DROP INDEX "overtime_requests_es_liquidado_idx";

-- AlterTable
ALTER TABLE "overtime_requests" DROP COLUMN "es_liquidado",
DROP COLUMN "liquidado_por_id",
ADD COLUMN     "liquidado" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "overtime_requests_liquidado_status_date_idx" ON "overtime_requests"("liquidado", "status", "date");
