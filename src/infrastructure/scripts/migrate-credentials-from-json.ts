import 'dotenv/config';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../../generated/prisma/client';
import { envs } from '../../config/env.config';

const connectionString = envs.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL no está definida');
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

// Argumento: ruta del JSON de accesos
const ACCESOS_PATH = process.argv[2];

if (!ACCESOS_PATH) {
  console.error('Debes proporcionar la ruta del archivo JSON de accesos.');
  process.exit(1);
}

const DIRECTORIO_CREDENTIALS_SECRET =
  envs.DIRECTORIO_CREDENTIALS_SECRET ||
  'una-clave-larga-de-32-caracteres-minimo';

const algorithm = 'aes-256-gcm';
const getKey = () => crypto.scryptSync(DIRECTORIO_CREDENTIALS_SECRET, 'salt', 32);

const encrypt = (text: string): string => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(algorithm, getKey(), iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  return `${iv.toString('hex')}:${authTag}:${encrypted}`;
};

interface Acceso {
  proveedorId: string;
  usuario?: string;
  clave?: string;
  enlace?: string;
}

async function main() {
  console.log(`Leyendo JSON: ${ACCESOS_PATH}`);
  const json = JSON.parse(fs.readFileSync(ACCESOS_PATH, 'utf-8'));
  const accesos: Acceso[] = json.accesos || [];
  console.log(`Encontrados ${accesos.length} accesos`);

  let updated = 0;
  let skipped = 0;

  for (const acceso of accesos) {
    const { proveedorId, usuario, clave, enlace } = acceso;

    if (!proveedorId) {
      skipped++;
      continue;
    }

    const proveedor = await prisma.directorioProvider.findUnique({
      where: { id: proveedorId },
      select: { id: true },
    });

    if (!proveedor) {
      console.warn(`Proveedor ${proveedorId} no existe, saltando`);
      skipped++;
      continue;
    }

    try {
      const credentials = {
        portalUrl: enlace || '',
        email: usuario || '',
        password: clave || '',
      };
      const encrypted = encrypt(JSON.stringify(credentials));

      await prisma.directorioProvider.update({
        where: { id: proveedorId },
        data: { credentials: encrypted },
      });

      console.log(`${proveedorId}`);
      updated++;
    } catch (err) {
      console.error(`Error con ${proveedorId}:`, (err as Error).message);
      skipped++;
    }
  }

  console.log(`\n Migración completada`);
  console.log(`   - Actualizados: ${updated}`);
  console.log(`   - Saltados: ${skipped}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());