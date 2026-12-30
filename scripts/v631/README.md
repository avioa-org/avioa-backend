# V6.3.1 · Ensayo de revalidación de ofertas

Desde la raíz de una copia aislada del backend en la VPS

```bash
nice -n 15 bash scripts/v631/ensayo.sh 2026-12-01 2026-12-30
```

Sin fechas se ejecutan las simulaciones Python y las pruebas SQL en PostgreSQL 16 temporal. Con fechas se agrega el detector histórico V6.2 con Node 24 y una copia de SQLite. Docker puede descargar las imágenes si faltan. Los contenedores de ensayo funcionan sin red. El ensayo no llama a proveedores, no publica ofertas y no instala procesos. El histórico indica oportunidades de la fecha y no permite inferir disponibilidad actual.

## Reglas

- Un fallo técnico recuperable permite un segundo intento de hotel con navegador nuevo por ejecución del verificador. Siguen vigentes los reintentos programados de V6.3. Un agotado explícito cierra el intento.
- El vuelo confirmado se conserva para la misma tarea durante menos de 600 segundos desde el inicio de la consulta. Se revisa también al terminar el hotel. Renovar el vuelo consume consultas adicionales.
- Se analizan las tarifas devueltas por el selector hotelero. Cada alternativa necesita su propia referencia en los 60 días anteriores, con al menos tres días distintos y condiciones comparables. Se exige un ahorro del 15 % frente al mínimo correspondiente. No hay excepción por cercanía al mínimo.
- La traza describe la etapa y la causa técnica sin exponer la salida completa del navegador. La simulación de Ocean El Faro inyecta un fallo y no identifica la causa del incidente real.
- Una alternativa válida tiene identidad propia. Sin confirmación se mantiene oculta la oferta afectada.

## Despliegue posterior

No habilitar AVIOA_V63 ni AVIOA_V63_LIVE durante el ensayo. Antes de actualizar el servicio, validar en staging el esquema scripts/v63/schema.sql junto con el backend y el trabajador de esta misma revisión. El esquema incorpora retry_flight. El ensayo solo lo aplica a su PostgreSQL desechable.
