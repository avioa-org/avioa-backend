# Áreas y permisos de bóveda en desarrollo

La migración 20261223153000_master_areas crea el catálogo a partir de usuarios y permisos. Usa identificadores UUID, conserva la etiqueta histórica de cesantías y sincroniza las etiquetas de usuarios y permisos para clientes antiguos. Los datos de desarrollo produjeron 12 áreas, 87 asignaciones y 12 usuarios sin asignar.

En Administración → Usuarios → Áreas, el rol ADMIN puede crear, renombrar, desactivar y consultar las áreas, sus colaboradores, historial y excepciones. Desactivar impide asignaciones nuevas y conserva las existentes. La edición de perfil personal no permite cambiar el área. La administración de permisos de módulos sigue usando su propio control de acceso.

Cada excepción afecta exclusivamente la herencia de una credencial para una combinación de usuario y área. Sigue vigente si se vuelve a compartir la misma credencial. La propiedad y los permisos directos se evalúan aparte. Levantar una excepción es una operación explícita y auditada. Las nuevas credenciales no heredan excepciones anteriores. Las notificaciones se dirigen a usuarios elegibles.

## Evidencia local

El ensayo de restauración y migración se hizo en una base independiente que ya se retiró. La transacción bloquea las tablas afectadas, rechaza permisos incompatibles y compara las asignaciones heredadas y directas en ambos sentidos antes de confirmar. Se conservaron 23 permisos directos, 16 por área y 80 asignaciones heredadas. Las 101 excepciones corresponden a Comercial (70), Auxiliares (16) y Mercadeo (15).

Se verificaron 99 usuarios y 21 registros, incluidos los eliminados lógicamente. El resumen de las 2079 combinaciones incluye propietario, estado, rol, visibilidad, permisos directos y heredados de lectura, edición, eliminación y administración. Hubo 86 combinaciones visibles vigentes antes y después.

En una copia anterior a la migración se obtiene la referencia con `npx --no-install tsx scripts/check-area-access.ts before`. Para repetir las pruebas en el estado migrado desde la carpeta del backend:

```powershell
node scripts/test-area-migration.cjs
npx --no-install tsx scripts/test-area-transactions.ts
npx --no-install tsx scripts/check-area-access.ts after 12f2f3427d86196a4a803fb06cbd59c2c4d0f13300a0a75f29929dbb5b8a4543
```

La referencia solo es válida para la fotografía original. Los cambios legítimos en usuarios o permisos posteriores pueden alterar el resultado. Los scripts solo aceptan localhost, puerto 5432, base postgres, mediante .env.development. Las pruebas de escritura revierten sus transacciones.

## Reversión y límites

Una diferencia durante la migración revierte la transacción. Después de confirmar, detener escrituras y respaldar el estado nuevo antes de cualquier reversión. Restaurar el respaldo previo con pg_restore en otra base vacía, verificar la referencia anterior con el modelo anterior y reconciliar los cambios posteriores al respaldo antes de conmutar. Mantener la base actual intacta hasta aprobar la comparación. No ejecutar un backend antiguo contra datos ya normalizados porque ignoraría las excepciones. Para un despliegue futuro se requiere coordinar la pausa de la versión anterior antes de migrar, repetir la auditoría con los datos de destino y activar únicamente el backend que evalúa excepciones. No se ha desplegado en producción.

Las columnas de compatibilidad se mantienen mientras se validan los consumidores. El panel de bóveda calcula sus totales con el mismo filtro que el listado. Los totales pueden cambiar respecto al panel anterior que consultaba department. Las comprobaciones no revelan secretos ni sustituyen una prueba con sesión autenticada del portal.
