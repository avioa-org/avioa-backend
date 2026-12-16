-- CreateTable
CREATE TABLE "avi_click_advisors" (
    "advisor_id" TEXT NOT NULL,
    "user_id" TEXT,
    "legacy_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "emails" TEXT[],
    "phone" TEXT NOT NULL,

    CONSTRAINT "avi_click_advisors_pkey" PRIMARY KEY ("advisor_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "avi_click_advisors_user_id_key" ON "avi_click_advisors"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "avi_click_advisors_legacy_id_key" ON "avi_click_advisors"("legacy_id");

-- AddForeignKey
ALTER TABLE "avi_click_advisors" ADD CONSTRAINT "avi_click_advisors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
