-- CreateTable
CREATE TABLE "scheduled_birthday_messages" (
    "scheduled_birthday_message_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "scheduled_birthday_messages_pkey" PRIMARY KEY ("scheduled_birthday_message_id")
);

-- CreateIndex
CREATE INDEX "scheduled_birthday_messages_year_idx" ON "scheduled_birthday_messages"("year");

-- CreateIndex
CREATE UNIQUE INDEX "scheduled_birthday_messages_user_id_year_key" ON "scheduled_birthday_messages"("user_id", "year");

-- AddForeignKey
ALTER TABLE "scheduled_birthday_messages" ADD CONSTRAINT "scheduled_birthday_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_birthday_messages" ADD CONSTRAINT "scheduled_birthday_messages_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
