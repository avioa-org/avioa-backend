# Mallas de turnos y nómina

## Operación

En el portal, **Tiempo → Mallas de turnos** permite crear mallas mensuales, definir turnos, asignarlos por día, copiar semanas y rotar asignaciones. La cuadrícula muestra días, horarios, horas netas y totales semanales y mensuales.

Administración asigna **Gestionar mallas de turnos** (`WORK_SCHEDULES`) en los permisos de usuarios a los dos líderes autorizados y a los empleados que deban crear sus propias mallas. El rol de líder por sí solo no concede acceso. Los administradores y líderes autorizados pueden agregar empleados activos de cualquier área. Los demás responsables con permiso solo pueden agregarse a sí mismos. Cada responsable administra sus mallas. Administración puede consultar todas las mallas y crear en nombre de un responsable autorizado.

En una malla en borrador, usa **Agregar empleados** para buscarlos por nombre, documento o área. Selecciona un turno en la barra y pulsa las celdas para asignarlo. La opción **Elegir en celda** permite escoger el turno individualmente. Guarda los cambios antes de copiar semanas o publicar.

Los horarios se ingresan en formato de 24 horas. La duración del almuerzo se configura en cada plantilla. Para turnos de hasta cuatro horas el valor predeterminado del backend es cero. Para los demás es 60 minutos. El usuario puede indicar otro valor. Los turnos deben iniciar y terminar el mismo día.

En borrador se editan las asignaciones. Una malla publicada también permite usar **Editar programación** para agregar o cambiar turnos aún no liquidados. Al guardar, los turnos laborales modificados quedan confirmados con sus minutos netos, descontando el almuerzo, incluso si la fecha es futura. Los descansos no generan asistencia. Los turnos liquidados quedan protegidos. En una malla publicada se pueden ajustar los minutos efectivos individualmente. Un turno no trabajado se confirma con cero minutos. El cierre exige confirmar todos los turnos laborales y es opcional para la visibilidad y liquidación en nómina. Administración puede devolver una malla a borrador mientras no tenga turnos liquidados, conservando las confirmaciones.

**Confirmar todos según la programación** confirma en bloque los turnos pendientes con sus horas netas programadas. Conserva las confirmaciones anteriores y omite las ausencias aprobadas de jornada completa para revisión individual.

Las ausencias aprobadas de jornada completa impiden asignar turnos. Los permisos parciales se muestran para revisión. Los domingos y festivos se identifican por fecha usando el calendario colombiano existente. La alerta semanal de 42 horas usa las asignaciones de la malla mensual. Las semanas que cruzan meses requieren revisar ambos meses.

## Contabilidad

En **Contabilidad → Nómina**, la sección **Turnos y recargos de mallas** utiliza el periodo y colaborador seleccionados en los filtros de nómina. Incluye las asignaciones guardadas en borrador, publicadas y cerradas, sin esperar al cierre mensual. La vista se actualiza periódicamente y al volver a la pestaña. La tabla distingue horas programadas y confirmadas, conteos de domingos y festivos confirmados y recargos pendientes. El detalle por colaborador permite revisar fechas, horarios, horas y novedades aprobadas. Los recargos de turnos confirmados se seleccionan y se revisan antes de confirmar la liquidación. Un día que coincide con domingo y festivo aparece en ambos conteos y sus horas se suman una sola vez en el total combinado.

El Excel de nómina incluye las hojas **Mallas del periodo** y **Detalle mallas** para el periodo y colaborador seleccionados. El filtro de tipos se aplica a las novedades. Los datos distinguen horas programadas, horas confirmadas y estados de liquidación. Los conflictos con ausencias se indican en el detalle. La liquidación de turnos con ausencia completa aprobada se bloquea para revisión.

El sistema registra cantidades y estados para contabilidad. No calcula valores monetarios ni aplica tarifas de recargo. Las horas extra se gestionan por el flujo existente y deben conciliarse para evitar sumarlas dos veces a las horas trabajadas. No se generan recargos nocturnos.

## API

Todas las rutas requieren JWT. Los responsables requieren `WORK_SCHEDULES` y acceden a sus propias mallas. La nómina requiere `NOMINA`.

| Método | Ruta | Uso |
| --- | --- | --- |
| GET, POST | `/schedules/templates` | Listar y crear plantillas |
| PATCH, DELETE | `/schedules/templates/:id` | Editar o desactivar plantilla |
| GET, POST | `/schedules` | Listar y crear mallas |
| GET | `/schedules/employees?search=texto` | Buscar empleados activos |
| POST | `/schedules/:id/members` | Agregar empleados a la malla |
| DELETE | `/schedules/:id/members/:userId` | Quitar un empleado sin asignaciones |
| GET | `/schedules/:id` | Detalle, colaboradores, ausencias y horas |
| PUT | `/schedules/:id/entries` | Guardar asignaciones en borrador o publicada |
| DELETE | `/schedules/:id/entries/:entryId` | Eliminar asignación no liquidada |
| POST | `/schedules/:id/clone-week` | Copiar o rotar semana |
| PATCH | `/schedules/:id/status` | Publicar, cerrar o reabrir |
| PATCH | `/schedules/:id/entries/:entryId/attendance` | Confirmar minutos efectivos |
| PATCH | `/schedules/:id/attendance/confirm-all` | Confirmar en bloque los turnos pendientes |
| GET | `/nomina/mallas/liquidacion?desde=YYYY-MM-DD&hasta=YYYY-MM-DD` | Resumen para contabilidad |
| PATCH | `/nomina/mallas/liquidar` | Marcar recargos seleccionados |

Ejemplos de cuerpos

```json
{"name":"Mañana","startTime":"07:00","endTime":"15:00","breakMinutes":60}
```

```json
{"entries":[{"userId":"UUID","date":"2027-01-04","shiftTemplateId":"UUID"},{"userId":"UUID","date":"2027-01-05","isOff":true}]}
```

```json
{"sourceStartDate":"2027-01-04","targetStartDate":"2027-01-11","userIds":["UUID","UUID"],"rotationSteps":1}
```

```json
{"actualMinutes":420}
```

```json
{"desde":"2027-01-01","hasta":"2027-01-31","ids":["UUID"]}
```

La copia reemplaza las asignaciones coincidentes del destino dentro del mes. El orden de `userIds` determina la rotación. Las fechas de destino fuera del mes se omiten.

## Despliegue

1. Aplicar las migraciones de Prisma con `npx prisma migrate deploy` en el entorno correspondiente. La migración de integrantes conserva los empleados con turnos ya registrados.
2. Generar el cliente con `npx prisma generate` y compilar el backend.
3. Desplegar el frontend con las rutas de mallas y nómina.
4. Validar permisos de líder y de nómina con cuentas de prueba, crear una malla y comprobar cierre, exportación y liquidación.

La planilla histórica no se importa automáticamente. Sus datos pueden registrarse en el portal si se necesita conservar la programación anterior.
