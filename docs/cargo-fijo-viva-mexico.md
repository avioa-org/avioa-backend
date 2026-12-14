# Cargo fijo de vuelos sin TA

Contrato del cazador: `precio_vuelo` ya incluye el importe de `cargo_fijo_vuelo`. El subtotal `precio_paquete_persona` de origen también lo contiene. El campo adicional es opcional para el historial; ausente/null equivale a cero. Los valores admitidos son 0, 125.000 o 250.000 COP y deben ser menores que el precio del vuelo.

La base gravada comercial es `precio_vuelo - cargo_fijo_vuelo`. Catálogo, selección de tarifa, mensaje comercial y motores API TS/CJS usan esa base para la TA. El desglose nativo informa `flightFixedCharge` por separado. Un cargo malformado bloquea la importación y se excluye de la selección. El procesamiento repetido no vuelve a sumar el cargo ni los servicios.

## Despliegue coordinado

- Desplegar este cambio antes de que el cazador envíe tarifas con cargos nuevos.
- Aplicar el cambio complementario del cazador, preparar su columna SQLite con respaldo y comprobar el contrato antes de activar el cambio complementario del buscador de vuelos.
- Verificación desde este checkout: `docker exec -i avioa-backend node < scripts/check-hunter-fixed-charge.cjs`. Solo lee la API del cazador usando CAZADOR_API_URL/CAZADOR_API_TOKEN del contenedor, sin mostrar credenciales.
- Si /v1/paquetes omite `cargo_fijo_vuelo`, detener la activación y adaptar su SELECT/serializador. La API fuente SQLite está fuera de este repositorio; esta comprobación real sigue pendiente.
- El frontend recibe los importes y el desglose calculados por el backend. No requiere un cambio de formato ni de sus columnas.

## Validación realizada

Compilación de los módulos TypeScript afectados y sus dependencias puras con TypeScript 5.7.3. Doce pruebas Node: totales y ranking TS/CJS, historial, metadatos inválidos, desglose nativo/repetición y comprobador del contrato con servidor HTTP local simulado. No se ejecutó el build completo de Nest ni se consultó la API real de la VPS en este entorno.

Para ejecutar los casos CJS: `node --test tests/offers-query/fixed-flight-charges.test.cjs`. Para verificar además los módulos nativos, compilar los módulos de catálogo/query a un directorio y establecer AVIOA_NATIVE_BUILD apuntando a ese directorio; copiar allí los JSON versionados de hunter-services y hunter-conditions. Se ejecutaron ambos modos durante la preparación del cambio.
