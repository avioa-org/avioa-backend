# V6.4 · Catálogo de oportunidades

## Ensayo aislado

En el clon del backend, ejecutar con el usuario habitual de la VPS

```sh
nice -n 15 bash scripts/v64/ensayo.sh 2026-12-01 2026-12-30
bash scripts/v64/portal.sh
```

Sin fechas se omite el histórico. Se desactivan las banderas reales. Se usan SQLite de prueba, proveedores simulados y un PostgreSQL temporal sin red ni volúmenes. Docker puede descargar imágenes. El resumen V6.2 con fechas reproduce la detección sobre una copia de SQLite y no confirma disponibilidad pasada ni presente. El segundo comando clona la rama del portal en un directorio privado, aplica el parche sin publicarlo y valida el contrato estático sin iniciar el portal.

## Operación prevista para un despliegue separado

El ensayo no configura servicios. El protocolo 64 requiere ambas ramas, aplicar scripts/v64/schema.sql exclusivamente en la base de destino prevista y ajustar los permisos del servicio de PostgreSQL. Este esquema usa su propia tabla y funciones. No migra datos de pilotos. Habilitar el backend requiere AVIOA_V64=1. El trabajador de la VPS sigue en scripts/v63/worker.py, requiere AVIOA_V64_LIVE=1, modo --live, el servicio psql avioa_v63 y un temporizador externo cada minuto. No ejecutar el piloto antiguo en paralelo. Desactivar las banderas y el temporizador detiene la operación. No se habilitan envíos de notificaciones.

El detector revisa las capturas sincronizadas cada cinco minutos entre las 07:30 y las 21:00 de Bogotá. Una sola instancia del trabajador gestiona la cola en esta VPS mediante flock. Se priorizan reportes, luego peticiones y después la cola normal. Capturas completas con mínimo siete muestras, sin advertencias y concordancia local usan la hora del vuelo como fecha conservadora de comprobación. Si falta evidencia, se requiere consulta independiente. De tres a seis muestras siempre requieren verificación adicional. El límite de vigencia es 12 horas y al cambiar el día se ocultan hasta la nueva comprobación. No se inician consultas fuera del horario. La duración del seguimiento depende de la vigencia del viaje y del descuento frente a la referencia congelada. La ausencia reiterada de confirmación cierra la oportunidad tras cuatro intentos. Los errores técnicos se reprograman con espera progresiva y la oferta permanece oculta.

El límite de 600 intentos HTTP por día local es común a todos los motivos del trabajador. Comparte diario y bloqueo con V6.3. Se descuenta el consumo mensual de las tres bases, con máximo conservador de 90 000 o el límite configurado si es menor, y reserva de 2700. El cálculo mensual consulta contadores locales y no sustituye el saldo del proveedor. Requiere los tres diarios accesibles. Todos los asesores con acceso al catálogo pueden usar enlaces, solicitar y reportar. Historial para administradores o líderes con permiso OFFERS_APPROVE. La actividad registra interacciones y copias una vez por usuario y revisión, sin indicar lecturas individuales en el portal.
