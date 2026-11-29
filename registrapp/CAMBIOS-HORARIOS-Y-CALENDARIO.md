# Cambios: paletas, horarios, calendario académico y carga masiva

Resumen de lo agregado después del registro de [`CAMBIOS.md`](CAMBIOS.md) (fines de noviembre de 2026).
Autor: Marcos Tapia.

Las migraciones nuevas están numeradas del 13 al 16. Todas están también al final de
[`supabase/setup_nuevo_proyecto.sql`](supabase/setup_nuevo_proyecto.sql), para armar un proyecto vacío de una vez.
En un proyecto que ya existe hay que ejecutarlas en orden desde `supabase/migrations/`.

---

## 1. Paletas de color por institución

Cada institución elige una paleta y **todos sus usuarios la ven**: administrador, profesor o jefe de área, alumno o
empleado.

- Seis paletas: Lima (la original), Océano, Bosque, Atardecer, Violeta y Grafito (sobria, pensada para empresas).
- Los colores de cada una viven en [`src/_paletas.scss`](src/_paletas.scss); el servicio
  [`paleta.service.ts`](src/app/core/services/paleta.service.ts) las aplica al documento, a los componentes de PrimeNG
  ([`tema-primeng.ts`](src/app/core/utils/tema-primeng.ts)), al color de la barra del navegador en el teléfono y a los logos
  (`public/logos/`).
- Los colores de estado (a tiempo, tardanza, ausente) **no cambian** con la paleta, porque tienen significado.
- Migración [`20261126_13_paleta_institucion.sql`](supabase/migrations/20261126_13_paleta_institucion.sql): columna
  `instituciones.paleta` con un CHECK de los identificadores válidos.
- Un usuario con la sesión abierta recibe el cambio al volver a la pestaña o a la app, sin recargar. La vista previa que
  está probando el administrador no se pisa.

## 2. Pantalla Institución: guardar solo cuando hay cambios

- Se quitó el botón fijo «Guardar cambios» del encabezado.
- Aparece una barra abajo («Tienes cambios sin guardar», **Descartar** y **Guardar cambios**) solo cuando lo que hay en
  pantalla es distinto de lo guardado. Si el valor vuelve al original, la barra desaparece.
- Cubre todos los campos: nombre, reglas de asistencia, paleta y ubicación. Descartar deja todo como estaba, incluida la
  paleta en vista previa.

## 3. Horarios

Migración [`20261127_14_horarios.sql`](supabase/migrations/20261127_14_horarios.sql): tabla `bloques_horario`.

- **Bloque regular:** se repite cada semana (día y hora). **Reposición:** un bloque de un solo día que el profesor programa
  por su cuenta.
- En colegios cada bloque apunta a una asignatura de un curso; en empresas no hay asignaturas y el bloque es la jornada del
  departamento.
- El responsable no se guarda en el bloque: sale de la asignatura. Si el administrador cambia de profesor, el horario sigue
  al nuevo.
- Un trigger impide que un curso o un profesor estén en dos clases a la vez.
- Pantallas: **Admin → Horarios** (administrar bloques), **Profesor → Horario** (su calendario y reposiciones),
  **Alumno → Horario**. Tomar asistencia sigue sin depender del horario: el horario solo sugiere la clase que toca.
- Datos de ejemplo: [`supabase/setup_horarios_demo.sql`](supabase/setup_horarios_demo.sql).

## 4. Carga masiva de horarios

**Admin → Horarios → Carga masiva.** Sirve para cargar el horario de todos los profesores con un archivo, y volver a
hacerlo cada semestre.

- Plantilla Excel descargable con una hoja «Nombres válidos». También se puede descargar el horario actual, corregirlo y
  subirlo de nuevo.
- Una fila por clase de la semana: `curso` (o `departamento`), `asignatura`, `profesor` (correo o nombre completo), `dia`,
  `hora_inicio`, `hora_fin`, `sala`. Acepta Excel y CSV (coma o punto y coma, UTF-8 o Windows-1252), máximo 5000 filas.
