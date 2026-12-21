-- CreateTable
CREATE TABLE "feed_post_recognized_user" (
    "post_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_post_recognized_user_pkey" PRIMARY KEY ("post_id","user_id")
);

-- CreateIndex
CREATE INDEX "feed_post_recognized_user_user_id_idx" ON "feed_post_recognized_user"("user_id");

-- AddForeignKey
ALTER TABLE "feed_post_recognized_user" ADD CONSTRAINT "feed_post_recognized_user_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_post"("feed_post_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_post_recognized_user" ADD CONSTRAINT "feed_post_recognized_user_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill existing recognition posts into join table
INSERT INTO "feed_post_recognized_user" ("post_id", "user_id")
SELECT "feed_post_id", "recognized_user_id"
FROM "feed_post"
WHERE "type" = 'RECOGNITION' AND "recognized_user_id" IS NOT NULL
ON CONFLICT ("post_id", "user_id") DO NOTHING;
