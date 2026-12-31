# V6.6.1 · Piloto aislado

Ejecutar como camilo desde la raíz de un clon nuevo. No instala cron ni modifica
bases comerciales, archivos de configuración, Sheets o el portal activo.
Necesita la imagen local node:24-alpine y los entornos del cazador y SearchApi.

## Ensayo sin proveedores

```bash
bash scripts/v661/ensayo.sh pruebas
bash scripts/v661/ensayo.sh plan 2026-12-31
bash scripts/v661/ensayo.sh observar
```

El plan toma una copia temporal en modo lectura, reconstruye el día indicado
y el anterior con 60 días previos, y consulta el último resultado disponible
del piloto V6.6 si existe. Usa la fecha de Bogotá para excluir salidas pasadas.
El detector conserva la mejor habitación por régimen de cada hotel y su fecha
principal. Simula cambios de 0 a 3 % en el precio final de la selección.
Las simulaciones no establecen disponibilidad. Sin registro del precio descartado
no se puede reconstruir el efecto exacto de otra tolerancia.
Observar repite el análisis durante una hora con intervalos de cinco minutos
y freno por presión. No encola ni llama proveedores. Estas operaciones usan
CPU, memoria y disco. El contenedor de cálculo tiene 0,5 CPU, 512 MiB y sin red.

## Uso con inventario real

```bash
bash scripts/v661/ensayo.sh real muestra
bash scripts/v661/ensayo.sh status
bash scripts/v661/ensayo.sh abrir
```

Muestra selecciona hasta tres IDs, preferiblemente uno vigente en el último
estado del piloto de ayer y dos de hoy. También acepta real seguido de
uno a tres IDs del plan actual. Los IDs procesados no se repiten por esta vía.
En las consultas reales se comparten el bloqueo y consumo de ~/.avioa-v63.
Máximo 12 intentos de vuelos por comprobación y dos consultas de alojamiento.
Se conservan 600 intentos diarios de revalidación y la reserva mensual local.
Un intento HTTP local puede diferir de un crédito facturado.

Para operar la cola completa usar real ciclo (una hora) o real diario
(proceso continuo, de 07:30 a 21:00 Bogotá, hasta pausa o cierre del proceso).
No se instalan servicios de arranque. Ambas modalidades procesan pendientes,
solicitudes y renovaciones de toda la base privada. Revisan cambios de SQLite
cada cinco minutos cuando hay recursos, entre comprobaciones. Los trabajos no
se solapan. Se permite actuar junto al cazador solo si se habilita explícitamente
V661_PARALLEL=si, con límites adicionales de CPU, carga, RAM y PSI. La protección
regula nuevos inicios y no garantiza capacidad durante una consulta en curso.
Las tareas individuales quedan pendientes si los recursos impiden arrancarlas.
Usar pausa para detener nuevos trabajos y cerrar la vista. Reanudar retira la
pausa, sin iniciar ningún proceso. Una operación en curso puede finalizar.

## Criterios y visibilidad

* Se admite hasta 2 % de aumento con máximo de 50.000 COP por persona
  frente a la captura. Se exige seguir en una categoría. Se registra el nuevo
  total aunque se descarte cuando se pudo calcular la misma tarifa.
* El ranking usa los otros hoteles elegibles del corte de referencia.
  La oferta se verifica individualmente. Los competidores no se recotizan en vivo.
* Vuelo y estancia se reutilizan durante menos de diez minutos dentro del mismo
  proceso. Para el alojamiento se exige mismo código, estancia y dos adultos.
  Se cotejan habitación, ocupación, fechas y alimentación. Se puede aprovechar
  la captura del cazador con coincidencia completa, vuelo de menos de diez minutos,
  evidencia de tarifa, siete días de histórico o más y sin advertencias.
  Los servicios fijos proceden del cálculo del cazador.
* Verificar y reportar fuerzan una comprobación nueva. Los reportes ocultan
  la ficha. Traslados, cancelación, enlace u otro requieren además revisión
  humana. Tras comprobar la incidencia, el operador puede ejecutar
  `bash scripts/v661/ensayo.sh revisado ID`. Solo vuelve a la cola.
* Se ocultan las ofertas vencidas a las 12 horas o a medianoche. El siguiente
  ciclo disponible revalida las pendientes desde las 07:30. Los errores técnicos
  admiten hasta tres ciclos con espera de 15 minutos. Las solicitudes tienen
  prioridad sobre la renovación y la detección. El proceso debe estar activo.

## Vista privada

Abrir inicia el servidor local por dos horas. En el PC usar un túnel SSH
al puerto 18667 de 127.0.0.1. La URL privada se recupera con enlace.
No compartir el fragmento. Estado y auditoría en ~/.avioa-v661.
Para preparar un clon local del frontend usar `bash scripts/v661/portal.sh`.
El frontend usa NEXT_PUBLIC_AVIOA_V661=1 en compilación y las rutas existentes
de V6.6. Solo un Nest de pruebas con AVIOA_V661=1 y AVIOA_V661_KEY correspondiente
a ~/.avioa-v661/key puede enlazar con el servidor en su mismo espacio de red.
La clave se limita al servidor. No se debe habilitar el frontend antiguo
contra la versión nueva de reportes. No hay notificaciones ni despliegue.
