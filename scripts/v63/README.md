# V6.3 · Verificación de ofertas extraordinarias

## Ensayo sin producción

Desde el clon de la rama de pruebas ejecutar bash scripts/v63/ensayo.sh. Se usan proveedores simulados y un PostgreSQL 16 temporal sin red ni volúmenes persistentes. La imagen se descarga si falta. Con dos fechas adicionales, por ejemplo 2026-12-01 2026-12-30, también se reproduce la detección V6.2 sobre una copia SQLite como referencia. Los conteos históricos son candidatos, nunca disponibilidad actual. El script no habilita banderas, servicios ni temporizadores.

bash scripts/v63/portal.sh comprueba el parche en un clon SSH aislado de la rama del frontend y crea un commit local. Con el argumento publicar lo envía a la rama de desarrollo. Un frontend V6.3 exige protocolo 63. Una vista previa conectada a otro backend no mostrará tarifas verificadas.

## Piloto posterior y separado

1. En una base PostgreSQL de staging aplicar scripts/v63/schema.sql con psql -X -v ON_ERROR_STOP=1. No reutilizar el trabajador V6.2. Las tablas de V6.2 se conservan independientes.
2. Backend de staging con AVIOA_V63=1 y sincronización de capturas. Cada tres minutos se registran candidatos desde 15 % con ventana de 60 días. La opción apagada devuelve lista vacía. Las oportunidades entre 10 % y 15 % quedan en el análisis histórico local. La ficha agrupa habitaciones del primer corte detectado para ese viaje y régimen del día. La primera comprobación es exigida incluso con confianza alta.
3. Para un piloto con consumo real se requiere servicio libpq avioa_v63 de privilegios limitados a estas tablas, psql, Python 3.11+, los proyectos de vuelos y hoteles instalados con sus entornos y sus diarios de consumo. Configurar un temporizador independiente por minuto solo tras autorizar el piloto. Comando de ese temporizador desde el clon verificado con AVIOA_V63_LIVE=1 y nice -n 15 python3 -I -B scripts/v63/worker.py --live. No ejecutar el trabajador durante el ensayo. Una tarea por invocación, exclusión con flock, bloqueo de fila, arrendamiento de 16 minutos y comprobación de presión antes de vuelo y hotel. Para parar quitar el temporizador y desactivar las dos variables. Ninguna instalación automática de cron.
4. Validar en dos sesiones de staging. Reportar un precio mayor como asesor, comprobar que la API y el contador ya no lo devuelven y que Copiar oferta consulta vigencia. Revisar historial como editor. Repetir con un error técnico y una subida que deja menos del 15 %. Historial de 30 días visible, eventos y motivos para editores. La ventana de visualización no elimina datos almacenados. El estado comercial es independiente del control de disponibilidad.
5. Presupuestos del piloto de vuelos de 12 intentos por revisión, 300 diarios y 9000 mensuales. Tope combinado conservador con reserva de 2700 sobre el menor entre 90000 y la configuración mensual local. Las otras series no adquieren este bloqueo. Verificar consumo facturado por separado.

## Reglas

La vista SQL oculta inmediatamente reportadas, no verificadas, vencidas, descartadas y convertidas. El portal actualiza la pestaña visible cada 15 segundos y el menú cada 30. La copia lee otra vez el estado en el servidor. Cada reporte registra usuario, hora y motivo. Reportes simultáneos sobre la misma versión conservan un trabajo prioritario. Un resultado anterior al reporte se descarta. No se envía mensajería externa.

Vigencia desde detección de hasta 24 h, nunca más allá del inicio del día de salida en Bogotá. Desde cada verificación se asignan 30 minutos durante las primeras dos horas, una hora hasta seis horas, dos hasta doce y tres después. Al vencer se oculta hasta recibir respuesta. El cambio de precio exige conservar como mínimo 15 % de ahorro por habitación. Un error técnico mantiene oculta la ficha, reintentos a 5, 10 y 15 minutos, después se archiva. Sin vuelo confirmado, agotado explícito o sin habitación y régimen coincidentes se archiva. Una habitación no encontrada entre las tarifas seleccionadas no prueba que el hotel se agotó.

La búsqueda genera enlaces nuevos y comprueba vuelo y hotel, misma ruta, fechas, noches, dos adultos, habitación y alimentación. Puede variar horario, proveedor, equipaje o política. Se conserva el coste de asistencia y traslados de la captura. El enlace de Google Flights es de búsqueda, no garantiza inventario ni reserva. Comprobar las condiciones finales del proveedor antes de cobrar.
