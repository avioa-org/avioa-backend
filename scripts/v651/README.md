# V6.5.1 · Ensayo de selección comercial

Desde la raíz del backend

```sh
bash scripts/v651/ensayo.sh pruebas
nice -n 15 bash scripts/v651/ensayo.sh 2026-12-01 2026-12-30
```

El ensayo utiliza el exportador V6.5 en modo lectura y una copia privada temporal.
Lee precios comerciales calculados con las reglas instaladas en el cazador.
Usa Node 24 en Docker sin red ni montajes del host. La imagen puede descargarse antes de la prueba.
No instala servicios, publica, modifica cron ni ejecuta revalidaciones reales.
El cálculo consume CPU y disco temporal. El límite de medio núcleo y 512 MiB aplica al contenedor Node.

## Decisiones por corte

V6.4 reproduce las tarjetas por habitación y fechas con el detector original.
V6.5 conserva su motor. V6.5.1 usa la misma matriz de mínimos diarios de V6.5,
con 3 días distintos previos como mínimo y hasta 60 días móviles. La referencia
descuenta el traslado pasado y suma el del corte. Mantiene la exclusión por régimen superior
al mismo o menor precio sin perder traslados. El techo de competencia de V6.5
queda como dato de auditoría. La categoría del hotel depende de su propio histórico.

1. Extraordinaria desde 15 % por debajo del mínimo anterior.
2. Oportunidad especial hasta 3 % sobre el mínimo y 5 % o más bajo la mediana.
3. Mejor precio del destino para los tres hoteles más baratos entre los que cumplen
   el margen del 3 %, por origen, destino, duración y régimen. Se cuentan también los que
   ya tienen una categoría superior, sin rellenar sus puestos. Empates entre hoteles
   favorecen traslado y luego clave estable. Con pocos competidores revisar la cobertura.

Se conserva la habitación más barata por hotel y grupo. A igualdad de precio se
prefieren traslados y luego una habitación explícitamente superior. Se unen fechas
del mismo precio y traslado equivalente, cada una con habitación e ID.
No se presupone equivalencia de regímenes ni disponibilidad.
Menos de siete días de histórico exige revisión antes de mostrar.
Sin traslado se mantiene el aviso comercial.

## Lectura de resultados

Los archivos privados se crean por sección con datos. diario.csv contiene los totales,
v64.csv, v65.csv y v651.csv las tarjetas de cada versión. En matriz.csv se audita
cada ganador y su clasificación. Los cruces usan ID exacto de la captura principal
de V6.5.1 contra V6.5 y contra cualquier variante incluida en V6.4.
Las unidades de agrupación de las tres versiones difieren.
novedades.csv recoge altas, reapariciones y caídas acumuladas de al menos 2 %
desde el último precio destacado. Se precalienta con las capturas disponibles anteriores al período.
Una nueva fecha o un cambio de categoría actualiza la misma tarjeta.
salidas.csv registra pérdida de criterio o vencimiento de salida. Si falta evidencia,
la tarjeta se omite y conserva memoria hasta que vuelva a observarse o venza su salida.
El histórico diario no permite inferir bajas reales ni la secuencia intradía.

resumen.json modela dos verificaciones diarias por tarjeta y cuatro peticiones de
vuelos por verificación, con demanda bruta y días sobre 600. No simula caché,
reportes, reintentos ni consultas por cada fecha secundaria. Este modelo no reserva cuota.
Para usarlo en vivo aún se requiere integrar selección y revalidación con el backend,
el trabajador y el portal. La prueba no cambia el flujo operativo de V6.4.
