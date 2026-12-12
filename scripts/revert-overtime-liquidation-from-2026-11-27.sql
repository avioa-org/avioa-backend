-- Revertir la liquidación de horas extra con fecha de trabajo desde el 27/11/2026.
-- Ejecutar una sola vez contra la base de producción.
BEGIN;

WITH reverted AS (
  UPDATE overtime_requests
  SET liquidado = FALSE,
      fecha_liquidacion = NULL,
      periodo_liquidado = NULL
  WHERE liquidado = TRUE
    AND date >= DATE '2026-11-27'
  RETURNING overtime_request_id, date, total_hours
)
SELECT COUNT(*) AS registros_revertidos,
       MIN(date) AS fecha_inicial,
       MAX(date) AS fecha_final,
       COALESCE(SUM(total_hours), 0) AS horas_revertidas
FROM reverted;

COMMIT;
