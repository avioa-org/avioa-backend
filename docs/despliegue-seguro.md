# Despliegue y recuperación del backend de aVioa

## Alcance

El flujo de main gestiona una instancia de Docker en un VPS. La comprobación de contenedores reconoce el nombre del servicio, sus variantes con guion o guion bajo y referencias de imagen del mismo repositorio. No controla otros hosts ni clientes externos. Si existen workers, otras réplicas u otros mecanismos de reinicio, retirarlos del tráfico y detenerlos antes del cambio. No ejecutar workflows de versiones anteriores ni arrancar respaldos históricos manualmente sobre la base migrada.

## Antes del corte

1. Reservar una ventana de mantenimiento. Durante el corte el backend queda fuera de servicio. Pausar escrituras externas y verificar un respaldo recuperable del estado previo. Conservar la identificación de la imagen y la configuración previa.
2. Verificar el historial de migraciones, el estado de la bóveda y la referencia de accesos del corte. La migración de áreas compara las asignaciones individuales y heredadas en ambos sentidos dentro de la transacción. Si los permisos que se consolidarían son incompatibles, la transacción falla.
3. Publicar solo con el flujo actualizado. El trabajo de construcción ejecuta el ensayo aislado antes del push. La imagen de la aplicación contiene Prisma, los scripts y la migración del mismo commit. El script de despliegue se extrae de la imagen por su ID inmutable.

## Secuencia

- Se toma el bloqueo local y se comprueba que existan la red, la configuración, el código y el ejecutable de Prisma. Una consulta de solo lectura determina si hay migraciones pendientes. Una migración incompleta, desconocida o inconsistente bloquea la operación.
- Se deshabilita el reinicio del contenedor actual, se detiene y se verifica su estado. Se conserva con nombre de respaldo. Antes de migrar se repite el control de réplicas. Un contenedor migrador separado ejecuta Prisma una sola vez.
- El arranque web solo comprueba la compatibilidad del esquema. Se comprueban las migraciones aplicadas, las huellas SQL desde la migración de áreas y las columnas necesarias para las excepciones. La imagen no ejecuta migraciones durante sus reinicios.
- El candidato comienza sin reinicio automático. Se habilita la política de reinicio después de verificar la salud y el conector configurado. Comprobar los accesos y reabrir el tráfico de mantenimiento una vez verificada la versión. El script no modifica el proxy externo.

## Si hay un fallo

| Momento | Acción |
| --- | --- |
| Antes de detener la versión en servicio | Corregir el fallo previo y volver a ejecutar la versión actualizada del flujo. |
| Se inició una migración o su resultado es incierto | Mantener la aplicación anterior detenida. No se intenta revertir datos automáticamente. Inspeccionar el migrador, el historial de Prisma y los objetos de la base. |
| La migración terminó y falló el candidato | Desplegar una imagen corregida compatible con la base actual. Un reintento reconoce las migraciones confirmadas. No ejecutar el workflow antiguo. |
| No se intentó migrar | Solo se intenta restaurar automáticamente el contenedor activo anterior si llevaba la marca de protección v1. El propio arranque valida el esquema y se exige salud antes de habilitar reinicios. |
| Se interrumpió la conexión o el host | Verificar el contenedor migrador, la actividad de PostgreSQL, los contenedores del backend y los procesos de despliegue. Si el bloqueo .deploy-avioa-backend.lock queda huérfano, retirar solo el directorio vacío después de confirmar que no hay otra ejecución. |

Si Prisma registra un fallo, determinar si la transacción fue revertida o confirmada antes de resolver el historial. No marcar una migración como aplicada sin verificar sus efectos. Ante una incompatibilidad que exija volver al esquema anterior, conservar una copia del estado nuevo, restaurar el respaldo verificado en otra base aislada, reconciliar las escrituras posteriores y comprobar permisos y versión antes de cambiar el destino. La imagen antigua solo se puede usar contra una base anterior verificada. Un contenedor detenido no es un respaldo de PostgreSQL.

## Ensayo reproducible

Ejecutar `node scripts/test-deploy-isolated.cjs` desde el repositorio con Docker Linux y sh o Git Bash. Se necesitan imágenes locales postgres:16-alpine y QA_NODE_IMAGE (por defecto avioa-backend-app:latest) con Node, pg y Prisma instalados en /usr/src/app. Se crean una red interna, PostgreSQL en memoria, registros ficticios y una aplicación mínima instrumentada, sin usar la configuración de producción. Se ejecutan el script de despliegue, la migración real de áreas, el control de esquema y el entrypoint. El conector se prueba desactivado o con fallo de configuración deliberado, sin llamadas externas. Los recursos de prueba reciben un prefijo aleatorio y se retiran al terminar.
