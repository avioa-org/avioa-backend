# V6.5 · Motor comercial en modo comparación

Desde un worktree independiente del backend en la VPS

```bash
bash scripts/v65/ensayo.sh pruebas
nice -n 15 bash scripts/v65/ensayo.sh 2026-12-01 2026-12-30
```

El primer comando solo ejecuta pruebas sintéticas. El segundo añade un respaldo temporal de SQLite (origen en modo de lectura), usa las reglas de precio locales de sync_google_sheets y procesa la misma secuencia en ambos motores. Requiere el entorno virtual del cazador y la imagen node:24-alpine, que se descarga si hace falta. El contenedor de cálculo no tiene red, usa hasta 0,5 CPU y 512 MiB. Las cifras históricas son precios recalculados con las reglas disponibles al ejecutar. No son cotizaciones actuales. El lanzamiento no activa trabajadores ni cron, no escribe en el portal, Google Sheets o las tablas operativas. Esta versión es un motor de selección separado. El servicio y el esquema de validación del 15 % de V6.4 quedan intactos.

## Criterios fijados antes del ensayo

- V6.4 reproduce el histórico mostrado por el ensayo V6.4 usando detect y cards con el umbral del 15 % frente al mínimo de la habitación. Es una comparación de detección previa a la verificación de disponibilidad.
- V6.5 conserva una sola tarifa mínima diaria por origen, aeropuerto de destino, hotel, noches y régimen homologado. No parte el histórico por habitación, fecha de viaje o aerolínea. Se exige habitación identificable y enlace de ocupación válido. Empates por traslado incluido, categoría explícitamente superior a estándar y luego fecha e ID. Sin equivalencias inventadas para nombres ambiguos.
- La selección usa el precio final COP por persona para dos adultos. Para las referencias históricas se resta el traslado propio y se suma el del producto evaluado. Las comparaciones directas del día usan el desembolso final. Los paquetes sin traslado se identifican expresamente.
- Ventana de 60 días anteriores, mínimo tres días distintos por hotel y régimen. De tres a seis, confianza baja. Nunca se usa el día actual como referencia. La columna de mes de salida muestra la mediana de mínimos diarios de ese mismo mes de viaje como contexto, sin imponer una temporada.
- Récord si mejora estrictamente el mínimo y ahorra al menos 10 % frente a la mediana del hotel. Extraordinaria si cuesta hasta 105 % del mínimo y ahorra al menos 15 % frente a la mediana. Extraordinaria del destino si queda en o por debajo del percentil 5 por rango más próximo y ahorra al menos 15 % frente a la mediana del destino. Cada observación del destino es un mínimo hotel-día del mismo origen, aeropuerto, noches y régimen. Se exigen dos hoteles históricos adicionales en esta tercera vía. Se elige la primera categoría aplicable.
- Techo de competitividad propuesto para el ensayo: mediana de mínimos del día de los otros hoteles comparables si hay tres o más. Si faltan, mediana histórica de los mínimos hotel-día de los demás si existen tres competidores distintos. A falta de ambos, se marca para revisión sin inventar un techo.
- En un corte se excluye el régimen inferior si otro superior del mismo hotel cuesta igual o menos sin perder traslados. El orden es solo habitación, desayuno, media pensión, pensión completa, todo incluido. No se igualan regímenes desconocidos. Las tarifas superiores de los siete días anteriores son advertencias, pues pueden haber vencido. Se permiten fechas de viaje distintas para el público flexible.

## Informe privado en el directorio impreso por el comando

Los CSV están en UTF-8 con separador punto y coma. Consultar solo tras OK V6.5.

- resumen.log y resumen.json muestran los totales. Una tarjeta-día es una detección por corte, no un paquete único durante el mes.
- matriz.csv contiene el ganador de cada grupo cada día, las referencias de hotel y destino, el techo aplicado, la decisión y los avisos.
- seleccion.csv incluye las seleccionadas V6.5 y su coincidencia con V6.4. anterior.csv explica lo que pasó con cada tarjeta V6.4. Si no hay detecciones de un motor, su archivo de detalle puede faltar.
- diario.csv contrasta cantidades por fecha. Coincidencia significa que el ID de la tarifa elegida por V6.5 figura en la tarjeta V6.4 de ese día, incluso como alternativa. Cuando V6.5 escoge otra fecha o habitación, pueden contabilizarse una salida y una entrada.
- control.csv verifica los cuatro ejemplos por captura, hotel, precio, ruta, duración, salida, habitación y régimen. Si una tarifa no ganó, las referencias y el mejor precio corresponden a la ganadora del grupo. Una coincidencia ausente no equivale a rechazo.
- El resumen indica cuántas filas no pudieron homologarse. Comparar primero las 49 tarjetas-día de la ejecución anterior de diciembre y revisar diferencias de cobertura si el histórico cambió.
