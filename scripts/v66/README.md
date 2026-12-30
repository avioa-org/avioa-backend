# V6.6 · Piloto privado de revalidación

Desde la raíz del worktree, como camilo. Necesita el informe V6.5.2, los entornos
del cazador y de vuelos y los tres registros de consumo ya inicializados.
Si falta el informe se puede generar con
`nice -n 15 bash scripts/v652/ensayo.sh 2026-12-01 2026-12-30`.
Esto actualiza el puntero local del informe de ensayo.

```bash
bash scripts/v66/ensayo.sh pruebas
bash scripts/v66/ensayo.sh plan
bash scripts/v66/portal.sh
```

El plan lee las bases de paquetes y fichas en modo lectura. El ensayo usa
SQLite temporal, HTTP local y la imagen local node:24-alpine sin red.
El instalador del frontend clona la rama en un directorio privado nuevo,
comprueba la versión y aplica los cambios de React localmente.

## Proveedores reales

```bash
bash scripts/v66/ensayo.sh real
bash scripts/v66/ensayo.sh status
bash scripts/v66/ensayo.sh abrir
bash scripts/v66/ensayo.sh atender
```

Se pueden pasar los mismos IDs a plan y real, por ejemplo `real 280087 303651`.
La selección predeterminada prefiere Divi y Grand Sirenis si califican
y completa hasta tres hoteles distintos con extraordinarias históricas.
Se comprueba la fecha y habitación principal. Las categorías admitidas
son extraordinaria y oportunidad especial. La clasificación usa la referencia
histórica del informe. El ranking del destino exige actualizar competidores y
queda fuera. Se excluyen aumentos, cambios de habitación o régimen y ofertas
con mejor alimentación al mismo precio o menor en las tarifas recibidas.
Solo se consultan vuelo y alojamiento. Los servicios fijos siguen el cálculo
del informe. No se reserva ni se garantiza inventario.

Cada ID nuevo admite una consulta de vuelo de hasta 12 intentos HTTP y hasta
dos búsquedas de hotel. Se comparte el bloqueo y consumo de ~/.avioa-v63.
El resto del estado se guarda en ~/.avioa-v66. De 07:30 a 21:00 de Bogotá,
un trabajador con control de carga y máximo diario compartido de 600 intentos
de revalidación. El saldo también respeta la reserva y el tope mensual local.
Los intentos HTTP locales pueden diferir de los créditos facturados.

Repetir real solo intenta pendientes iniciales de la selección.
Atender procesa solicitudes, pendientes y renovaciones de toda la base
privada durante una hora en primer plano. Puede generar consumo adicional.
Los errores técnicos admiten hasta tres ciclos en total separados por 15 min.
La oferta vence a las doce horas o al cambiar de día, lo que ocurra antes.
Si el trabajador está detenido, las solicitudes esperan y lo vencido se oculta.
El reporte retira inmediatamente la tarifa del servicio. Otras pestañas
actualizan cada 15 segundos. La vista privada dura dos horas.
Desde el PC abrir un túnel SSH al puerto 18666 de 127.0.0.1 y usar la URL
que imprime abrir. Para recargar, recuperar la URL con enlace. No compartirla.
Pausa detiene nuevas verificaciones y cierra la vista. Una consulta en curso
puede terminar. Reanudar solo retira la pausa. Usar los nombres en minúsculas.

## Integración nativa para el entorno de pruebas

El componente de la vista privada también se monta en la tercera pestaña de
Next con NEXT_PUBLIC_AVIOA_V66=1 al compilar el clon. Usa la sesión del portal
y las rutas GET native/catalog/v66/feed y POST native/catalog/v66/request
bajo offers-manager. El backend de ensayo requiere AVIOA_V66=1 y AVIOA_V66_KEY
con el contenido de ~/.avioa-v66/key solo del lado servidor. Nest debe compartir
la interfaz loopback del piloto. Un contenedor de red aislada tiene su propia
interfaz. Mantener el puerto privado. Usar base, credenciales y servicios
de ensayo independientes para levantar el portal completo.

La vista por SSH funciona sin arrancar Nest ni Next. No activa tareas periódicas,
detección continua, avisos, cambios de cron, publicación en Sheets ni despliegues.
