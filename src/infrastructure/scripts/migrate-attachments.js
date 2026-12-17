require('dotenv').config({
  path: 'C:\\Users\\invav\\OneDrive\\Desktop\\backend\\avioa-backend\\.env.development',
});
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { createClient } = require('@supabase/supabase-js');
const { Client } = require('pg');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;
const SUPABASE_BUCKET =
  process.env.SUPABASE_BUCKET_DIRECTORIO || 'directorio-adjuntos';
const DATABASE_URL = process.env.DATABASE_URL;

const CSV_PATH = 'C:\\Users\\invav\\OneDrive\\Desktop\\indice_adjuntos.csv';
const BASE_DIR =
  'C:\\Users\\invav\\OneDrive\\Desktop\\Directorio_aVioa_Adjuntos';

const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY);
const pgClient = new Client({ connectionString: DATABASE_URL });

async function main() {
  console.log('🔌 Conectando a PostgreSQL...');
  await pgClient.connect();
  console.log('✅ Conectado');

  console.log(`📄 Leyendo CSV: ${CSV_PATH}`);
  const fileStream = fs.createReadStream(CSV_PATH);
  const rl = readline.createInterface({
    input: fileStream,
    crlfDelay: Infinity,
  });

  const lines = [];
  for await (const line of rl) lines.push(line);

  lines.shift();

  let uploaded = 0;
  let skipped = 0;
  let errors = 0;

  for (const line of lines) {
    if (!line.trim()) continue;

    const cols = line
      .split(';')
      .map((c) => c.replace(/^"|"$/g, '').replace(/""/g, '"'));

    const [
      attachmentId,
      providerId,
      providerName,
      fileName,
      contentType,
      sizeBytes,
      createdAt,
      zipPath,
    ] = cols;

    if (!attachmentId || !providerId || !zipPath) {
      console.warn(`⚠️ Línea incompleta, saltando`);
      skipped++;
      continue;
    }

  
    const cleanPath = zipPath.replace(/^proveedores[\\/]/, '');

    const filePath = path.join(BASE_DIR, 'proveedores', cleanPath);

    if (!fs.existsSync(filePath)) {
      console.warn(`⚠️ Archivo no encontrado: ${filePath}`);
      skipped++;
      continue;
    }

    const fileBuffer = fs.readFileSync(filePath);
    const storagePath = `directorio/${providerId}/${attachmentId}-${fileName}`;

    try {
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from(SUPABASE_BUCKET)
        .upload(storagePath, fileBuffer, { contentType, upsert: true });

      if (uploadError) {
        console.error(`❌ Error subiendo ${fileName}:`, uploadError.message);
        errors++;
        continue;
      }

      const { data: urlData } = supabase.storage
        .from(SUPABASE_BUCKET)
        .getPublicUrl(uploadData.path);

      const url = urlData.publicUrl;

      await pgClient.query(
        `INSERT INTO directorio_provider_attachments (id, provider_id, file_name, content_type, size, url, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          attachmentId,
          providerId,
          fileName,
          contentType,
          parseInt(sizeBytes, 10),
          url,
          new Date(createdAt),
        ],
      );

      console.log(`✅ ${providerName} → ${fileName}`);
      uploaded++;
    } catch (err) {
      console.error(`❌ Error con ${fileName}:`, err.message);
      errors++;
    }
  }

  console.log(`\n✨ Migración completada`);
  console.log(`   - Subidos: ${uploaded}`);
  console.log(`   - Saltados: ${skipped}`);
  console.log(`   - Errores: ${errors}`);

  await pgClient.end();
}

main().catch((err) => {
  console.error('💥 Error fatal:', err);
  process.exit(1);
});