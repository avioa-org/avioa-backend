-- CreateTable
CREATE TABLE "medellin_calendar_auth" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "refresh_token" TEXT NOT NULL,
    "connected_email" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "medellin_calendar_auth_pkey" PRIMARY KEY ("id")
);
