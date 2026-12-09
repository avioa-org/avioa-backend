-- CreateTable
CREATE TABLE "directorio_providers" (
    "id" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "nit" TEXT NOT NULL DEFAULT '',
    "country" TEXT NOT NULL DEFAULT 'Por confirmar',
    "category" TEXT NOT NULL DEFAULT 'Operador',
    "destinations" TEXT NOT NULL DEFAULT '',
    "contact" TEXT NOT NULL DEFAULT '',
    "role" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "whatsapp" TEXT NOT NULL DEFAULT '',
    "website" TEXT NOT NULL DEFAULT '',
    "emergency_email" TEXT NOT NULL DEFAULT '',
    "emergency_phone" TEXT NOT NULL DEFAULT '',
    "emergency_whatsapp" TEXT NOT NULL DEFAULT '',
    "emergency_additional" TEXT NOT NULL DEFAULT '',
    "connectivity" TEXT NOT NULL DEFAULT '',
    "commercial_conditions" TEXT NOT NULL DEFAULT '',
    "tc" TEXT NOT NULL DEFAULT 'Por evaluar',
    "status" TEXT NOT NULL DEFAULT 'En proceso',
    "priority" TEXT NOT NULL DEFAULT 'Media',
    "payment_methods" TEXT NOT NULL DEFAULT '',
    "credit_available" TEXT NOT NULL DEFAULT 'Por confirmar',
    "credit_amount" TEXT NOT NULL DEFAULT '',
    "next_action" TEXT NOT NULL DEFAULT '',
    "next_action_date" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "activity_log" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "directorio_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "directorio_provider_attachments" (
    "id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "url" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "directorio_provider_attachments_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "directorio_provider_attachments" ADD CONSTRAINT "directorio_provider_attachments_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "directorio_providers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
