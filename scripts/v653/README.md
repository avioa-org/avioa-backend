# V6.5.3 · Vista privada del catálogo

Desde la raíz del clon ejecutar `bash scripts/v653/ensayo.sh` como el usuario que generó V6.5.2.
El argumento `pruebas` limita la ejecución a fixtures temporales. La vista utiliza
comparativo.csv y resumen.json en la ruta guardada en ~/.avioa_v652_informe.
Lee solamente por ID los paquetes seleccionados y consulta la base de fichas en
modo lectura. Para evitar mezclar datos se valida el precio final con las reglas
comerciales locales. Las políticas generales y fotografías son las de la ficha
disponible al generar la vista y pueden diferir de las del día de captura.

El HTML queda en una carpeta privada nueva y se actualiza la copia de descarga
~/AVIOA_Catalogo_V653.html. El archivo incluye información interna. Al abrirlo,
el navegador solicita fotos a cdn.travelconline.com. Sin foto se muestra el destino.
Los enlaces a Google y viajes.avioa.co se abren solo al pulsarlos. No se generan
consultas de revalidación. Los reportes son locales y desaparecen al recargar.

Cada tarjeta muestra una tarifa concreta del grupo hotel, destino y origen
para el día y filtros elegidos. Se destaca la tarifa más barata dentro de la
sección prioritaria. Al abrir la ficha se muestran las demás opciones elegidas
por el detector y sus fechas equivalentes. Los filtros siguen aplicados.
El alojamiento por persona se calcula por diferencia sobre el precio final.
Las métricas históricas permanecen en los CSV del informe V6.5.2.
No modifica el portal, el detector ni sus bases.
