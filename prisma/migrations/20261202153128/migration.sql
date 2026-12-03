-- CreateTable
CREATE TABLE "medellin_appointments" (
    "id" TEXT NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "time" VARCHAR(5) NOT NULL,
    "advisor_id" TEXT NOT NULL,
    "advisor_name" TEXT NOT NULL,
    "office" TEXT NOT NULL,
    "client" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL,
    "people" INTEGER NOT NULL DEFAULT 1,
    "notes" TEXT NOT NULL DEFAULT '',
    "modality" TEXT NOT NULL DEFAULT 'Presencial',
    "quotation" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'Confirmada',
    "reception_note" TEXT NOT NULL DEFAULT '',
    "meet_url" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" TEXT NOT NULL,

    CONSTRAINT "medellin_appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medellin_appointment_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "hours" JSONB NOT NULL,
    "closed_dates" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" TEXT NOT NULL,

    CONSTRAINT "medellin_appointment_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "medellin_appointments_advisor_id_date_idx" ON "medellin_appointments"("advisor_id", "date");

-- CreateIndex
CREATE INDEX "medellin_appointments_date_status_idx" ON "medellin_appointments"("date", "status");

-- AddForeignKey
ALTER TABLE "medellin_appointments" ADD CONSTRAINT "medellin_appointments_advisor_id_fkey" FOREIGN KEY ("advisor_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medellin_appointments" ADD CONSTRAINT "medellin_appointments_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medellin_appointment_settings" ADD CONSTRAINT "medellin_appointment_settings_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
