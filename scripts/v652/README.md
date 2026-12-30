# V6.5.2 · Comparación histórica privada

Desde la raíz del clon de pruebas

```bash
bash scripts/v652/ensayo.sh pruebas
nice -n 15 bash scripts/v652/ensayo.sh 2026-12-01 2026-12-30
```

El ensayo reutiliza el exportador V6.5, la función de precio comercial instalada en
el cazador y una sola copia SQLite obtenida en modo lectura. Requiere el entorno
de Python del cazador y Docker con node:24-alpine (puede descargar la imagen).
Node corre sin red ni volúmenes, con 0,5 CPU y 512 MiB. La copia y los informes
usan disco y CPU del host. No instala servicios, toca cron, consulta proveedores,
escribe en Sheets ni publica en el portal.

## Selección

Se conservan la ventana de 60 días anteriores, tres días mínimos por grupo,
régimen, origen, destino, noches, hotel, traslado comparable y el mínimo por
hotel independientemente de la habitación. Se comprueban los IDs, precios y
puestos de ambas listas antes de generar resultados. Las fechas compatibles
se agrupan a igualdad de precio y traslado. En empates se favorece la habitación
explícitamente superior después de priorizar traslados incluidos.

- A exige al menos 5 % bajo el mínimo anterior.
- B exige al menos 4 % bajo el mínimo y 10 % bajo la mediana.
- A o B basta. A+B cuenta una vez. La decisión usa importes sin redondear porcentajes.
- Los demás conservan la clasificación V6.5.1. El ahorro para dos es dos veces
  la diferencia entre mediana y tarifa individual, incluso si la mediana tiene medio peso.
- Dos cortes diarios consecutivos observados fuera de clasificación aproximan
  las 48 horas. Un hueco no suma evidencia. Se destaca una mejora del 2 %
  acumulada frente al último precio destacado, incluso al reaparecer antes.
  El cambio de categoría por sí solo no duplica las novedades.

## Lectura del informe

El directorio privado indicado por INFORME contiene resumen.json, resumen.log,
diario.csv, comparativo.csv, cambios.csv, extraordinarias.csv, novedades.csv
y catalogo.html. Los CSV usan punto y coma. La unidad es una tarjeta por corte.
El catálogo local muestra las candidatas históricas para auditoría, incluso
las que deben quedar ocultas al público hasta revalidarse. Primero aparecen
las extraordinarias, después novedades y luego el resto sin duplicados.
Los botones simulan solicitudes y ocultan los reportes en memoria hasta recargar.
No compartir el archivo fuera del equipo autorizado.

La cola de prueba no usa credenciales. Simula un trabajador, freno de recursos,
prioridad de reportes, caducidad al cambiar de día o a las 12 horas y máximo
150 verificaciones de cuatro HTTP cada una por día de Bogotá, entre 07:30 y 21:00.
La demanda bruta del informe modela dos verificaciones por tarjeta-día más una
por cada extraordinaria del corte. No incluye acciones de usuarios, reintentos,
caché ni verificaciones separadas de fechas secundarias. No mide créditos.
Las capturas históricas no demuestran disponibilidad actual. La integración real
con el trabajador, persistencia y portal queda fuera del ensayo.