- Antes de guardar se revisa todo y se informa cada problema con su número de fila: nombres inexistentes, horas inválidas,
  choques de curso o de profesor.
- Si la asignatura no existe en el curso se crea; si existe con otro profesor, pasa al del archivo.
- Dos modos: **Agregar** (conserva lo existente; subir dos veces el mismo archivo no duplica) y **Reemplazar todo el
  horario** (borra el horario semanal y deja el del archivo; conserva las reposiciones; pide confirmación y exige un archivo
  sin errores).
- Es **todo o nada**: si algo falla en el servidor no se guarda nada y tampoco se borra lo anterior.
- Migración [`20261129_16_carga_masiva_horarios.sql`](supabase/migrations/20261129_16_carga_masiva_horarios.sql): función
  `cargar_horario_masivo`, solo para administradores.
- Código: [`carga-horarios.ts`](src/app/core/utils/carga-horarios.ts) (lectura y validación, con
  [22 pruebas](src/app/core/utils/carga-horarios.spec.ts)), [`leer-tabla.ts`](src/app/core/utils/leer-tabla.ts) y el
  diálogo en [`features/admin/horarios/`](src/app/features/admin/horarios/).
- **Limitación:** el horario semanal no está ligado a un semestre. Al reemplazar, los totales de semestres anteriores se
  recalcularían con el horario nuevo (lo ya ocurrido, sesiones y asistencias, no cambia).

## 5. Calendario académico, planificación y asistencia mínima

Migración [`20261128_15_calendario_academico.sql`](supabase/migrations/20261128_15_calendario_academico.sql).

- **Períodos académicos** (semestre, trimestre o año): fecha de inicio y semanas de duración. Numeran las semanas y dan el
  total de clases de cada ramo.
- **Días no lectivos:** feriados, suspensiones y recesos. No cuentan como clase ni como inasistencia. Los feriados legales
  de Chile están en [`feriados-chile.ts`](src/app/core/utils/feriados-chile.ts).
- **Planificación de clases:** el profesor anota tema, actividad y evaluación de cada clase; los alumnos del curso la leen.
- **Asistencia mínima:** un porcentaje por institución (70 % por defecto) y, si hace falta, uno distinto por asignatura.
  Con él se calcula cuántas faltas le quedan a cada alumno.
- Pantallas: **Admin → Calendario** y **Admin → Planificación**; calendario del profesor y del alumno
  ([`calendario-horario`](src/app/shared/components/calendario-horario/)); asistencia por asignatura con porcentaje y faltas
  restantes; reporte de alumnos bajo el mínimo
  ([`alumnos-bajo-minimo`](src/app/features/admin/reportes/alumnos-bajo-minimo.component.ts)).
- Datos de ejemplo: [`setup_calendario_demo.sql`](supabase/setup_calendario_demo.sql) y
  [`setup_asistencia_demo.sql`](supabase/setup_asistencia_demo.sql) (este último crea sesiones y asistencias de
  demostración que aparecen también en los reportes).

## 6. Selector de clase en dos pasos (curso y luego asignatura)

Antes había una sola lista con todas las combinaciones curso-asignatura, que abrumaba cuando un profesor tenía muchas.
El componente [`selector-clase`](src/app/shared/components/selector-clase/) pide primero el **curso** y después muestra las
**asignaturas** de ese curso como botones.

Se usa en Planificación, Asistencia, el panel «Clases» y la programación de reposiciones del profesor. En empresas se
llama departamento y no pide asignatura. La planificación del profesor tiene además una ayuda corta que explica cómo
funciona.

## 7. Otros

- Se actualizó [`CATALOGO-ERRORES.md`](CATALOGO-ERRORES.md) y el catálogo de errores del código con los errores nuevos.
- Datos ficticios y cliente de Supabase falso para desarrollar sin credenciales (`core/dev/`) ampliados con horarios,
  calendario, planificación y la carga masiva.
- Pruebas automáticas nuevas para horarios, calendario, planificación, asistencia por asignatura, paletas, carga masiva y el
  selector de clase (en el momento de este cambio, 288 pruebas en total, todas pasan).
