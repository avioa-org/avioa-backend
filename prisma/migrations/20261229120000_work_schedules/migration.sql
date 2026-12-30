-- CreateEnum
CREATE TYPE "WorkScheduleStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CLOSED');

-- CreateTable
CREATE TABLE "shift_templates" (
    "shift_template_id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "start_time" VARCHAR(5) NOT NULL,
    "end_time" VARCHAR(5) NOT NULL,
    "break_minutes" INTEGER NOT NULL DEFAULT 60,
    "net_hours" DOUBLE PRECISION NOT NULL,
    "color" VARCHAR(20),
    "leader_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shift_templates_pkey" PRIMARY KEY ("shift_template_id")
);

-- CreateTable
CREATE TABLE "work_schedules" (
    "schedule_id" TEXT NOT NULL,
    "leader_id" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "area" VARCHAR(80),
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "status" "WorkScheduleStatus" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMP(3),
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_schedules_pkey" PRIMARY KEY ("schedule_id")
);

-- CreateTable
CREATE TABLE "work_schedule_entries" (
    "entry_id" TEXT NOT NULL,
    "schedule_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "shift_template_id" TEXT,
    "is_off" BOOLEAN NOT NULL DEFAULT false,
    "start_time" VARCHAR(5),
    "end_time" VARCHAR(5),
    "break_minutes" INTEGER NOT NULL DEFAULT 0,
    "net_hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "actual_minutes" INTEGER,
    "confirmed_at" TIMESTAMP(3),
    "confirmed_by" TEXT,
    "is_sunday" BOOLEAN NOT NULL DEFAULT false,
    "is_holiday" BOOLEAN NOT NULL DEFAULT false,
    "notes" VARCHAR(255),
    "liquidado" BOOLEAN NOT NULL DEFAULT false,
    "fecha_liquidacion" TIMESTAMP(3),
    "periodo_liquidado" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_schedule_entries_pkey" PRIMARY KEY ("entry_id")
);

-- CreateIndex
CREATE INDEX "shift_templates_leader_id_is_active_idx" ON "shift_templates"("leader_id", "is_active");

-- CreateIndex
CREATE INDEX "work_schedules_leader_id_year_month_idx" ON "work_schedules"("leader_id", "year", "month");

-- CreateIndex
CREATE INDEX "work_schedules_year_month_idx" ON "work_schedules"("year", "month");

-- CreateIndex
CREATE INDEX "work_schedules_status_idx" ON "work_schedules"("status");

-- CreateIndex
CREATE UNIQUE INDEX "work_schedules_leader_id_year_month_key" ON "work_schedules"("leader_id", "year", "month");

-- CreateIndex
CREATE INDEX "work_schedule_entries_user_id_date_idx" ON "work_schedule_entries"("user_id", "date");

-- CreateIndex
CREATE INDEX "work_schedule_entries_date_is_sunday_is_holiday_idx" ON "work_schedule_entries"("date", "is_sunday", "is_holiday");

-- CreateIndex
CREATE INDEX "work_schedule_entries_liquidado_date_idx" ON "work_schedule_entries"("liquidado", "date");

-- CreateIndex
CREATE UNIQUE INDEX "work_schedule_entries_schedule_id_user_id_date_key" ON "work_schedule_entries"("schedule_id", "user_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "work_schedule_entries_user_id_date_key" ON "work_schedule_entries"("user_id", "date");

-- AddForeignKey
ALTER TABLE "shift_templates" ADD CONSTRAINT "shift_templates_leader_id_fkey" FOREIGN KEY ("leader_id") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_schedules" ADD CONSTRAINT "work_schedules_leader_id_fkey" FOREIGN KEY ("leader_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_schedule_entries" ADD CONSTRAINT "work_schedule_entries_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "work_schedules"("schedule_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_schedule_entries" ADD CONSTRAINT "work_schedule_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_schedule_entries" ADD CONSTRAINT "work_schedule_entries_shift_template_id_fkey" FOREIGN KEY ("shift_template_id") REFERENCES "shift_templates"("shift_template_id") ON DELETE SET NULL ON UPDATE CASCADE;

