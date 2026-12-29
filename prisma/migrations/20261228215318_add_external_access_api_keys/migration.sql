-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'BIRTHDAY_TAG';

-- CreateTable
CREATE TABLE "external_agents" (
    "agent_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "rate_limit_per_min" INTEGER NOT NULL DEFAULT 120,
    "allowed_ips" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "external_agents_pkey" PRIMARY KEY ("agent_id")
);

-- CreateTable
CREATE TABLE "api_keys" (
    "api_key_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key_prefix" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "expires_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "last_used_at" TIMESTAMP(3),
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("api_key_id")
);

-- CreateTable
CREATE TABLE "agent_permissions" (
    "agent_permission_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "operations" TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_permissions_pkey" PRIMARY KEY ("agent_permission_id")
);

-- CreateTable
CREATE TABLE "api_access_logs" (
    "log_id" TEXT NOT NULL,
    "agent_id" TEXT,
    "api_key_id" TEXT,
    "key_prefix" TEXT,
    "module" TEXT,
    "operation" TEXT,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "status_code" INTEGER NOT NULL,
    "duration_ms" INTEGER NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "request_id" TEXT,
    "error_message" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_access_logs_pkey" PRIMARY KEY ("log_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "external_agents_name_key" ON "external_agents"("name");

-- CreateIndex
CREATE INDEX "external_agents_is_active_idx" ON "external_agents"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_key_hash_key" ON "api_keys"("key_hash");

-- CreateIndex
CREATE INDEX "api_keys_agent_id_idx" ON "api_keys"("agent_id");

-- CreateIndex
CREATE INDEX "api_keys_is_active_expires_at_revoked_at_idx" ON "api_keys"("is_active", "expires_at", "revoked_at");

-- CreateIndex
CREATE INDEX "agent_permissions_agent_id_idx" ON "agent_permissions"("agent_id");

-- CreateIndex
CREATE INDEX "agent_permissions_module_idx" ON "agent_permissions"("module");

-- CreateIndex
CREATE UNIQUE INDEX "agent_permissions_agent_id_module_key" ON "agent_permissions"("agent_id", "module");

-- CreateIndex
CREATE INDEX "api_access_logs_agent_id_created_at_idx" ON "api_access_logs"("agent_id", "created_at");

-- CreateIndex
CREATE INDEX "api_access_logs_api_key_id_created_at_idx" ON "api_access_logs"("api_key_id", "created_at");

-- CreateIndex
CREATE INDEX "api_access_logs_module_operation_created_at_idx" ON "api_access_logs"("module", "operation", "created_at");

-- CreateIndex
CREATE INDEX "api_access_logs_status_code_created_at_idx" ON "api_access_logs"("status_code", "created_at");

-- CreateIndex
CREATE INDEX "api_access_logs_created_at_idx" ON "api_access_logs"("created_at");

-- AddForeignKey
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "external_agents"("agent_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_permissions" ADD CONSTRAINT "agent_permissions_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "external_agents"("agent_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_access_logs" ADD CONSTRAINT "api_access_logs_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "external_agents"("agent_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_access_logs" ADD CONSTRAINT "api_access_logs_api_key_id_fkey" FOREIGN KEY ("api_key_id") REFERENCES "api_keys"("api_key_id") ON DELETE SET NULL ON UPDATE CASCADE;
