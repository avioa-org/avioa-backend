# Consultas externas de bloqueos

Las rutas usan el prefijo de la API `/api/v1/external/flight-blockings` y aceptan
`X-API-Key` o `Authorization: Bearer <clave>`.

## Permisos

En el módulo `FLIGHT_BLOCKINGS`, `read` conserva la consulta completa de
`/board`, `/blocks` y `/blocks/:id`. Puede incluir información interna de
reservas, pasajeros, pagos e inventario. El permiso `read_comercial` permite
consultar `/commercial/blocks` y devuelve únicamente origen, destino, fechas,
horarios, vuelo, duración, precio y cupos disponibles. El precio es `null`
cuando el bloqueo no tiene precio registrado en Drive.

La visibilidad de cupos en cero sigue dependiendo de
`view_zero_availability`. El permiso `*` incluye ambas consultas.
Las escrituras externas de bloqueos están deshabilitadas, incluso con `*`.
Las rutas internas conservan su funcionamiento.

## Filtros

`/blocks` y `/commercial/blocks` aceptan `origin`, `destination`,
`departDate`, `from`, `to`, `durationDays`, `minDuration`, `maxDuration`
y `onlyAvailable`. Solo la consulta completa admite `code`.

`from` y `to` incluyen la fecha de salida y usan formato `YYYY-MM-DD`.
La duración cuenta días calendario incluyendo salida y regreso. Los límites
de duración son inclusivos. Por ejemplo
`/commercial/blocks?from=2027-01-01&to=2027-01-31&minDuration=3&maxDuration=7`.

## Calidad de datos

`GET /data-quality` requiere `read` y muestra identificadores, códigos,
fechas e incidencias de ruta de los bloqueos visibles. Para corregirlos,
actualiza el bloqueo por la vía interna con origen y destino distintos.
La importación Excel requiere columnas `ORIGEN` y `DESTINO` en el encabezado.
Los datos existentes no se modifican automáticamente.

## IP del cliente

Express usa la IP de la conexión salvo que se configure `TRUSTED_PROXIES`
con las IP o redes de los proxies de confianza separadas por comas. En
Docker configura las direcciones reales de los proxies que entregan
`X-Forwarded-For`. No incluyas redes de clientes que puedan enviar esa
cabecera directamente. Los registros de acceso y las restricciones de IP
usan la misma dirección resuelta.
