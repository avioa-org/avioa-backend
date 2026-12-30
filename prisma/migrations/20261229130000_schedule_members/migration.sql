-- A responsible person can manage multiple schedules in the same month.
DROP INDEX "work_schedules_leader_id_year_month_key";

CREATE TABLE "work_schedule_members" (
    "schedule_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "work_schedule_members_pkey" PRIMARY KEY ("schedule_id", "user_id")
);

CREATE INDEX "work_schedule_members_user_id_idx" ON "work_schedule_members"("user_id");

ALTER TABLE "work_schedule_members" ADD CONSTRAINT "work_schedule_members_schedule_id_fkey"
    FOREIGN KEY ("schedule_id") REFERENCES "work_schedules"("schedule_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "work_schedule_members" ADD CONSTRAINT "work_schedule_members_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Preserve employees already assigned to existing schedules.
INSERT INTO "work_schedule_members" ("schedule_id", "user_id")
SELECT DISTINCT "schedule_id", "user_id" FROM "work_schedule_entries"
ON CONFLICT DO NOTHING;
