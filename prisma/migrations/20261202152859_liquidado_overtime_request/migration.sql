-- AlterTable
ALTER TABLE "overtime_requests" ADD COLUMN     "es_liquidado" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "fecha_liquidacion" TIMESTAMP(3),
ADD COLUMN     "liquidado_por_id" TEXT,
ADD COLUMN     "periodo_liquidado" TEXT;

-- CreateIndex
CREATE INDEX "overtime_requests_es_liquidado_idx" ON "overtime_requests"("es_liquidado");

-- CreateIndex
CREATE INDEX "overtime_requests_es_liquidado_date_idx" ON "overtime_requests"("es_liquidado", "date");

-- AddForeignKey
ALTER TABLE "overtime_requests" ADD CONSTRAINT "overtime_requests_liquidado_por_id_fkey" FOREIGN KEY ("liquidado_por_id") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
